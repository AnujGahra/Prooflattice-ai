import test from 'node:test';
import assert from 'node:assert/strict';
process.env.INTERNAL_SERVICE_TOKEN = 'x'.repeat(30); process.env.JWT_SECRET = 'y'.repeat(30); process.env.ADMIN_PASSWORD = 'password123';
const { parseRegistration, validateUploadedFile, evaluate } = await import('../src/verify.js');

test('registration as JSON string with standard names', () => {
  const r = parseRegistration(JSON.stringify({ name: 'A B', email: 'a@b.in', college_name: 'X College', university_name: 'Y Univ', mobile: '9876543210' }));
  assert.equal(r.name, 'A B'); assert.equal(r.college_name, 'X College');
});
test('registration accepts other field names and an object', () => {
  const r = parseRegistration({ Full_Name: 'A B', Email_ID: 'a@b.in', College: 'X College', University: 'U', Mobile_No: '1', 'ID Type': 'PAN' });
  assert.equal(r.name, 'A B'); assert.equal(r.email, 'a@b.in'); assert.equal(r.college_name, 'X College'); assert.equal(r.id_type, 'PAN');
});
test('registration: double-encoded JSON string works', () => {
  const inner = JSON.stringify({ name: 'A B', email: 'a@b.in', college_name: 'C' });
  assert.equal(parseRegistration(JSON.stringify(inner)).name, 'A B');
});
test('registration: missing required fields are refused', () => {
  assert.throws(() => parseRegistration('{"name":"A"}'), /required/);
  assert.throws(() => parseRegistration('not json'), /JSON/);
  assert.throws(() => parseRegistration('{"name":"A","email":"bad","college_name":"C"}'), /email/);
});
test('raw uploaded file validation detects PDF signature and rejects invalid bytes', () => {
  assert.equal(validateUploadedFile({ buffer: Buffer.from('%PDF-1.4 test') }, 'f').ext, '.pdf');
  assert.throws(() => validateUploadedFile({ buffer: Buffer.from('hello world') }, 'f'), /PDF, PNG, JPEG or WEBP/);
  assert.throws(() => validateUploadedFile(null, 'f'), /missing/);
});
test('evaluate: valid, and each failure is named', () => {
  const reg = { name: 'Riven Singh Vora', college_name: 'Uttarakhand Government Polytechnic', university_name: '' };
  Object.assign(reg, { date_of_birth: '2001-05-12', domain: 'CSE' });
  const id = 'GOVERNMENT OF INDIA Name: Riven Singh Vora DOB 12/05/2001';
  const deg = 'certify that Riven Singh Vora completed Diploma in Computer Science and Engineering from Uttarakhand Government Polytechnic Dehradun';
  assert.equal(evaluate(reg, id, deg).ok, true);
  assert.deepEqual(evaluate(reg, 'Name: Kiran Dutta DOB 12/05/2001 and more', deg).failed, ['name_on_id']);
  assert.deepEqual(evaluate(reg, id, 'certify that Riven Singh Vora completed Diploma in Computer Science and Engineering from Sunrise Institute Pune').failed, ['college']);
  assert.equal(evaluate(reg, '', deg).ok, false);
  assert.deepEqual(evaluate({ ...reg, date_of_birth: '2001-05-13' }, id, deg).failed, ['date_of_birth']);
  assert.equal(evaluate({ ...reg, domain: 'Mechanical Engineering' }, id, deg).recommendation, 'INVALID');
});

