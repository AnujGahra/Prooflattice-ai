import crypto from 'node:crypto';
import { config } from './config.js';
import { JOB_ID_PATTERN } from './job-id.js';
import { readDocument } from './ocr.js';
import { nameMatch, collegeMatch } from './matcher.js';
import { extractWithLlm, dropImplausible } from './llm.js';
import { matchDateOfBirth, matchDomain } from './dob-domain.js';
import { extractDateOfBirth, extractCgpa, extractDgpa, extractAcademicYear, extractDomain, extractCollegeName, stripLabel, branchOnly, extractDivision } from './extract.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Validate document bytes by signature (after Base32 decoding or a raw upload). */
export function validateUploadedFile(file, label) {
  if (!file?.buffer?.length) throw new ApiError(400, `${label} is missing (send ${label}_base32 or a raw ${label} file)`);
  const buf = file.buffer;
  if (buf.length > MAX_FILE_BYTES) throw new ApiError(413, `${label} is larger than 10 MB`);
  let ext = null;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') ext = '.pdf';
  else if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ext = '.png';
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = '.jpg';
  else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') ext = '.webp';
  if (!ext) throw new ApiError(400, `${label} must be a PDF, PNG, JPEG or WEBP file`);
  return { buf, ext };
}

// Field names the other system may use for each value (first match wins). Keys are compared in lower case without _ - or spaces.
const ALIASES = {
  name: ['name', 'fullname', 'participantname', 'candidatename', 'username'],
  mobile: ['mobile', 'mobileno', 'mobilenumber', 'phone', 'phoneno', 'contact', 'contactno'],
  email: ['email', 'emailid', 'emailaddress', 'mail'],
  college_name: ['collegename', 'college', 'institute', 'institutename', 'institution', 'institutionname'],
  university_name: ['universityname', 'university'],
  gender: ['gender', 'sex'],
  category: ['category', 'caste', 'castecategory'],
  qualification: ['qualification', 'academicqualification', 'education'],
  designation: ['designation', 'post', 'position'],
  date_of_birth: ['dateofbirth', 'dob', 'birthdate'],
  domain: ['domain', 'branch', 'specialization', 'specialisation', 'stream', 'discipline'],
  id_type: ['idtype', 'idproof', 'idprooftype', 'idcardtype', 'identitytype', 'idname'],
};
const squash = (k) => String(k).toLowerCase().replace(/[\s_-]+/g, '');

