const $ = (s, r = document) => r.querySelector(s);
const form = $('#registrationForm');
const formView = $('#formView');
const resultView = $('#resultView');
const errorBox = $('#formError');
const submitBtn = $('#submitBtn');
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
$('#year').textContent = new Date().getFullYear();

const esc = (v = '') => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const size = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/* ---------- uploads ---------- */
function setFile(box, file) {
  const input = $('input[type=file]', box);
  if (file) {
    const t = new DataTransfer(); t.items.add(file); input.files = t.files;
  } else input.value = '';
  const f = input.files[0];
  $('.upload-empty', box).hidden = !!f;
  $('.upload-done', box).hidden = !f;
  if (f) { $('.file-name', box).textContent = f.name; $('.file-name', box).title = f.name; $('.file-size', box).textContent = size(f.size); box.classList.remove('invalid'); }
  syncSteps();
}
document.querySelectorAll('.upload').forEach(box => {
  const input = $('input[type=file]', box);
  input.addEventListener('change', () => setFile(box, input.files[0]));
  $('[data-remove]', box).addEventListener('click', () => setFile(box, null));
  for (const ev of ['dragenter', 'dragover']) box.addEventListener(ev, e => { e.preventDefault(); box.classList.add('dragover'); });
  for (const ev of ['dragleave', 'drop']) box.addEventListener(ev, e => { e.preventDefault(); box.classList.remove('dragover'); });
  box.addEventListener('drop', e => { const f = e.dataTransfer.files?.[0]; if (f) setFile(box, f); });
});

/* ---------- stepper follows the form ---------- */
function syncSteps() {
  const e = form.elements;
  const filled = names => names.every(n => e[n].value.trim());
  const personal = filled(['full_name', 'date_of_birth', 'email', 'mobile']);
  const academic = filled(['college_name', 'domain']);
  const docs = e.identity_document.files.length && e.degree_certificate.files.length;
  const state = [personal, academic, !!docs, e.consent.checked];
  document.querySelectorAll('.stepper li').forEach((li, i) => {
    const done = state[i];
    const firstOpen = state.findIndex(s => !s);
    li.classList.toggle('done', done);
    li.classList.toggle('active', !done && (firstOpen === i || firstOpen === -1 && i === 3));
  });
}
form.addEventListener('input', syncSteps);
form.addEventListener('change', syncSteps);
syncSteps();