test('extracted report shows OCR lines even when labels and values are split across lines', async () => {
  const { buildExtractedReport } = await import('../src/verify.js');
  const reg = { name: 'Riven Singh Vora', college_name: 'Uttarakhand Government Polytechnic' };
  const checks = {
    name_on_id: { ok: true },
    name_on_degree: { ok: true },
    college: { ok: true }
  };
  const report = buildExtractedReport(
    reg,
    'GOVERNMENT OF INDIA\nName\nRiven Singh Vora\nDOB 22/10/2000',
    'This is to certify that\nRiven Singh Vora\nUttarakhand Government Polytechnic\nDiploma awarded',
    checks
  );
  assert.match(report.id[0].value, /Riven Singh Vora/);
  assert.match(report.certificate[0].value, /Riven Singh Vora/);
  assert.match(report.certificate[1].value, /Uttarakhand Government Polytechnic/);
  assert.ok(report.ocr.id_relevant_lines.length > 0);
  assert.ok(report.ocr.degree_relevant_lines.length > 0);
});

test('evaluate: unreadable documents are sent to manual review, not invalid', () => {
  const reg = { name: 'Naren Dev Sinha', college_name: 'Jawaharlal Nehru Technological University Anantapur', university_name: '' };
  const result = evaluate(reg, '', '');
  assert.equal(result.recommendation, 'MANUAL_REVIEW');
  assert.equal(result.checks.name_on_id.status, 'MANUAL_REVIEW');
  assert.equal(result.checks.name_on_degree.status, 'MANUAL_REVIEW');
  assert.equal(result.checks.college.status, 'MANUAL_REVIEW');
});

test('evaluate: readable explicit wrong name is invalid', () => {
  const reg = { name: 'Naren Dev Sinha', college_name: 'Jawaharlal Nehru Technological University Anantapur', university_name: '' };
  const result = evaluate(reg, 'Name: Rajan Kumar Sinha', 'This certificate is for Naren Dev Sinha and Jawaharlal Nehru Technological University Anantapur');
  assert.equal(result.recommendation, 'INVALID');
});

test('raw upload validation accepts WEBP image signatures', () => {
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0,0,0,0]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);
  assert.equal(validateUploadedFile({ buffer: webp }, 'image').ext, '.webp');
});

test('evaluate: high-confidence vision extraction can support a match', () => {
  const reg = { name: 'Naren Dev Sinha', college_name: 'Jawaharlal Nehru Technological University Anantapur', university_name: '', date_of_birth: '2000-10-22', domain: 'Civil Engineering' };
  const result = evaluate(reg, '', '', {
    id: { participant_name: { value: 'Naren Dev Sinha', evidence: 'Name: Naren Dev Sinha', confidence: 0.96 }, date_of_birth: { value: '22/10/2000', evidence: 'DOB 22/10/2000', confidence: 0.9 } },
    degree: {
      participant_name: { value: 'Naren Dev Sinha', evidence: 'Naren Dev Sinha', confidence: 0.96 },
      domain: { value: 'Civil Engineering', evidence: 'Civil Engineering', confidence: 0.9 },
      college_name: { value: 'Jawaharlal Nehru Technological University Anantapur', evidence: 'JAWAHARLAL NEHRU TECHNOLOGICAL UNIVERSITY ANANTAPUR', confidence: 0.94 }
    }
  });
  assert.equal(result.recommendation, 'VALID');
});

test('evaluate: OCR and vision disagreement routes to manual review', () => {
  const reg = { name: 'Naren Dev Sinha', college_name: 'Jawaharlal Nehru Technological University Anantapur', university_name: '' };
  const result = evaluate(reg, 'Name: Naren Dev Sinha', '', {
    id: { participant_name: { value: 'Rohan Nayar', evidence: 'Name: Rohan Nayar', confidence: 0.92 } }
  });
  assert.equal(result.checks.name_on_id.status, 'MANUAL_REVIEW');
  assert.equal(result.recommendation, 'MANUAL_REVIEW');
});

test('father name line is not treated as the participant name', () => {
  const reg = { name: 'Riven Singh Vora', college_name: 'Uttarakhand Government Polytechnic' };
  const r = evaluate(reg, "Government of India\nFather's Name: Kunal Dutta\nDOB 12/05/2001", '');
  assert.equal(r.checks.name_on_id.status, 'MANUAL_REVIEW');
});

