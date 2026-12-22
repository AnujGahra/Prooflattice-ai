// Usage: node examples/send_sample.mjs <id-file> <degree-file> [job_id]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base32Encode } from '../src/base32.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loadEnv = () => {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
};
loadEnv();
const [idPath, degreePath, jobId = `JOB-${Date.now()}`] = process.argv.slice(2);
if (!idPath || !degreePath) {
  console.error('Usage: node examples/send_sample.mjs <id-file> <degree-file> [job_id]');
  process.exit(1);
}
const form = new FormData();
form.set('job_id', jobId);
form.set('registration', JSON.stringify({ name: 'Sample Participant', email: 'sample@example.org', college_name: 'Sample Institute of Technology', date_of_birth: '2001-05-12', domain: 'Computer Science and Engineering' }));
form.set('id_document_base32', base32Encode(fs.readFileSync(idPath)));
form.set('degree_certificate_base32', base32Encode(fs.readFileSync(degreePath)));
const response = await fetch(`${process.env.VERIFY_URL || 'http://localhost:4000'}/api/v1/verify`, {
  method: 'POST', headers: { 'x-api-key': process.env.INTERNAL_SERVICE_TOKEN, 'x-job-id': jobId }, body: form
});
const result = await response.json();
console.log(JSON.stringify(result, null, 2));
if (result.job_id !== jobId) throw new Error('Response job_id did not match request job_id');
if (!response.ok) process.exitCode = 1;