/** Registration may arrive as a JSON string (as agreed) or as an object. Unknown extra fields are ignored. */
export function parseRegistration(raw) {
  let reg = raw;
  if (typeof raw === 'string') {
    try { reg = JSON.parse(raw); } catch { throw new ApiError(400, 'registration must be a JSON string'); }
    if (typeof reg === 'string') { try { reg = JSON.parse(reg); } catch { /* double-encoded JSON that is still bad */ } }
  }
  if (!reg || typeof reg !== 'object' || Array.isArray(reg)) throw new ApiError(400, 'registration must be a JSON object');
  const flat = {};
  for (const [k, v] of Object.entries(reg)) if (v != null && typeof v !== 'object') flat[squash(k)] = String(v).trim();
  const out = {};
  const max = { name: 200, mobile: 20, email: 200, college_name: 300, university_name: 300, gender: 30, category: 60, qualification: 120, designation: 160, id_type: 60, date_of_birth: 30, domain: 160 };
  for (const [field, names] of Object.entries(ALIASES)) {
    const hit = names.find((n) => flat[n]);
    out[field] = hit ? flat[hit].slice(0, max[field]) : '';
  }
  for (const k of ['name', 'email', 'college_name']) if (!out[k]) throw new ApiError(400, `registration.${k} is required`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new ApiError(400, 'registration.email is not a valid email');
  return out;
}

/** Pure decision: five checks decide VALID. A registered affiliated university is an accepted alternative institution identity when the certificate prints the university instead of the college. */
export function evaluate(reg, idText, degreeText, llm = {}) {
  const readable = (t) => String(t || '').replace(/\s/g, '').length >= 15;
  const candidate = (field) => {
    const f = field || {};
    return f.value && f.evidence && Number(f.confidence) >= 0.75
      ? String(f.value).trim()
      : '';
  };
  const decide = ({ registered, text, llmField, matcher, labels, fieldLabel }) => {
    let llmValue = candidate(llmField);
    // A Hindi reading of a bilingual card is not a disagreement with an English registration.
    if (/[a-z]/i.test(registered || '') && !/[a-z]/i.test(llmValue)) llmValue = '';
    const labelValue = extractNamedValue(text, labels);
    const ocrMatch = readable(text) ? matcher(registered, text) : { ok: false };
    const labelledMatch = labelValue ? matcher(registered, labelValue) : { ok: false };
    const llmMatch = llmValue ? matcher(registered, llmValue) : { ok: false };
    if (llmValue && ocrMatch.ok && !llmMatch.ok) {
      return { ok: false, status: 'MANUAL_REVIEW', score: 0, reason: `${fieldLabel}: OCR and LLM extraction disagree`, source: 'conflict' };
    }
    if (llmValue && llmMatch.ok) {
      return { ok: true, status: 'MATCHED', score: llmMatch.score, reason: null, source: 'llm' };
    }
    if (ocrMatch.ok) {
      return { ok: true, status: 'MATCHED', score: ocrMatch.score, reason: null, source: 'tesseract' };
    }
    if (labelValue) {
      return { ok: false, status: 'INVALID', score: labelledMatch.score || 0, reason: `${fieldLabel} does not match the registered value`, source: 'tesseract-labelled-field' };
    }
    if (llmValue && !llmMatch.ok) {
      return { ok: false, status: 'INVALID', score: llmMatch.score || 0, reason: `${fieldLabel} does not match the registered value`, source: 'llm' };
    }
    return {
      ok: false, status: 'MANUAL_REVIEW', score: 0,
      reason: readable(text) ? `${fieldLabel} could not be identified reliably` : `${fieldLabel} document is unreadable`,
      source: 'insufficient-evidence'
    };
  };

  const name_on_id = decide({
    registered: reg.name, text: idText, llmField: llm.id?.participant_name,
    matcher: nameMatch, labels: ['full name', 'name', 'नाम (अंग्रेजी)', 'नाम (अंग्रेज़ी)'],
    fieldLabel: 'Name on ID'
  });
  const name_on_degree = decide({
    registered: reg.name, text: degreeText, llmField: llm.degree?.participant_name,
    matcher: nameMatch, labels: ['candidate name', 'student name', 'name of student', 'name'],
    fieldLabel: 'Name on degree certificate'
  });
  const college = decide({
    registered: reg.college_name, text: degreeText, llmField: llm.degree?.college_name,
    matcher: collegeMatch, labels: ['college name', 'institute name', 'institution name', 'college', 'institute', 'institution', 'university name', 'university'],
    fieldLabel: 'College / university name on degree certificate'
  });
  // Many degree certificates print only the awarding university, not the affiliated college.
  // Accept either registered identity, but only when the university was explicitly supplied
  // by ProofLattice Portal and independently matches the certificate evidence.
  const university = reg.university_name && readable(degreeText)
    ? collegeMatch(reg.university_name, degreeText) : null;
  if (!college.ok && university?.ok) {
    college.ok = true;
    college.status = 'MATCHED';
    college.score = university.score;
    college.reason = null;
    college.source = 'registered-university';
  }
  const date_of_birth = matchDateOfBirth(reg.date_of_birth, idText, candidate(llm.id?.date_of_birth));
  // Keep domain validation consistent with buildExtractedData(): the report displays
  // an LLM domain when confidence is >= 0.5. Do not ignore that same visible value
  // during validation merely because the generic high-confidence gate is 0.75.
  const visibleDomain = llm.degree?.domain;
  const domainLlmValue = visibleDomain?.value && Number(visibleDomain.confidence) >= 0.5
    ? String(visibleDomain.value).trim()
    : candidate(visibleDomain);
  const domain = matchDomain(reg.domain, degreeText, domainLlmValue);
  const required = { name_on_id, date_of_birth, name_on_degree, college, domain };
  const checks = { ...required, university };
  const failed = Object.entries(required)
    .filter(([, v]) => v.status !== 'MATCHED').map(([k]) => k);
  const needsReview = Object.values(required)
    .some((v) => v.status === 'MANUAL_REVIEW' || v.status === 'REVIEW');
  const invalid = Object.values(required)
    .some((v) => v.status === 'INVALID');
  const recommendation = invalid ? 'INVALID' : needsReview ? 'MANUAL_REVIEW' : 'VALID';
  return { ok: recommendation === 'VALID', recommendation, failed, checks };
}

// one verification per participant at a time (this server runs as one process)
const locks = new Map();
async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((r) => { release = r; });
  const tail = prev.then(() => mine);
  locks.set(key, tail);
  await prev;
  try { return await fn(); } finally { release(); if (locks.get(key) === tail) locks.delete(key); }
}