test('a stray letter is not enough to match a one-word name', async () => {
  const { nameMatch } = await import('../src/matcher.js');
  assert.equal(nameMatch('Amit', 'this is a certificate').ok, false);
});

test('API failures carry the caller job_id', async () => {
  const { failure } = await import('../src/response.js');
  const req = { body: { job_id: 'JOB-9' }, get: () => undefined };
  assert.equal(failure(req, 'x').job_id, 'JOB-9');
});

test('Base32 round-trips and rejects bad input', async () => {
  const { base32Encode, base32Decode } = await import('../src/base32.js');
  assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI======');
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 100, 1001]) {
    const b = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255));
    assert.deepEqual(base32Decode(base32Encode(b)), b);
  }
  assert.throws(() => base32Decode('MZXW6YT1'), /character/);
  assert.throws(() => base32Decode('MZX'), /length/);
});

test('extract: date of birth from common ID layouts', async () => {
  const { extractDateOfBirth } = await import('../src/extract.js');
  assert.equal(extractDateOfBirth('GOVERNMENT OF INDIA\nName: A\nDOB: 12/05/2001\nMale'), '12/05/2001');
  assert.equal(extractDateOfBirth('जन्म तिथि / DOB : 12 - 05 - 2001'), '12-05-2001');
  assert.equal(extractDateOfBirth('Date of Birth\n22 Oct 2000'), '22 Oct 2000');
  assert.equal(extractDateOfBirth('Issued on 01/01/2020'), '');
  assert.equal(extractDateOfBirth('Year of Birth: 2001'), '2001');
});

test('extract: CGPA, DGPA, academic year and domain from a certificate', async () => {
  const { extractCgpa, extractDgpa, extractAcademicYear, extractDomain } = await import('../src/extract.js');
  const cert = `B. P. PODDAR INSTITUTE OF MANAGEMENT & TECHNOLOGY
This is to certify that SAMAR NAYAN has successfully completed the degree of
Bachelor of Technology in Computer Science and Engineering from the institute
during the academic session 2019-23 with CGPA : 8.52 / 10`;
  assert.equal(extractCgpa(cert), '8.52/10');
  assert.equal(extractAcademicYear(cert), '2019-2023');
  assert.equal(extractDomain(cert), 'Computer Science and Engineering');
  assert.equal(extractDgpa('DGPA\n7.9'), '7.9');
  assert.equal(extractCgpa('Year 2023 result'), '');
  assert.equal(extractDomain('Branch: Mechanical Engineering'), 'Mechanical Engineering');
  assert.equal(extractDomain('Diploma in Electronics and Communication Engineering held in 2021'), 'Electronics and Communication Engineering');
  assert.equal(extractAcademicYear('Issued 12-05-2023'), '');
  assert.equal(extractAcademicYear('Year of Passing: 2022'), '2022');
});

test('extracted_data has exactly the requested fields, null when not found', async () => {
  const { buildExtractedData } = await import('../src/verify.js');
  const rows = { id: [{ field: 'Name (English)', value: 'Samar Nayan' }], certificate: [{ field: 'Name', value: 'SAMAR NAYAN' }, { field: 'College Name', value: 'No college line confidently identified in OCR output' }] };
  const d = buildExtractedData(rows, 'DOB: 12/05/2001', 'CGPA: 8.5', null, null);
  assert.deepEqual(Object.keys(d.id_document), ['name', 'date_of_birth']);
  assert.deepEqual(Object.keys(d.degree_certificate), ['name', 'college_name', 'domain', 'cgpa', 'dgpa', 'division', 'academic_year']);
  assert.equal(d.id_document.date_of_birth, '12/05/2001');
  assert.equal(d.degree_certificate.cgpa, '8.5');
  assert.equal(d.degree_certificate.college_name, null);
  assert.equal(d.not_found, undefined);
});

