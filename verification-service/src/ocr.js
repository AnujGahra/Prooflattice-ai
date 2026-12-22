import { spawn } from 'node:child_process';
import path from 'node:path';
import { config, ROOT } from './config.js';

const SCRIPT = path.join(ROOT, 'ocr', 'ocr_cli.py');
let running = 0;
const waiting = [];
const LIMIT = 2;
async function slot() { if (running >= LIMIT) await new Promise((r) => waiting.push(r)); running++; }
function release() { running--; waiting.shift()?.(); }

/** OCR receives document bytes over stdin. The Python worker uses an OS temp directory and deletes it on exit. */
export async function readDocument(buffer, ext) {
  await slot();
  try {
    return await new Promise((resolve) => {
      const child = spawn(config.pythonCmd, [SCRIPT, ext], { env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = ''; let stderr = ''; let settled = false;
      const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
      const timer = setTimeout(() => { child.kill(); finish({ text: '', method: 'none', error: 'OCR timed out' }); }, 180000);
      child.stdout.setEncoding('utf8'); child.stdout.on('data', (x) => { stdout += x; if (stdout.length > 20 * 1024 * 1024) child.kill(); });
      child.stderr.setEncoding('utf8'); child.stderr.on('data', (x) => { stderr += x; });
      child.on('error', (err) => { clearTimeout(timer); finish({ text: '', method: 'none', error: `OCR could not run (${err.code || err.message})` }); });
      child.on('close', () => {
        clearTimeout(timer);
        try { const data = JSON.parse(stdout); finish({ text: data.text || '', method: data.method || 'none', error: data.error || null, marks: data.marks || [], where: data.where || [] }); }
        catch { finish({ text: '', method: 'none', error: (stderr || 'OCR output was not valid').slice(0, 300) }); }
      });
      // if Python fails to start or exits early, a write error here must not crash the server
      child.stdin.on('error', () => {});
      child.stdin.end(buffer);
    });
  } finally { release(); }
}
