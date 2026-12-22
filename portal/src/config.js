import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env') });
const required = ['DB_PASSWORD', 'VERIFY_API_KEY'];
for (const key of required) if (!process.env[key] || process.env[key].startsWith('CHANGE_') || process.env[key].startsWith('PASTE_')) throw new Error(`Set ${key} in .env before starting ProofLattice Portal`);
export const config = {
  root,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  db: { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), database: process.env.DB_NAME || 'prooflattice', user: process.env.DB_USER || 'prooflattice_app', password: process.env.DB_PASSWORD, waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4' },
  verifyApiUrl: (process.env.VERIFY_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, ''),
  verifyApiKey: process.env.VERIFY_API_KEY,
  requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 290000),
  uploadDir: path.resolve(root, process.env.UPLOAD_DIR || './uploads'),
  maxFileBytes: Number(process.env.MAX_FILE_MB || 10) * 1024 * 1024
};
