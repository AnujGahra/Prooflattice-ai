import path from 'node:path';
import fs from 'node:fs/promises';
import express from 'express';
import multer from 'multer';
import { config, ROOT } from './src/config.js';
import { processSubmission, ApiError, volatileReviews, findReviewByJobId } from './src/verify.js';
import { failure, requestJobId } from './src/response.js';
import { base32Decode } from './src/base32.js';
import { requireServiceToken, requireAdmin, adminLogin, loginLimiter } from './src/auth.js';

const app = express();
const HISTORY_DIR = path.join(ROOT, 'data');
const HISTORY_FILE = path.join(HISTORY_DIR, 'verification-history.json');
let savedHistory = [];
let historyWriteQueue = Promise.resolve();
async function loadHistory() {
  await fs.mkdir(HISTORY_DIR, { recursive: true });
  try { const parsed = JSON.parse(await fs.readFile(HISTORY_FILE, 'utf8')); savedHistory = Array.isArray(parsed) ? parsed : []; }
  catch (e) { if (e.code !== 'ENOENT') console.error('Could not read verification history:', e.message); savedHistory = []; }
}
async function persistReview(item) {
  const saved = {
    id: item.id, job_id: item.job_id, user_id: item.user_id,
    registration: item.registration, recommendation: item.recommendation, status: item.status,
    reason: item.reason, failed: item.failed, checks: item.checks, extracted: item.extracted,
    extracted_data: item.extracted_data, fake_document: item.fake_document,
    response: item.response, createdAt: item.createdAt
  };
  historyWriteQueue = historyWriteQueue.then(async () => {
    savedHistory = [saved, ...savedHistory.filter(x => x.job_id !== saved.job_id)].slice(0, 5000);
    const temp = `${HISTORY_FILE}.tmp`;
    await fs.writeFile(temp, JSON.stringify(savedHistory), { mode: 0o600 });
    await fs.rename(temp, HISTORY_FILE);
  });
  await historyWriteQueue;
}

// File type is checked from the file bytes in verify.js, so the client's MIME label is not trusted or required.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 2, fieldSize: 18 * 1024 * 1024 } });
const verifyUpload = upload.fields([{ name: 'id_document', maxCount: 1 }, { name: 'degree_certificate', maxCount: 1 }]);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store, no-cache, must-revalidate, private', 'Pragma': 'no-cache' });
  next();
});

// ---------------------------------------------------------------- API used by the participant portal
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ProofLattice AI' }));

// Documents arrive as Base32 text fields (10 MB of file = about 16 MB of text). Raw file parts are also accepted.
function fromBase32(text, label) {
  if (!text) return undefined;
  if (String(text).length > 17 * 1024 * 1024) throw new ApiError(413, `${label} is larger than 10 MB`);
  try { return { buffer: base32Decode(text) }; }
  catch { throw new ApiError(400, `${label} is not valid Base32`); }
}

// POST /api/v1/verify : multipart fields carry registration JSON and the two documents (Base32 text fields, or raw file parts).
app.post('/api/v1/verify', requireServiceToken, verifyUpload, async (req, res, next) => {
  try {
    const headerId = String(req.get('x-job-id') || '').trim();
    if (headerId && headerId !== String(req.body?.job_id ?? '').trim()) throw new ApiError(400, 'X-Job-Id header does not match job_id');
    const files = {
      id_document: req.files?.id_document?.[0] || fromBase32(req.body?.id_document_base32, 'id_document_base32'),
      degree_certificate: req.files?.degree_certificate?.[0] || fromBase32(req.body?.degree_certificate_base32, 'degree_certificate_base32')
    };
    const response = await processSubmission(req.body, files);
    const item = findReviewByJobId(response.job_id);
    if (item) await persistReview(item);
    res.json(response);
  } catch (e) { next(e); }
});

// Same JSON report again, looked up by the caller's job_id (only while the review is in memory).
app.get('/api/v1/report/:jobId', requireServiceToken, (req, res) => {
  const item = findReviewByJobId(req.params.jobId);
  if (!item) return res.status(404).json(failure(req, 'No active report for this job_id. It may have expired or the server restarted.'));
  res.json(item.response);
});

app.get('/api/status/:jobId', requireServiceToken, (req, res) => {
  const item = findReviewByJobId(req.params.jobId);
  if (!item) return res.status(404).json(failure(req, 'No active in-memory review. Results are not persisted.'));
  const { job_id, review_id, recommendation, reason, validation_summary } = item.response;
  res.json({ success: true, job_id, status: item.status, recommendation, reason, review_id, validation_summary });
});

// ---------------------------------------------------------------- Admin panel API
app.post('/api/admin/login', loginLimiter, express.json({ limit: '10kb' }), (req, res) => {
  const token = adminLogin(req.body?.email, req.body?.password);
  if (!token) return res.status(401).json({ error: 'Incorrect email address or password. Please try again.' });
  res.json({ token, email: config.adminEmail });
});

