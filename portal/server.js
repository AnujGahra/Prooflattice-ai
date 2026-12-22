import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import helmet from 'helmet';
import { config } from './src/config.js';
import { pool, initDb } from './src/db.js';
import { sendToVerification } from './src/verify-client.js';
import { validEmail, validMobile, validDateOfBirth, fileExtensionFromBuffer } from './src/validation.js';

// Only known validation errors may be shown to the browser.
class InputError extends Error {}
const app = express();
app.disable('x-powered-by');
// upgrade-insecure-requests would break the portal when opened over plain HTTP from another LAN computer
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' }, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(config.root, 'public')));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxFileBytes, files: 2 }, fileFilter: (_req, file, cb) => {
  const allowed = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  cb(allowed.has(file.mimetype) ? null : new InputError('Only PDF, JPG, PNG and WEBP documents are accepted.'), allowed.has(file.mimetype));
} });
const fields = upload.fields([{ name: 'identity_document', maxCount: 1 }, { name: 'degree_certificate', maxCount: 1 }]);
function safeText(v, max = 300) { return String(v ?? '').trim().slice(0, max); }
function fileExt(file) {
  const ext = fileExtensionFromBuffer(file.buffer);
  if (!ext) throw new InputError(`The ${file.fieldname === 'identity_document' ? 'identity document' : 'degree certificate'} must be a valid PDF, PNG, JPEG or WEBP file.`);
  return ext;
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ProofLattice Portal' }));

// Polling endpoint: returns immediately with the saved state while AI verification runs in the background.
app.get('/api/verification/:jobId', async (req, res) => {
  try {
    const jobId = safeText(req.params.jobId, 80);
    const [rows] = await pool.query('SELECT participant_id, job_id, verification_status, recommendation, verification_reason, verification_payload FROM participants WHERE job_id=? LIMIT 1', [jobId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Verification job was not found.' });
    const row = rows[0];
    let payload = row.verification_payload || null;
    if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
    const status = row.recommendation || row.verification_status || 'SUBMITTED';
    return res.json({
      success: true, participant_id: row.participant_id, job_id: row.job_id,
      status, recommendation: row.recommendation || null,
      reason: row.verification_reason || '',
      ...(payload && typeof payload === 'object' ? payload : {})
    });
  } catch (error) {
    console.error('Verification status lookup failed:', error.message);
    return res.status(500).json({ success: false, error: 'Unable to load verification status.' });
  }
});

// Registration history: result metadata only; uploaded document bytes are never returned by this endpoint.
app.get('/api/history', async (_req, res) => {
  try {
    const [rows] = await pool.query(`SELECT participant_id, job_id, full_name, email, college_name, university_name, domain, verification_status, recommendation, verification_reason, verification_payload, created_at FROM participants ORDER BY created_at DESC LIMIT 500`);
    res.json({ success: true, items: rows.map(r => ({
      participant_id: r.participant_id, job_id: r.job_id, full_name: r.full_name, email: r.email,
      college_name: r.college_name, university_name: r.university_name, domain: r.domain,
      verification_status: r.verification_status, recommendation: r.recommendation || r.verification_status,
      reason: r.verification_reason, result: r.verification_payload,
      created_at: r.created_at
    })) });
  } catch (error) { console.error('History lookup failed:', error.message); res.status(500).json({ success: false, error: 'Unable to load registration history.' }); }
});

// Permanently delete every ProofLattice Portal registration/history record and its stored documents.
// The client must explicitly send the confirmation phrase to prevent accidental deletion.
app.delete('/api/history', async (req, res) => {
  if (req.body?.confirmation !== 'DELETE_ALL_HISTORY') {
    return res.status(400).json({ success: false, error: 'Explicit confirmation is required.' });
  }
  const conn = await pool.getConnection();
  let participantIds = [];
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT participant_id FROM participants FOR UPDATE');
    participantIds = rows.map(r => String(r.participant_id));
    await conn.query('DELETE FROM participants');
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    console.error('History deletion failed:', error.message);
    return res.status(500).json({ success: false, error: 'Unable to delete registration history.' });
  } finally { conn.release(); }

  // Remove only directories named by participant IDs returned from the database.
  const uploadRoot = path.resolve(config.uploadDir);
  const cleanup = await Promise.allSettled(participantIds.map(async id => {
    const target = path.resolve(uploadRoot, id);
    if (path.dirname(target) !== uploadRoot) return;
    await fs.rm(target, { recursive: true, force: true });
  }));
  const failedFiles = cleanup.filter(x => x.status === 'rejected').length;
  return res.json({ success: true, deleted_records: participantIds.length, document_cleanup_failures: failedFiles,
    message: failedFiles ? 'History records deleted; some stored document folders could not be removed.' : 'All registration history and associated stored documents were permanently deleted.' });
});
app.post('/api/register', fields, async (req, res) => {
  let savedDir;
  try {
    const full_name = safeText(req.body.full_name, 200);
    const email = safeText(req.body.email, 200).toLowerCase();
    const mobile = safeText(req.body.mobile, 20);
    const college_name = safeText(req.body.college_name, 300);
    const university_name = safeText(req.body.university_name, 300);
    const gender = safeText(req.body.gender, 30);
    const category = safeText(req.body.category, 60);
    const qualification = safeText(req.body.qualification, 120);
    const designation = safeText(req.body.designation, 160);
    const id_type = safeText(req.body.id_type, 60);
    const date_of_birth = safeText(req.body.date_of_birth, 10);
    const domain = safeText(req.body.domain, 160);
    const idFile = req.files?.identity_document?.[0];
    const degreeFile = req.files?.degree_certificate?.[0];
    if (!full_name || !email || !mobile || !college_name) return res.status(400).json({ success: false, error: 'Name, email, mobile and college name are required.' });
    if (!validEmail(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address.' });
    if (!/^[+().\-\s0-9]{8,20}$/.test(mobile) || mobile.replace(/\D/g, '').length < 8) return res.status(400).json({ success: false, error: 'Enter a valid mobile number.' });
    if (!validDateOfBirth(date_of_birth)) return res.status(400).json({ success: false, error: 'Enter a valid date of birth.' });
    if (!domain) return res.status(400).json({ success: false, error: 'Domain / branch is required.' });
    if (!idFile || !degreeFile) return res.status(400).json({ success: false, error: 'Upload both identity document and degree certificate.' });
    const idExt = fileExt(idFile), degreeExt = fileExt(degreeFile);
    const participantId = `PL-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const jobId = `JOB-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
    savedDir = path.join(config.uploadDir, participantId);
    await fs.mkdir(savedDir, { recursive: true });
    const idName = `identity${idExt}`, degreeName = `degree${degreeExt}`;
    await Promise.all([fs.writeFile(path.join(savedDir, idName), idFile.buffer, { flag: 'wx' }), fs.writeFile(path.join(savedDir, degreeName), degreeFile.buffer, { flag: 'wx' })]);
    const participant = { participant_id: participantId, full_name, email, mobile, college_name, university_name, gender, category, qualification, designation, id_type, date_of_birth, domain };
    await pool.execute(`INSERT INTO participants (participant_id,job_id,full_name,email,mobile,college_name,university_name,gender,category,qualification,designation,id_type,date_of_birth,domain,id_file_name,degree_file_name,verification_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'SUBMITTED')`, [participantId,jobId,full_name,email,mobile,college_name,university_name,gender,category,qualification,designation,id_type,date_of_birth,domain,idName,degreeName]);
    savedDir = undefined; // the row now refers to these files, so later errors must not delete them

    // Start AI verification without holding the participant's HTTP request open.
    // Buffers are retained in this background task only until the remote verifier responds.
    void (async () => {
      try {
        await pool.execute('UPDATE participants SET verification_status=? WHERE participant_id=? AND job_id=?', ['PROCESSING', participantId, jobId]);
        const result = await sendToVerification(participant, idFile.buffer, degreeFile.buffer, jobId);
        const recommendation = ['VALID', 'INVALID', 'MANUAL_REVIEW'].includes(result.recommendation) ? result.recommendation : 'MANUAL_REVIEW';
        await pool.execute('UPDATE participants SET verification_status=?, recommendation=?, verification_reason=?, verification_payload=?, extracted_data=? WHERE participant_id=? AND job_id=?', [recommendation, recommendation, safeText(result.reason, 1000), JSON.stringify(result), result.extracted_data ? JSON.stringify(result.extracted_data) : null, participantId, jobId]);
        console.log(`[job ${jobId}] verification completed: ${recommendation}`);
      } catch (error) {
        await pool.execute('UPDATE participants SET verification_status=?, verification_reason=? WHERE participant_id=? AND job_id=?', ['VERIFICATION_PENDING', 'Verification could not be completed. Your registration is saved; please contact the review administrator.', participantId, jobId]).catch(dbError => console.error(`[job ${jobId}] status update failed:`, dbError.message));
        console.error(`[job ${jobId}] verification failed:`, error.message);
      }
    })();

    return res.status(202).json({
      success: true, submitted: true, participant_id: participantId, job_id: jobId,
      verification_status: 'SUBMITTED', status_url: `/api/verification/${encodeURIComponent(jobId)}`,
      message: 'Registration submitted successfully. AI document verification is now running.'
    });
  } catch (error) {
    if (savedDir) await fs.rm(savedDir, { recursive: true, force: true }).catch(() => {});
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, error: 'Duplicate participant ID. Please submit again.' });
    console.error('Registration request failed:', error.message);
    // database/disk errors carry a code; do not show their internals to the browser
    if (error instanceof InputError) return res.status(400).json({ success: false, error: error.message });
    return res.status(500).json({ success: false, error: 'Unable to save your registration. Please try again later.' });
  }
});


app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'The requested API endpoint was not found.' }));
app.use((err, _req, res, _next) => {
  let status = 500, message = 'Something went wrong. Please try again later.';
  if (err instanceof InputError) { status = 400; message = err.message; }
  else if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'The uploaded document exceeds the allowed file size.' :
      err.code === 'LIMIT_UNEXPECTED_FILE' ? 'An unexpected document was uploaded. Please upload one identity document and one degree certificate.' :
      'Unable to accept the uploaded documents. Please check the files and try again.';
  } else if (err?.type === 'entity.too.large') { status = 413; message = 'The request is too large.'; }
  else if (err?.type === 'entity.parse.failed') { status = 400; message = 'The request body must contain valid JSON.'; }
  else if (/multipart|boundary|unexpected end of form/i.test(err?.message || '')) { status = 400; message = 'The upload request could not be read. Please try again.'; }
  if (status === 500) console.error('Request error:', err?.message || 'Unhandled application error');
  res.status(status).json({ success: false, error: message });
});

await initDb();
app.listen(config.port, config.host, () => console.log(`ProofLattice Portal running on http://localhost:${config.port} (${config.host})`));
