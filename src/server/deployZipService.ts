import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { PROJECT_ROOT } from './dataDir.ts';

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'uploads',
  'storage',
  '.aistudio',
  '.firebase',
  '.vscode',
  '.idea',
  'coverage',
  'tmp',
]);

const EXCLUDED_EXACT_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.env.test',
  '.DS_Store',
  'Thumbs.db',
  'orliva-production-deploy.zip',
  'ORLIVA_Production_Complete.zip',
  'ORLIVA_PutulHost_MySQL_Production.zip',
  'walkthrough.md',
]);

export function isExcludedFromDeployZip(relativePosixPath: string): boolean {
  const clean = relativePosixPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return true;
  if (clean === 'server/data' || clean.startsWith('server/data/')) return true;
  if (clean === 'public/uploads' || clean.startsWith('public/uploads/')) return true;

  const segments = clean.split('/');
  for (const seg of segments) {
    if (EXCLUDED_DIR_NAMES.has(seg)) return true;
    if (EXCLUDED_EXACT_NAMES.has(seg)) return true;
    if (seg.startsWith('tmp-')) return true;
    if (seg.startsWith('.env.') && seg !== '.env.example') return true;
    if (
      seg.endsWith('.key') ||
      seg.endsWith('.pem') ||
      seg.endsWith('.p12') ||
      seg.endsWith('.pfx') ||
      seg.endsWith('.enc.json') ||
      seg.endsWith('.zip') ||
      seg.endsWith('.tar.gz') ||
      seg.endsWith('.tgz') ||
      seg.endsWith('.sql.gz') ||
      seg.endsWith('.backup.sql') ||
      seg.endsWith('.log')
    ) {
      return true;
    }
    if (seg.includes('service-account') || seg.includes('firebase-adminsdk')) {
      return true;
    }
  }
  return false;
}

export function collectDeploySourceFiles(rootDir: string = PROJECT_ROOT): string[] {
  const results: string[] = [];

  const walk = (currentDir: string, relBase: string) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (isExcludedFromDeployZip(relPosix)) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(fullPath, relPosix);
      } else if (entry.isFile()) {
        results.push(relPosix);
      }
    }
  };

  walk(rootDir, '');
  return results;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosTime, dosDate };
}

/**
 * Creates a standard PKZIP buffer containing ONLY clean, secret-free ORLIVA deployment source files.
 */
export function buildProductionDeployZipBuffer(rootDir: string = PROJECT_ROOT): {
  buffer: Buffer;
  files: string[];
} {
  const files = collectDeploySourceFiles(rootDir);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const relPath of files) {
    const absPath = path.join(rootDir, relPath);
    const stat = fs.statSync(absPath);
    const rawData = fs.readFileSync(absPath);
    const deflated = zlib.deflateRawSync(rawData, { level: 6 });
    const useDeflate = deflated.length < rawData.length;
    const compressed = useDeflate ? deflated : rawData;
    const method = useDeflate ? 8 : 0;
    const fileCrc = crc32(rawData);
    const nameBuf = Buffer.from(relPath, 'utf8');
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, compressed);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return {
    buffer: Buffer.concat([...localParts, centralDirBuffer, eocd]),
    files,
  };
}