/* ---------- validation ---------- */
function showError(msg, el) {
  errorBox.textContent = msg; errorBox.hidden = false;
  (el || errorBox).scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el?.focus) el.focus({ preventScroll: true });
}
function fieldError(el, msg) {
  const holder = el.closest('.field') || el.closest('.upload') || el.closest('.consent');
  holder.classList.add('invalid');
  // inside a form field (so the grid does not shift), after the upload box / declaration otherwise
  const inside = holder.classList.contains('field');
  let m = inside ? holder.querySelector('.field-msg') : holder.nextElementSibling?.classList.contains('field-msg') ? holder.nextElementSibling : null;
  if (!m) { m = document.createElement('div'); m.className = 'field-msg'; m.setAttribute('role', 'alert'); holder.insertAdjacentElement(inside ? 'beforeend' : 'afterend', m); }
  m.textContent = msg;
  holder.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el.type !== 'file') el.focus({ preventScroll: true });
}
function clearError() {
  document.querySelectorAll('.field-msg').forEach(x => x.remove());
  errorBox.hidden = true; errorBox.textContent = '';
  form.querySelectorAll('.invalid').forEach(x => x.classList.remove('invalid'));
}
function validate() {
  const e = form.elements;
  const bad = (el, msg) => { if (el.type !== 'file') el.classList.add('invalid'); fieldError(el, msg); return false; };
  for (const [name, label] of [['full_name', 'full name'], ['date_of_birth', 'date of birth'], ['mobile', 'mobile number'], ['email', 'email address'], ['college_name', 'college / institute name'], ['domain', 'domain / branch']])
    if (!e[name].value.trim()) return bad(e[name], `Please enter your ${label}.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email.value.trim())) return bad(e.email, 'Please enter a valid email address.');
  const born = new Date(e.date_of_birth.value), age = new Date().getFullYear() - born.getFullYear();
  if (!(age >= 10 && age <= 100)) return bad(e.date_of_birth, 'Please enter a valid date of birth.');
  const mobile = e.mobile.value.trim();
  if (!/^[+()\-.\s0-9]{8,20}$/.test(mobile) || mobile.replace(/\D/g, '').length < 8) return bad(e.mobile, 'Please enter a valid mobile number.');
  for (const [name, label] of [['identity_document', 'identity document'], ['degree_certificate', 'degree certificate']]) {
    const f = e[name].files[0];
    if (!f) return bad(e[name], `Please upload your ${label}.`);
    if (f.size > MAX_BYTES) return bad(e[name], `${f.name} is larger than 10 MB.`);
    if (f.type && !ALLOWED.includes(f.type)) return bad(e[name], `${f.name}: only PDF, PNG, JPG or WEBP files are accepted.`);
  }
  if (!e.consent.checked) return bad(e.consent, 'Please confirm the declaration before submitting.');
  return true;
}

/* ---------- result ---------- */
const ICON = {
  ok: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 8v5M12 16.5v.01"/><path d="M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/></svg>',
  bad: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
};
const OUTCOME = {
  VALID: { cls: 'valid', icon: ICON.ok, title: 'Documents verified', text: 'Your name, date of birth, college and domain match the documents you uploaded. Your registration is complete.' },
  MANUAL_REVIEW: { cls: 'manual', icon: ICON.warn, title: 'Registration received — manual review needed', text: 'Your registration is saved. A review administrator will review your documents.' },
  INVALID: { cls: 'invalid', icon: ICON.bad, title: 'Verification unsuccessful', text: 'Some details did not match your documents. Your registration is saved; please contact the review administrator.' },
  PENDING: { cls: 'pending', icon: ICON.clock, title: 'Registration saved — verification pending', text: 'The verification service could not be reached. Your registration and documents are saved; verification will be completed later.' }
};
function chip(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'MATCHED') return '<span class="chip ok">Matched</span>';
  if (s === 'INVALID' || s === 'MISMATCH') return '<span class="chip bad">Not matched</span>';
  return '<span class="chip warn">Needs review</span>';
}
const prettyJson = data => JSON.stringify({ job_id: data.job_id, recommendation: data.recommendation, fake_document: data.fake_document, extracted_data: data.extracted_data, validation_summary: data.validation_summary }, null, 2);
function dataCard(title, sub, rows) {
  return `<section class="card panel data-card"><div class="panel-head"><h3>${esc(title)}</h3><p>${esc(sub)}</p></div><dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v ? esc(v) : '<span class="nf">Not found</span>'}</dd></div>`).join('')}</dl></section>`;
}
function copyButton(value) { return `<button type="button" class="copy-btn" data-copy="${esc(value)}">Copy</button>`; }