test('extract: label prefix removed, college read even without a match', async () => {
  const { stripLabel, extractCollegeName } = await import('../src/extract.js');
  assert.equal(stripLabel('Name: Samar Nayan'), 'Samar Nayan');
  assert.equal(stripLabel('Candidate Name - Riven Vora'), 'Riven Vora');
  assert.equal(stripLabel('SAMAR NAYAN'), 'SAMAR NAYAN');
  const cert = 'UTTARAKHAND TECHNICAL UNIVERSITY\nThis is to certify that Riven has passed from\nUttarakhand Government Polytechnic, Dehradun';
  assert.equal(extractCollegeName(cert), 'Uttarakhand Government Polytechnic, Dehradun');
  assert.equal(extractCollegeName('Sunrise Public Hospital\nNo institution here at all? xx'.slice(0, 20)), '');
});

test('evaluate: certificate showing only the registered affiliated university satisfies college validation', () => {
  const reg = {
    name: 'Aariv Veran',
    college_name: 'Rajkiya Engineering College, Azamgarh',
    university_name: 'Abdul Kalam Technical University, Uttar Pradesh',
    date_of_birth: '2002-01-01',
    domain: 'Information Technology'
  };
  const id = 'Name: AARIV VERAN Date of Birth: 01/01/2002';
  const degree = 'Abdul Kalam Technical University, Uttar Pradesh\nThis is to certify that AARIV VERAN has completed Information Technology';
  const result = evaluate(reg, id, degree);
  assert.equal(result.checks.college.status, 'MATCHED');
  assert.equal(result.checks.college.source, 'registered-university');
  assert.equal(result.recommendation, 'VALID');
});

test('evaluate: wrong college and wrong university remain invalid', () => {
  const reg = {
    name: 'Aariv Veran', college_name: 'Rajkiya Engineering College, Azamgarh',
    university_name: 'Abdul Kalam Technical University, Uttar Pradesh',
    date_of_birth: '2002-01-01', domain: 'Information Technology'
  };
  const result = evaluate(reg, 'Name: AARIV VERAN DOB 01/01/2002', 'Name: AARIV VERAN\nCollege Name: Sunrise Engineering College, Jaipur\nInformation Technology');
  assert.equal(result.checks.college.status, 'INVALID');
  assert.equal(result.recommendation, 'INVALID');
});


test('evaluate: joined OCR spelling of the same name matches on ID and degree', () => {
  const reg = { name: 'NILA VAREN', email: 'demo.person@example.com', college_name: 'RIVERDALE COLLEGE OF TECHNOLOGY', date_of_birth: '2004-09-02', domain: 'Computer Science and Engineering', university_name: '' };
  const result = evaluate(
    reg,
    'IDENTITY CARD\nNILAVAREN\nDOB: 02/09/2004\nGovernment of India',
    'This is to certify that NILAVAREN has completed Computer Science & Engineering at RIVERDALE COLLEGE OF TECHNOLOGY',
    {
      degree: { participant_name: { value: 'NILAVAREN', evidence: 'NILAVAREN', confidence: 0.9 } }
    }
  );
  assert.equal(result.checks.name_on_id.status, 'MATCHED');
  assert.equal(result.checks.name_on_degree.status, 'MATCHED');
});

test('Aadhaar OCR text with English name and DOB validates both fields', () => {
  const registration = { name: 'NILA VAREN', email: 'demo.person@example.com', college_name: 'RIVERDALE COLLEGE OF TECHNOLOGY', university_name: '', date_of_birth: '2004-09-02', domain: 'Computer Science and Engineering' };
  const id = 'नीला वारेन\nNILA VAREN\nDOB: 02/09/2004\nFEMALE';
  const degree = 'NILAVAREN\nRIVERDALE COLLEGE OF TECHNOLOGY Bhopal\nComputer Science & Engineering';
  const result = evaluate(registration, id, degree);
  assert.equal(result.checks.name_on_id.status, 'MATCHED');
  assert.equal(result.checks.date_of_birth.status, 'MATCHED');
});
