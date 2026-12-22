import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PASSWORD = 'test-password'; process.env.VERIFY_API_KEY = 'test-key';
const { sendToVerification } = await import('../src/verify-client.js');
const { base32Decode } = await import('../src/base32.js');

test('sends documents as Base32 with the same job_id; rejects a different one', async () => {
  let sent;
  globalThis.fetch = async (_url, options) => { sent = options; return { ok: true, json: async () => ({ job_id: 'JOB-1' }) }; };
  const pdf = Buffer.from('%PDF-1.7 x');
  await sendToVerification({ full_name: 'A' }, pdf, pdf, 'JOB-1');
  assert.equal(sent.body.get('job_id'), 'JOB-1');
  assert.equal(sent.headers['x-job-id'], 'JOB-1');
  assert.deepEqual(base32Decode(sent.body.get('id_document_base32')), pdf);
  assert.equal(sent.body.get('id_document'), null);
  await assert.rejects(sendToVerification({ full_name: 'A' }, pdf, pdf, 'JOB-2'), /job_id/);
});