function showSubmitted(data) {
  resultView.innerHTML = `
    <div class="banner pending"><span class="b-icon">${ICON.clock}</span><div>
      <h2>Registration submitted successfully</h2>
      <p>Your registration and documents have been received. You do not need to keep this page waiting; AI verification is running in the background and the result will appear here automatically.</p>
      <p class="b-reason" id="verificationProgress" role="status" aria-live="polite">Verification in progress…</p>
    </div></div>
    <div class="ref-grid">
      <div class="card ref"><small>Participant reference</small><div class="ref-row"><code>${esc(data.participant_id || '—')}</code>${data.participant_id ? copyButton(data.participant_id) : ''}</div></div>
      <div class="card ref"><small>Verification job ID</small><div class="ref-row"><code>${esc(data.job_id || '—')}</code>${data.job_id ? copyButton(data.job_id) : ''}</div></div>
    </div>
    <div class="actions"><button type="button" class="btn" id="backToRegistration">Back to registration</button></div>`;
  formView.hidden = true; resultView.hidden = false;
  resultView.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  }));
  $('#backToRegistration').addEventListener('click', () => {
    resultView.hidden = true; resultView.innerHTML = ''; formView.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  pollVerification(data.job_id, data.participant_id);
}

async function pollVerification(jobId, participantId) {
  const progress = $('#verificationProgress');
  const started = Date.now();
  const maxWaitMs = 10 * 60 * 1000;
  while (Date.now() - started < maxWaitMs) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    try {
      const response = await fetch(`/api/verification/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not retrieve verification status.');
      const status = String(data.recommendation || data.status || data.verification_status || '').toUpperCase();
      if (['VALID', 'INVALID', 'MANUAL_REVIEW'].includes(status)) {
        showResult({ ...data, participant_id: data.participant_id || participantId, job_id: data.job_id || jobId, recommendation: status });
        return;
      }
      if (status === 'VERIFICATION_PENDING') {
        showResult({ participant_id: participantId, job_id: jobId, recommendation: 'PENDING', reason: data.reason || 'Registration is saved, but the verification service did not complete the request.' });
        return;
      }
      if (progress) progress.textContent = status === 'PROCESSING' ? 'Registration submitted. AI is checking your documents…' : 'Registration submitted. Waiting for verification to start…';
    } catch (error) {
      if (progress) progress.textContent = `Registration is saved. Reconnecting to verification service…`;
    }
  }
  if (progress) progress.textContent = 'Registration is saved. Verification is taking longer than expected. You can check the result later from History.';
}

function showResult(data) {
  const rec = data.recommendation || 'PENDING';
  const fake = data.fake_document?.detected;
  const o = fake
    ? { cls: 'invalid', icon: ICON.bad, title: 'Document marker detected', text: 'An uploaded document contains a sample or invalid-document marker. Please upload your original document.' }
    : OUTCOME[rec] || OUTCOME.PENDING;
  const ed = data.extracted_data;
  const rows = (data.validation_summary || []).map(x => `<tr><td>${esc(x.field)}</td><td>${chip(x.status)}</td><td>${esc(x.reason || '')}</td></tr>`).join('');
  const reason = rec === 'VALID' || rec === 'PENDING' ? '' : (data.reason ? `<p class="b-reason">${esc(data.reason)}</p>` : '');
  resultView.innerHTML = `
    <div class="banner ${o.cls}"><span class="b-icon">${o.icon}</span><div><h2>${esc(o.title)}</h2><p>${esc(o.text)}</p>${reason}</div></div>
    <div class="ref-grid">
      <div class="card ref"><small>Participant reference</small><div class="ref-row"><code>${esc(data.participant_id || '—')}</code>${data.participant_id ? copyButton(data.participant_id) : ''}</div></div>
      <div class="card ref"><small>Verification job ID</small><div class="ref-row"><code>${esc(data.job_id || '—')}</code>${data.job_id ? copyButton(data.job_id) : ''}</div></div>
    </div>
    ${rows ? `<section class="card panel"><div class="panel-head"><h3>Verification checks</h3><p>Your registered details compared with the uploaded documents.</p></div><table class="checks"><tbody>${rows}</tbody></table></section>` : ''}
    ${ed ? `<div class="data-grid">
      ${dataCard('AI extracted from ID', 'Name and date of birth', [['Name', ed.id_document?.name], ['Date of birth', ed.id_document?.date_of_birth]])}
      ${dataCard('AI extracted from certificate', 'Name, college, domain, grades and year', [['Name', ed.degree_certificate?.name], ['College name', ed.degree_certificate?.college_name], ['Domain', ed.degree_certificate?.domain], ...(ed.degree_certificate?.cgpa || !ed.degree_certificate?.division ? [['CGPA', ed.degree_certificate?.cgpa]] : []), ...(ed.degree_certificate?.division ? [['Division / Class', ed.degree_certificate.division]] : []), ['DGPA', ed.degree_certificate?.dgpa], ['Academic year', ed.degree_certificate?.academic_year]])}
    </div>
    <details class="card json-box"><summary>JSON received from ProofLattice AI</summary><pre>${esc(prettyJson(data))}</pre></details>` : ''}
    <div class="actions"><button type="button" class="btn primary" id="newRegistration">New registration</button><button type="button" class="btn" id="printResult">Print acknowledgement</button></div>`;
  formView.hidden = true; resultView.hidden = false;
  resultView.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  }));
  $('#printResult').addEventListener('click', () => window.print());
  $('#newRegistration').addEventListener('click', () => {
    form.reset();
    document.querySelectorAll('.upload').forEach(b => setFile(b, null));
    clearError(); resultView.hidden = true; resultView.innerHTML = ''; formView.hidden = false;
    syncSteps(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- persistent registration history ---------- */
const historyView = $('#historyView');
$('#historyBtn').addEventListener('click', loadHistory);
async function loadHistory() {
  try {
    const r = await fetch('/api/history');
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'History could not be loaded.');
    const items = data.items || [];
    historyView.innerHTML = `<div class="history-head"><div><h2>Registration history</h2><p>All saved registration and AI verification results</p></div><div class="history-actions"><button class="btn btn-danger history-delete-all" type="button" id="deleteAllHistory" ${items.length ? '' : 'disabled'}>Delete all history</button><button class="btn" type="button" id="backToForm">Back to registration</button></div></div>${items.length ? `<div class="history-table-wrap"><table class="history-table"><thead><tr><th>Participant</th><th>Participant ID</th><th>College / University</th><th>AI result</th><th>Date</th><th>Action</th></tr></thead><tbody>${items.map((x,i)=>`<tr><td><strong>${esc(x.full_name)}</strong><small>${esc(x.email)}</small></td><td>${esc(x.participant_id)}</td><td>${esc(x.college_name || '—')}<small>${esc(x.university_name || '')}</small></td><td><span class="history-status ${String(x.recommendation||'PENDING').toLowerCase()}">${esc(x.recommendation||x.verification_status||'PENDING')}</span></td><td>${esc(new Date(x.created_at).toLocaleString())}</td><td><button class="btn history-view-btn" type="button" data-history="${i}">View result</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="history-empty">No registration results found yet.</div>'}`;
    historyView._items = items;
    formView.hidden = true; resultView.hidden = true; historyView.hidden = false;
    $('#backToForm').onclick = () => { historyView.hidden = true; formView.hidden = false; };
    $('#deleteAllHistory')?.addEventListener('click', deleteAllHistory);
    historyView.querySelectorAll('[data-history]').forEach(b => b.onclick = () => showHistoryResult(items[Number(b.dataset.history)]));
    window.scrollTo({top:0,behavior:'smooth'});
  } catch (e) {
    const message = e instanceof TypeError ? 'Unable to connect to the registration service. Please try again.' : (e.message || 'Unable to load registration history.');
    if (!historyView.hidden) {
      const existing = historyView.querySelector('.history-error');
      if (existing) existing.remove();
      const alert = document.createElement('div');
      alert.className = 'history-error';
      alert.setAttribute('role', 'alert');
      alert.textContent = message;
      historyView.prepend(alert);
    } else showError(message);
  }
}

async function deleteAllHistory() {
  const confirmed = window.confirm('PERMANENTLY DELETE ALL ProofLattice registration history and associated uploaded documents? This cannot be undone.');
  if (!confirmed) return;
  const typed = window.prompt('Type DELETE to permanently erase all history and stored documents.');
  if (typed !== 'DELETE') { window.alert('Deletion cancelled. Confirmation text did not match.'); return; }
  const button = $('#deleteAllHistory');
  if (button) { button.disabled = true; button.textContent = 'Deleting…'; }
  try {
    const response = await fetch('/api/history', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'DELETE_ALL_HISTORY' })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'History deletion failed.');
    window.alert(`${data.deleted_records} registration record(s) deleted. ${data.message}`);
    await loadHistory();
  } catch (error) {
    window.alert(error instanceof TypeError ? 'Unable to connect to the registration service. Please try again.' : (error.message || 'Unable to delete history.'));
    if (button) { button.disabled = false; button.textContent = 'Delete all history'; }
  }
}

function showHistoryResult(x) {
  const d = x.result || {};
  const extracted = d.extracted_data || {};
  const rows = Array.isArray(d.validation_summary) ? d.validation_summary : [];
  historyView.innerHTML = `<div class="history-head"><div><h2>${esc(x.full_name)} — Verification result</h2><p>${esc(x.participant_id)} · ${esc(x.job_id)}</p></div><button class="btn" type="button" id="backHistory">Back to history</button></div><div class="history-result-card"><h3>AI recommendation: <span class="history-status ${String(x.recommendation||'PENDING').toLowerCase()}">${esc(x.recommendation||x.verification_status||'PENDING')}</span></h3><p>${esc(x.reason || 'No additional reason recorded.')}</p><div class="history-details"><div><b>Registered college</b>${esc(x.college_name||'—')}</div><div><b>Registered university</b>${esc(x.university_name||'—')}</div><div><b>Registered domain</b>${esc(x.domain||'—')}</div><div><b>Extracted certificate college</b>${esc(extracted.degree_certificate?.college_name||'Not available')}</div></div>${rows.length?`<h3>Validation summary</h3><table class="history-table"><thead><tr><th>Field</th><th>Status</th><th>Reason</th></tr></thead><tbody>${rows.map(v=>`<tr><td>${esc(v.field)}</td><td>${esc(v.status)}</td><td>${esc(v.reason)}</td></tr>`).join('')}</tbody></table>`:''}</div>`;
  $('#backHistory').onclick = loadHistory;
}

/* ---------- submit ---------- */
form.addEventListener('submit', async e => {
  e.preventDefault();
  clearError();
  if (!validate()) return;
  submitBtn.disabled = true; $('.label', submitBtn).textContent = 'Submitting registration…';
  try {
    const response = await fetch('/api/register', { method: 'POST', body: new FormData(form) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Registration could not be submitted (HTTP ${response.status}).`);
    if (data.submitted && data.job_id) showSubmitted(data);
    else showResult(data);
  } catch (error) {
    showError(error instanceof TypeError ? 'Unable to connect to the registration service. Please try again.' : (error.message || 'Registration could not be submitted. Please try again.'));
  } finally {
    submitBtn.disabled = false; $('.label', submitBtn).textContent = 'Submit registration';
  }
});