function cleanOcrLine(value) {
  return String(value || '').replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

function extractNamedValue(text, labels) {
  const lines = String(text || '').split(/\r?\n/).map(cleanOcrLine).filter(Boolean);
  const escaped = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  for (let i = 0; i < lines.length; i++) {
    for (const label of escaped) {
      // Accept both "Name: Person" and layouts where the value is on the next OCR line.
      const m = lines[i].match(new RegExp('(?:^|/\\s*)' + label + '\\s*[:：-]\\s*(.*)$', 'i'));
      if (m && m[1].trim().length > 2) return cleanOcrLine(m[1]);
      if (new RegExp('^' + label + '\\s*[:：-]?\\s*$', 'i').test(lines[i]) && lines[i + 1]) {
        const next = cleanOcrLine(lines[i + 1]);
        if (next.length > 2) return next;
      }
    }
  }
  return '';
}

function matchingOcrEvidence(registered, text) {
  const lines = String(text || '').split(/\r?\n/).map(cleanOcrLine).filter(Boolean);
  // Search individual lines and short adjacent windows so multi-line OCR layouts remain visible.
  for (let width = 1; width <= 3; width++) {
    for (let i = 0; i + width <= lines.length; i++) {
      const candidate = lines.slice(i, i + width).join(' · ');
      if (nameMatch(registered, candidate).ok) return candidate.slice(0, 300);
    }
  }
  return '';
}

function collegeOcrEvidence(registered, text) {
  const lines = String(text || '').split(/\r?\n/).map(cleanOcrLine).filter(Boolean);
  for (let width = 1; width <= 4; width++) {
    for (let i = 0; i + width <= lines.length; i++) {
      const candidate = lines.slice(i, i + width).join(' · ');
      if (collegeMatch(registered, candidate).ok) return candidate.slice(0, 300);
    }
  }
  return '';
}

function extractHindiName(text) {
  const lines = String(text || '').split(/\r?\n/).map(cleanOcrLine).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (/नाम|name\s*\(\s*hindi\s*\)/i.test(lines[i])) {
      const inline = lines[i].replace(/^.*?(?:नाम|name\s*\(\s*hindi\s*\))\s*[:：-]?\s*/i, '').trim();
      if (/[\u0900-\u097F]{2,}/u.test(inline)) return inline.slice(0, 200);
      const next = lines[i + 1] || '';
      if (/[\u0900-\u097F]{2,}/u.test(next)) return next.slice(0, 200);
    }
  }
  // If OCR sees a Devanagari line without a label, retain it only when it is short enough
  // to plausibly be the name line; unrelated ID fields are deliberately not exposed.
  return lines.find((line) => /[\u0900-\u097F]{2,}/u.test(line) && line.length <= 100 && !/भारत|सरकार|जन्म|पता|पिता|माता|पुरुष|महिला/u.test(line)) || '';
}

