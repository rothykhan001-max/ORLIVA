import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

/**
 * Resolves ORLIVA's server-side persistent runtime data & uploads directory.
 * Defaults to `<projectRoot>/uploads`, or uses `ORLIVA_DATA_DIR` when mounted
 * to a persistent volume (Cloud Run Filestore/GCS FUSE, VPS disk, Railway Volume).
 */
export function getOrlivaDataDir(): string {
  const configured = (process.env.ORLIVA_DATA_DIR || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(PROJECT_ROOT, 'uploads');
}
