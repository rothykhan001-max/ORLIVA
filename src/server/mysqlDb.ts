import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { PROJECT_ROOT } from './dataDir.ts';

export type DataProviderMode = 'mysql' | 'firebase';

export interface MysqlConfigSummary {
  configured: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  connectionLimit: number;
  sslEnabled: boolean;
}

let poolInstance: Pool | null = null;
let lastMysqlError: string | null = null;
let schemaInitialized = false;

export function getMysqlConfigSummary(): MysqlConfigSummary {
  const host = (process.env.DB_HOST || '').trim();
  const port = Math.max(1, Math.min(65535, Number(process.env.DB_PORT || 3306) || 3306));
  const database = (process.env.DB_NAME || '').trim();
  const user = (process.env.DB_USER || '').trim();
  const connectionLimit = Math.max(2, Math.min(25, Number(process.env.DB_POOL_LIMIT || 10) || 10));
  const sslEnabled = String(process.env.DB_SSL || '').toLowerCase() === 'true';

  return {
    configured: Boolean(host && database && user),
    host,
    port,
    database,
    user,
    connectionLimit,
    sslEnabled,
  };
}

export function resolveDataProviderMode(): DataProviderMode {
  const explicit = (process.env.DATA_PROVIDER || 'auto').trim().toLowerCase();
  if (explicit === 'mysql') return 'mysql';
  if (explicit === 'firebase') return 'firebase';
  return getMysqlConfigSummary().configured ? 'mysql' : 'firebase';
}

export function isMysqlActive(): boolean {
  return resolveDataProviderMode() === 'mysql' && getMysqlConfigSummary().configured;
}

export function getMysqlPool(): Pool {
  if (poolInstance) return poolInstance;
  const cfg = getMysqlConfigSummary();
  if (!cfg.configured) {
    throw new Error(
      'MySQL database is not configured. Set DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD in .env.'
    );
  }

  poolInstance = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: process.env.DB_PASSWORD || '',
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: cfg.connectionLimit,
    maxIdle: Math.max(2, Math.floor(cfg.connectionLimit / 2)),
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 15_000,
    charset: 'utf8mb4',
    decimalNumbers: true,
    timezone: 'Z',
    ...(cfg.sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
  });

  return poolInstance;
}

export async function closeMysqlPool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    schemaInitialized = false;
  }
}

export async function queryRows<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const pool = getMysqlPool();
  const [rows] = await pool.query<T[]>(sql, params);
  return rows;
}

export async function queryOne<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await queryRows<T>(sql, params);
  return rows[0] ?? null;
}

export async function executeSql(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const pool = getMysqlPool();
  const [result] = await pool.execute<ResultSetHeader>(sql, params as any[]);
  return result;
}

export async function withMysqlTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const pool = getMysqlPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore secondary rollback failure
    }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Splits a multi-statement SQL file cleanly while respecting string quotes & comments.
 */
export function splitSqlStatements(sqlContent: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sqlContent.length; i += 1) {
    const ch = sqlContent[i];
    const next = sqlContent[i + 1] || '';
    const prev = i > 0 ? sqlContent[i - 1] : '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && !inBacktick) {
      if ((ch === '-' && next === '-') || ch === '#') {
        inLineComment = true;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
    }

    if (ch === "'" && !inDoubleQuote && !inBacktick && prev !== '\\') {
      inSingleQuote = !inSingleQuote;
    } else if (ch === '"' && !inSingleQuote && !inBacktick && prev !== '\\') {
      inDoubleQuote = !inDoubleQuote;
    } else if (ch === '`' && !inSingleQuote && !inDoubleQuote) {
      inBacktick = !inBacktick;
    }

    if (ch === ';' && !inSingleQuote && !inDoubleQuote && !inBacktick) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

export async function runMysqlSchemaMigrations(): Promise<{
  ok: boolean;
  appliedVersions: string[];
  error?: string;
}> {
  if (!getMysqlConfigSummary().configured) {
    return { ok: false, appliedVersions: [], error: 'MySQL environment variables are not configured.' };
  }

  try {
    const schemaFile = path.resolve(PROJECT_ROOT, 'database/schema.sql');
    const migrationsDir = path.resolve(PROJECT_ROOT, 'database/migrations');
    const pool = getMysqlPool();
    const conn = await pool.getConnection();
    const appliedVersions: string[] = [];

    try {
      // Ensure base schema tables exist idempotently
      if (fs.existsSync(schemaFile)) {
        const schemaSql = fs.readFileSync(schemaFile, 'utf8');
        const stmts = splitSqlStatements(schemaSql);
        for (const stmt of stmts) {
          await conn.query(stmt);
        }
      }

      // Apply tracked numbered SQL migrations
      if (fs.existsSync(migrationsDir)) {
        const files = fs
          .readdirSync(migrationsDir)
          .filter((f) => f.endsWith('.sql'))
          .sort((a, b) => a.localeCompare(b));

        const [existingRows] = await conn.query<RowDataPacket[]>('SELECT version FROM schema_migrations');
        const appliedSet = new Set(existingRows.map((r) => String(r.version)));

        for (const file of files) {
          const version = file.split('_')[0] || file;
          const sqlText = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
          const checksum = crypto.createHash('sha256').update(sqlText, 'utf8').digest('hex');

          if (appliedSet.has(version)) continue;

          const stmts = splitSqlStatements(sqlText);
          for (const stmt of stmts) {
            await conn.query(stmt);
          }

          await conn.execute(
            'INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE checksum = VALUES(checksum)',
            [version, file, checksum]
          );
          appliedVersions.push(version);
        }
      }

      // Ensure default singleton rows exist safely
      await conn.execute(
        "INSERT IGNORE INTO shipping_settings (id, inside_dhaka_charge, outside_dhaka_charge, express_dhaka_charge, free_delivery_threshold, cod_enabled, cod_advance_payment_required) VALUES ('default', 70.00, 130.00, 140.00, 5000.00, 1, 1)"
      );

      schemaInitialized = true;
      lastMysqlError = null;
      return { ok: true, appliedVersions };
    } finally {
      conn.release();
    }
  } catch (err) {
    lastMysqlError = err instanceof Error ? err.message : String(err);
    return { ok: false, appliedVersions: [], error: lastMysqlError };
  }
}

export async function pingMysql(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
  serverVersion?: string;
  schemaInitialized: boolean;
  error?: string;
}> {
  const cfg = getMysqlConfigSummary();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      schemaInitialized: false,
      error: 'DB_HOST, DB_NAME, or DB_USER is not configured.',
    };
  }

  const start = Date.now();
  try {
    const row = await queryOne<RowDataPacket>('SELECT VERSION() AS version');
    const latencyMs = Date.now() - start;
    lastMysqlError = null;
    return {
      configured: true,
      connected: true,
      latencyMs,
      serverVersion: row ? String(row.version || '') : undefined,
      schemaInitialized,
    };
  } catch (err) {
    lastMysqlError = err instanceof Error ? err.message : String(err);
    return {
      configured: true,
      connected: false,
      schemaInitialized,
      error: lastMysqlError,
    };
  }
}

export function getMysqlStatusDiagnostics() {
  return {
    providerMode: resolveDataProviderMode(),
    config: getMysqlConfigSummary(),
    schemaInitialized,
    lastError: lastMysqlError,
  };
}

export function mysqlDateTime(isoOrDate?: string | Date | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toISOString().slice(0, 23).replace('T', ' ');
}

export function fromMysqlDateTime(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  const str = String(val).trim();
  if (!str) return '';
  if (str.includes('T') && str.endsWith('Z')) return str;
  const parsed = new Date(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}