export function buildExtractedReport(reg, idText, degreeText, checks) {
  const idEnglishLabel = extractNamedValue(idText, ['full name', 'name', 'नाम (अंग्रेजी)', 'नाम (अंग्रेज़ी)']);
  const idEnglishEvidence = matchingOcrEvidence(reg.name, idText);
  const idEnglish = stripLabel((checks.name_on_id.ok && idEnglishEvidence) || idEnglishLabel || idEnglishEvidence);
  const idHindi = extractHindiName(idText);

  const degreeNameLabel = extractNamedValue(degreeText, ['candidate name', 'student name', 'name of student', 'name']);
  const degreeNameEvidence = matchingOcrEvidence(reg.name, degreeText);
  const degreeName = stripLabel((checks.name_on_degree.ok && degreeNameEvidence) || degreeNameLabel || degreeNameEvidence);

  const degreeCollegeLabel = extractNamedValue(degreeText, ['college name', 'institute name', 'institution name', 'college', 'institute', 'institution']);
  const degreeCollegeEvidence = collegeOcrEvidence(reg.college_name, degreeText);
  const degreeCollege = (checks.college.ok && degreeCollegeEvidence) || degreeCollegeLabel || degreeCollegeEvidence;

  const idRows = [];
  if (idEnglish) idRows.push({ field: 'Name (English)', value: idEnglish, status: checks.name_on_id.status || (checks.name_on_id.ok ? 'MATCHED' : 'MISMATCH') });
  if (idHindi) idRows.push({ field: 'Name (Hindi)', value: idHindi, status: 'EXTRACTED' });
  if (!idRows.length) idRows.push({ field: 'Name', value: checks.name_on_id.ok ? 'Name matched in OCR text; OCR line could not be isolated' : 'No name line confidently identified in OCR output', status: checks.name_on_id.ok ? 'MATCHED — REVIEW EXTRACTION' : (checks.name_on_id.status || 'NOT_FOUND') });

  return {
    id: idRows,
    certificate: [
      { field: 'Name', value: degreeName || (checks.name_on_degree.ok ? 'Name matched in OCR text; OCR line could not be isolated' : 'No name line confidently identified in OCR output'), status: degreeName ? (checks.name_on_degree.status || (checks.name_on_degree.ok ? 'MATCHED' : 'MISMATCH')) : (checks.name_on_degree.ok ? 'MATCHED — REVIEW EXTRACTION' : (checks.name_on_degree.status || 'NOT_FOUND')) },
      { field: 'College Name', value: degreeCollege || (checks.college.ok ? 'College matched in OCR text; OCR line could not be isolated' : 'No college line confidently identified in OCR output'), status: degreeCollege ? (checks.college.status || (checks.college.ok ? 'MATCHED' : 'MISMATCH')) : (checks.college.ok ? 'MATCHED — REVIEW EXTRACTION' : (checks.college.status || 'NOT_FOUND')) }
    ],
    ocr: {
      id_method: null,
      degree_method: null,
      id_text_detected: Boolean(String(idText || '').trim()),
      degree_text_detected: Boolean(String(degreeText || '').trim()),
      id_relevant_lines: [idEnglishEvidence, idEnglishLabel, idHindi].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4),
      degree_relevant_lines: [degreeNameEvidence, degreeCollegeEvidence, degreeNameLabel, degreeCollegeLabel].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 6)
    }
  };
}

/** "al _ Sunil Rajendra Yadav" -> "Sunil Rajendra Yadav": drop OCR noise around the registered name when it is there in full. */
export function trimToName(value, registered) {
  const words = String(registered || '').trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!value || !words.length) return value;
  const hit = String(value).match(new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[\\s.]+')}(?![\\p{L}\\p{N}])`, 'iu'));
  return hit ? hit[0] : value;
}

/** Clean JSON of what the AI read from the two documents (the shape other systems receive). */
export function buildExtractedData(extracted, idText, degreeText, idLlm, degreeLlm, checks = {}, registeredName = '') {
  const real = (rows, ...fields) => {
    for (const field of fields) {
      const v = String((rows || []).find((x) => x.field === field)?.value || '').trim();
      if (v && !/^(no name|no college|name matched in ocr|college matched in ocr)/i.test(v)) return stripLabel(v) || v;
    }
    return '';
  };
  const fromLlm = (llm, key) => { const f = llm?.fields?.[key]; return f && f.value && Number(f.confidence) >= 0.5 ? f.value : ''; };
  const id_document = {
    name: trimToName(real(extracted.id, 'Name (English)', 'Name'), registeredName) || null,
    date_of_birth: fromLlm(idLlm, 'date_of_birth') || extractDateOfBirth(idText) || checks.date_of_birth?.value || null
  };
  const degree_certificate = {
    name: trimToName(real(extracted.certificate, 'Name'), registeredName) || null,
    college_name: real(extracted.certificate, 'College Name') || extractCollegeName(degreeText) || null,
    domain: branchOnly(fromLlm(degreeLlm, 'domain')) || extractDomain(degreeText) || (checks.domain?.status === 'MATCHED' ? checks.domain.value : null),
    cgpa: fromLlm(degreeLlm, 'cgpa') || extractCgpa(degreeText) || null,
    dgpa: fromLlm(degreeLlm, 'dgpa') || extractDgpa(degreeText) || null,
    division: extractDivision(degreeText) || null,
    academic_year: fromLlm(degreeLlm, 'academic_year') || extractAcademicYear(degreeText) || null
  };
  return { id_document, degree_certificate };
}

export function fakeDocument(idMarks = [], degreeMarks = []) {
  const documents = [['id_document', 'ID document', idMarks], ['degree_certificate', 'Degree certificate', degreeMarks]]
    .map(([d, l, marks]) => [d, l, (marks || []).filter((m) => !m.startsWith('?'))])
    .filter(([, , marks]) => marks.length)
    .map(([document, label, marks]) => ({ document, label, marks }));
  const reason = documents.map((d) => `DOCUMENT FLAGGED: ${d.label} is marked "${d.marks.join('", "')}".`).join(' ');
  return { detected: documents.length > 0, documents, reason };
}