function historyList(q = '') {
  const query = String(q || '').trim().toLowerCase();
  const merged = [...savedHistory];
  for (const live of volatileReviews.values()) {
    const idx = merged.findIndex(x => x.job_id === live.job_id);
    if (idx >= 0) merged[idx] = live; else merged.unshift(live);
  }
  return merged.filter(x => !query || [x.user_id, x.registration?.name, x.registration?.email, x.registration?.college_name].some(v => String(v || '').toLowerCase().includes(query)))
    .sort((a,b) => b.createdAt - a.createdAt);
}
function historySummary(x) {
  return { id:x.id, job_id:x.job_id, user_id:x.user_id, full_name:x.registration?.name, email:x.registration?.email,
    mobile:x.registration?.mobile, college_name:x.registration?.college_name, status:x.status, recommendation:x.recommendation,
    name_on_id_ok:x.checks?.name_on_id?.ok, name_on_id_status:x.checks?.name_on_id?.status,
    name_on_degree_ok:x.checks?.name_on_degree?.ok, name_on_degree_status:x.checks?.name_on_degree?.status,
    college_ok:x.checks?.college?.ok, college_status:x.checks?.college?.status,
    fake_document:Boolean(x.fake_document?.detected), date_of_birth_status:x.checks?.date_of_birth?.status,
    domain_status:x.checks?.domain?.status, reason:x.reason, created_at:new Date(x.createdAt).toISOString() };
}
app.get('/api/admin/summary', requireAdmin, (_req, res) => {
  const items = historyList();
  res.json({ total:items.length, review:items.length, recommended_valid:items.filter(x=>x.recommendation==='VALID').length,
    recommended_invalid:items.filter(x=>x.recommendation==='INVALID').length });
});
app.get('/api/admin/submissions', requireAdmin, (req, res) => {
  res.json({ items: historyList(req.query.q).map(historySummary) });
});
app.get('/api/admin/history', requireAdmin, (req, res) => {
  res.json({ items: historyList(req.query.q).map(historySummary) });
});
app.get('/api/admin/submissions/:id', requireAdmin, (req, res) => {
  const s = volatileReviews.get(req.params.id) || savedHistory.find(x => x.id === req.params.id);
  if (!s) return res.status(404).json({ error:'History record not found.' });
  res.json({ submission:{ id:s.id, job_id:s.job_id, user_id:s.user_id, ...s.registration, status:s.status,
    recommendation:s.recommendation, reason:s.reason, checks:s.checks, extracted:s.extracted, extracted_data:s.extracted_data,
    validation_summary:s.response?.validation_summary || [], fake_document:s.fake_document, history_only:!volatileReviews.has(req.params.id) } });
});

app.get('/api/admin/submissions/:id/file/:kind', requireAdmin, (req, res) => {
  const s = volatileReviews.get(req.params.id);
  if (!s || !s.idFile || !s.degreeFile) return res.status(404).json({ error: 'Document preview is available only while the original review session is active. The verification result remains in history.' });
  const isId = req.params.kind === 'id';
  if (!isId && req.params.kind !== 'degree') return res.status(400).json({ error: 'kind must be id or degree' });
  const buffer = isId ? s.idFile : s.degreeFile;
  const ext = isId ? s.idExt : s.degreeExt;
  res.type({ '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext]);
  res.set('Content-Disposition', 'inline');
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.send(buffer);
});

app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

app.use('/api', (req, res) => res.status(404).json(failure(req, 'The requested API endpoint was not found.')));

app.use((err, req, res, _next) => {
  let status = 500, message = 'Something went wrong during verification. Please try again later.';
  if (err instanceof ApiError) { status = err.status; message = err.message; }
  else if (err instanceof multer.MulterError) { status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'The uploaded document exceeds the allowed file size.' : err.code === 'LIMIT_UNEXPECTED_FILE' ? 'An unexpected document was uploaded. Please check the upload fields.' : 'The upload exceeds the allowed limits or contains incorrect fields.'; }
  else if (err?.type === 'entity.too.large') { status = 413; message = 'The request is too large.'; }
  else if (err?.type === 'entity.parse.failed') { status = 400; message = 'The request body must contain valid JSON.'; }
  else if (/multipart|boundary|unexpected end of form/i.test(err?.message || '')) { status = 400; message = 'The upload request could not be read. Please try again.'; }
  // Do not log request bodies, OCR text, document contents, or personal data.
  if (status === 500) console.error(`[job ${requestJobId(req) || '-'}] ${err?.message || 'Unhandled application error'}`);
  res.status(status).json(failure(req, message));
});

await loadHistory();
app.listen(config.port, () => console.log(`ProofLattice AI running on http://localhost:${config.port} (persistent result history enabled; source documents are temporary)`));
