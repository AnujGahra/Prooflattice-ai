import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Small dotenv-compatible loader to avoid a runtime dependency for environment loading.
const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || Object.hasOwn(process.env, m[1])) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[m[1]] = value;
  }
}
const need = (name, min = 16) => {
  const v = (process.env[name] || '').trim();
  if (v.length < min) {
    console.error(`Config error: ${name} is missing or too short (min ${min} characters). Copy .env.example to .env and fill it.`);
    process.exit(1);
  }
  return v;
};
export const config = {
  port: Number(process.env.PORT || 4000),
  serviceToken: need('INTERNAL_SERVICE_TOKEN', 24),
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase(),
  adminPassword: need('ADMIN_PASSWORD', 8),
  pythonCmd: process.env.PYTHON_CMD || 'python',
  ollamaEnabled: String(process.env.OLLAMA_ENABLED || 'true').toLowerCase() === 'true',
  ollamaBaseUrl: (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  ollamaModel: process.env.OLLAMA_MODEL || 'gemma3:4b',
  ollamaTimeoutMs: Math.max(10000, Number(process.env.OLLAMA_TIMEOUT_MS || 60000)),
};