// Volatile review cache only: never written to MySQL, project folders, or application logs.
// Entries expire automatically and are cleared whenever the Node process restarts.
export const volatileReviews = new Map();
const REVIEW_TTL_MS = 20 * 60 * 1000;
const MAX_REVIEWS = 40;
function discardReview(id) {
  const item = volatileReviews.get(id);
  if (item) { item.idFile?.fill(0); item.degreeFile?.fill(0); volatileReviews.delete(id); }
}
export function pruneReviews() {
  const now = Date.now();
  for (const [id, item] of volatileReviews) if (now - item.createdAt > REVIEW_TTL_MS) discardReview(id);
  while (volatileReviews.size > MAX_REVIEWS) discardReview(volatileReviews.keys().next().value);
}
export function findReviewByJobId(jobId) {
  pruneReviews();
  return [...volatileReviews.values()].find((x) => x.job_id === jobId) || null;
}
const cleanupTimer = setInterval(pruneReviews, 60_000);
cleanupTimer.unref();

export async function processSubmission(body, files = {}) {
  const jobId = String(body?.job_id ?? '').trim();
  if (!JOB_ID_PATTERN.test(jobId)) throw new ApiError(400, 'job_id is missing or invalid');
  const reg = parseRegistration(body.registration ?? body.registration_details ?? body.details);
  const idFile = validateUploadedFile(files.id_document, 'id_document');
  const degFile = validateUploadedFile(files.degree_certificate, 'degree_certificate');

  return withLock(jobId, async () => {
    const [idOcr, degOcr] = await Promise.all([
      readDocument(idFile.buf, idFile.ext), readDocument(degFile.buf, degFile.ext)
    ]);
    // Sequential model calls keep peak memory low on RAM-limited machines.
    const idLlm = await extractWithLlm({ documentType: 'identity document', ocrText: idOcr.text });
    const degreeLlm = dropImplausible(await extractWithLlm({ documentType: 'degree certificate', ocrText: degOcr.text }), reg.college_name);
    const verdict = evaluate(reg, idOcr.text, degOcr.text, { id: idLlm.fields, degree: degreeLlm.fields });
    // a document stamped SAMPLE / NOT VALID / FAKE is rejected even when every detail matches
    const fake = fakeDocument(idOcr.marks, degOcr.marks);
    const unsure = [...(idOcr.marks || []), ...(degOcr.marks || [])].some((m) => m.startsWith('?'));
    const recommendation = fake.detected ? 'INVALID' : unsure && verdict.recommendation === 'VALID' ? 'MANUAL_REVIEW' : verdict.recommendation;
    const detailReason = verdict.recommendation === 'VALID'
      ? 'VALID: name and date of birth matched on the ID; name, college and domain matched on the degree certificate.'
      : verdict.failed.map((k) => `${k}: ${verdict.checks[k].reason || 'Evidence requires review'}`).join('; ').slice(0, 1000);
    const readFrom = fake.detected ? [[fake.documents.some((d) => d.document === 'id_document'), idOcr], [fake.documents.some((d) => d.document !== 'id_document'), degOcr]]
      .filter(([hit]) => hit).map(([, o]) => (o.where?.length ? `Read from text: "${o.where.join('" | "')}".` : 'Read by the picture stamp scan.')).join(' ') : '';
    if (readFrom) fake.reason = `${fake.reason} ${readFrom}`;
    const reasonText = [unsure && !fake.detected ? 'Possible fake/sample mark read only once: please check the documents.' : '', fake.reason, fake.detected && verdict.recommendation === 'VALID' ? '' : detailReason].filter(Boolean).join(' ').slice(0, 1000);
    const extracted = buildExtractedReport(reg, idOcr.text, degOcr.text, verdict.checks);
    const llmValueOf = (v, key) => v?.fields?.[key]?.value || '';
    if (llmValueOf(idLlm, 'participant_name') && !extracted.id.some(x => x.field === 'Name (English)')) {
      extracted.id.unshift({ field: 'Name (English)', value: llmValueOf(idLlm, 'participant_name'), status: verdict.checks.name_on_id.status });
    }
    if (llmValueOf(degreeLlm, 'participant_name')) extracted.certificate[0] = {
      field: 'Name', value: llmValueOf(degreeLlm, 'participant_name'), status: verdict.checks.name_on_degree.status
    };
    if (llmValueOf(degreeLlm, 'college_name')) extracted.certificate[1] = {
      field: 'College Name', value: llmValueOf(degreeLlm, 'college_name'), status: verdict.checks.college.status
    };
    const extracted_data = buildExtractedData(extracted, idOcr.text, degOcr.text, idLlm, degreeLlm, verdict.checks, reg.name);
    extracted.ocr.id_method = idOcr.method;
    extracted.ocr.degree_method = degOcr.method;
    extracted.ocr.llm_model = idLlm.model || degreeLlm.model || null;
    extracted.ocr.llm_available = Boolean(idLlm.available || degreeLlm.available);
    const reviewId = crypto.randomUUID();
    const checks = {
      name_on_id: verdict.checks.name_on_id,
      name_on_degree: verdict.checks.name_on_degree,
      college: verdict.checks.college,
      date_of_birth: verdict.checks.date_of_birth,
      domain: verdict.checks.domain,
      university: verdict.checks.university,
      ocr: { id: idOcr.method, degree: degOcr.method, id_error: idOcr.error, degree_error: degOcr.error },
      llm: { model: idLlm.model || degreeLlm.model || null, id_error: idLlm.error, degree_error: degreeLlm.error }
    };
    // a retry with the same job_id replaces the earlier review instead of adding a stale duplicate
    for (const [id, item] of volatileReviews) if (item.job_id === jobId) discardReview(id);
    volatileReviews.set(reviewId, {
      id: reviewId, job_id: jobId, user_id: jobId, registration: reg, recommendation, status: 'REVIEW',
      reason: reasonText, failed: verdict.failed, checks, extracted, extracted_data, fake_document: fake,
      idFile: idFile.buf, idExt: idFile.ext, degreeFile: degFile.buf, degreeExt: degFile.ext,
      createdAt: Date.now()
    });
    const response = {
      success: true, job_id: jobId, review_id: reviewId, status: 'COMPLETED', recommendation,
      message_en: 'Document review completed. Participant files are held temporarily for review only.',
      reason: reasonText, failed: verdict.failed, fake_document: fake,
      report: {
        extracted_fields: extracted,
        extracted_data,
        checks: {
          name_on_id: verdict.checks.name_on_id,
          name_on_degree: verdict.checks.name_on_degree,
          college: verdict.checks.college,
          date_of_birth: verdict.checks.date_of_birth,
          domain: verdict.checks.domain
        }
      },
      validation_summary: [
        ...fake.documents.map((d) => ({ field: `Document marker: ${d.label}`, status: 'INVALID', reason: `Marked ${d.marks.join(', ')}` })),
        { field: 'Name on ID', status: verdict.checks.name_on_id.status, reason: verdict.checks.name_on_id.reason || 'Registered name found on ID document' },
        { field: 'Name on degree certificate', status: verdict.checks.name_on_degree.status, reason: verdict.checks.name_on_degree.reason || 'Registered name found on degree certificate' },
        { field: 'College name on degree certificate', status: verdict.checks.college.status, reason: verdict.checks.college.reason || 'Registered college name found on degree certificate' },
        { field: 'Date of birth on ID', status: verdict.checks.date_of_birth.status, reason: verdict.checks.date_of_birth.reason || 'Registered date of birth found on ID document' },
        { field: 'Domain on degree certificate', status: verdict.checks.domain.status, reason: verdict.checks.domain.reason || 'Registered domain found on degree certificate' }
      ],
      checks: {
        name_on_id: verdict.checks.name_on_id.ok,
        name_on_degree: verdict.checks.name_on_degree.ok,
        college: verdict.checks.college.ok,
        name_on_id_status: verdict.checks.name_on_id.status,
        name_on_degree_status: verdict.checks.name_on_degree.status,
        college_status: verdict.checks.college.status,
        date_of_birth: verdict.checks.date_of_birth.ok,
        domain: verdict.checks.domain.ok,
        date_of_birth_status: verdict.checks.date_of_birth.status,
        domain_status: verdict.checks.domain.status
      },
      extracted,
      extracted_data,
      llm: { enabled: config.ollamaEnabled, available: idLlm.available || degreeLlm.available, model: idLlm.model || degreeLlm.model || null }
    };
    volatileReviews.get(reviewId).response = response;
    pruneReviews();
    return response;
  });
}
