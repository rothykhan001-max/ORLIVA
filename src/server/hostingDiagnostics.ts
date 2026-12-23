import fs from 'fs';
import os from 'os';
import path from 'path';
import { getOrlivaDataDir } from './dataDir.ts';
import { getMysqlConfigSummary, pingMysql, resolveDataProviderMode } from './mysqlDb.ts';

const LOG_MAX_BYTES = 2 * 1024 * 1024; // 2 MB max per file for 5 GB NVMe PutulHost hosting
const LOG_MAX_ARCHIVES = 3;

export function appendRotatingAppLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  try {
    const dataDir = getOrlivaDataDir();
    const logsDir = path.resolve(dataDir, 'logs');
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true });
    }
    const logFile = path.join(logsDir, 'orliva-app.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size >= LOG_MAX_BYTES) {
      for (let i = LOG_MAX_ARCHIVES - 1; i >= 1; i -= 1) {
        const src = path.join(logsDir, `orliva-app.${i}.log`);
        const dst = path.join(logsDir, `orliva-app.${i + 1}.log`);
        if (fs.existsSync(src)) fs.renameSync(src, dst);
      }
      fs.renameSync(logFile, path.join(logsDir, 'orliva-app.1.log'));
    }
    const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
    fs.appendFileSync(logFile, line, 'utf8');
  } catch {
    // Non-blocking logger
  }
}

export async function runHostingCompatibilityDiagnostics() {
  const dataDir = getOrlivaDataDir();
  const mysqlCfg = getMysqlConfigSummary();
  const mysqlPing = await pingMysql();

  let dataDirWritable = false;
  try {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const probe = path.join(dataDir, `.write-probe-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    dataDirWritable = true;
  } catch {
    dataDirWritable = false;
  }

  const mem = process.memoryUsage();

  return {
    checkedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    providerMode: resolveDataProviderMode(),
    appUrlConfigured: Boolean((process.env.APP_URL || '').trim() && process.env.APP_URL !== 'MY_APP_URL'),
    dataDir,
    dataDirWritable,
    mysql: {
      configured: mysqlCfg.configured,
      connected: mysqlPing.connected,
      latencyMs: mysqlPing.latencyMs,
      serverVersion: mysqlPing.serverVersion,
      poolLimit: mysqlCfg.connectionLimit,
      error: mysqlPing.error,
    },
    securityKeys: {
      sessionSecretConfigured: Boolean((process.env.SESSION_SECRET || '').trim()),
      securityEncryptionKeyConfigured: Boolean((process.env.SECURITY_ENCRYPTION_KEY || '').trim()),
      paymentCancelTokenSecretConfigured: Boolean((process.env.PAYMENT_CANCEL_TOKEN_SECRET || '').trim()),
      integrationsMasterKeyConfigured: Boolean(
        (process.env.INTEGRATIONS_MASTER_KEY || process.env.SECURITY_ENCRYPTION_KEY || '').trim()
      ),
    },
    optionalIntegrations: {
      geminiAiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      telegramConfigured: Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim()),
    },
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
  };
}
