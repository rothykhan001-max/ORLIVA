#!/usr/bin/env node
/**
 * Quick cPanel / PutulHost pre-flight CLI verification:
 *   node scripts/check-hosting-env.mjs
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';

const requiredDirs = ['dist', 'database/schema.sql', 'app.cjs', 'package.json'];
const missingArtifacts = requiredDirs.filter((p) => !fs.existsSync(path.resolve(process.cwd(), p)));

const envChecks = [
  ['NODE_ENV', process.env.NODE_ENV],
  ['APP_URL', process.env.APP_URL],
  ['DB_HOST', process.env.DB_HOST],
  ['DB_NAME', process.env.DB_NAME],
  ['DB_USER', process.env.DB_USER],
  ['SESSION_SECRET', process.env.SESSION_SECRET],
  ['SECURITY_ENCRYPTION_KEY', process.env.SECURITY_ENCRYPTION_KEY],
  ['PAYMENT_CANCEL_TOKEN_SECRET', process.env.PAYMENT_CANCEL_TOKEN_SECRET],
  ['ORLIVA_DATA_DIR', process.env.ORLIVA_DATA_DIR],
];

console.log('=== ORLIVA PutulHost cPanel Environment Check ===');
console.log('Node Version:', process.version);
console.log('Missing Build Artifacts:', missingArtifacts.length === 0 ? 'None (Ready)' : missingArtifacts.join(', '));
for (const [key, val] of envChecks) {
  console.log(`  ${key}: ${val && String(val).trim() ? 'CONFIGURED' : 'NOT SET'}`);
}
