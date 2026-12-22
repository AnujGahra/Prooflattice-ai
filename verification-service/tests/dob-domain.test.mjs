import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, matchDateOfBirth, matchDomain, compareDomain } from '../src/dob-domain.js';
import { extractDomain } from '../src/extract.js';

test('dates in different printed formats are the same date', () => {
  for (const v of ['2001-05-12', '12/05/2001', '12-05-01', '12.05.2001', '12 May 2001', 'May 12, 2001', '12th May, 2001']) assert.equal(parseDate(v), '2001-05-12', v);
  assert.equal(parseDate('31/02/2001'), null);
});

test('date of birth: match, mismatch, year only, unreadable', () => {
  assert.equal(matchDateOfBirth('2001-05-12', 'DOB: 12/05/2001').status, 'MATCHED');
  assert.equal(matchDateOfBirth('2001-05-12', 'DOB: 13/05/2001').status, 'INVALID');
  assert.equal(matchDateOfBirth('2001-05-12', 'Year of Birth: 2001').status, 'MANUAL_REVIEW');
  assert.equal(matchDateOfBirth('2001-05-12', 'Year of Birth: 1999').status, 'INVALID');
  assert.equal(matchDateOfBirth('2001-05-12', 'PAN card 12/05/2001').status, 'MATCHED');
  assert.equal(matchDateOfBirth('2001-05-12', 'Issued 01/01/2020').status, 'MANUAL_REVIEW');
  assert.equal(matchDateOfBirth('', 'DOB: 12/05/2001').status, 'MANUAL_REVIEW');
});

test('domain: abbreviations and & are accepted, other branches are not', () => {
  assert.equal(compareDomain('CSE', 'Computer Science & Engineering'), 'same');
  assert.equal(compareDomain('Computer Science and Engineering', 'Computer Science'), 'same');
  assert.equal(compareDomain('Computer Science', 'Computer Science and Technology'), 'partial');
  assert.equal(compareDomain('Electrical Engineering', 'Electronics Engineering'), 'different');
  assert.equal(matchDomain('Information Technology', 'Branch: Mechanical Engineering').status, 'INVALID');
  assert.equal(matchDomain('Civil Engineering', 'Institute of Civil Engineering\nhas passed').status, 'MANUAL_REVIEW');
});

test('domain: accept an exact registered match from either OCR or LLM despite disagreement', () => {
  const registered = 'Information Technology';
  // OCR reads the wrong branch, but the LLM independently extracts the registered branch.
  assert.equal(matchDomain(registered, 'Branch: Mechanical Engineering', 'Information Technology').status, 'MATCHED');
  // Conversely, OCR can be correct even when the LLM extraction is wrong.
  assert.equal(matchDomain(registered, 'Branch: Information Technology', 'Mechanical Engineering').status, 'MATCHED');
  // If neither source matches and they disagree, retain manual review.
  assert.equal(matchDomain(registered, 'Branch: Mechanical Engineering', 'Information Technology and Management').status, 'MANUAL_REVIEW');
  // A consistent, definite mismatch remains invalid.
  assert.equal(matchDomain(registered, 'Branch: Mechanical Engineering', 'Mechanical Engineering').status, 'INVALID');
});

test('domain: a branch wrapped over two lines is read in full', () => {
  assert.equal(extractDomain('degree of Bachelor of Technology in Computer Science and\nEngineering from the institute'), 'Computer Science and Engineering');
});

test('degree name is not the domain; the branch below "in" is', () => {
  const cert = 'This is to certify that\nSAMAR NAYAN\nof\nB. P. PODDAR INSTITUTE OF MANAGEMENT & TECHNOLOGY\nwas awarded the degree\nof\nBACHELOR OF TECHNOLOGY\nin\nINFORMATION TECHNOLOGY';
  assert.equal(extractDomain(cert), 'INFORMATION TECHNOLOGY');
  assert.equal(extractDomain(cert.replace('\nin\n', '\n')), 'INFORMATION TECHNOLOGY');
  for (const llm of ['BACHELOR OF TECHNOLOGY', 'INFORMATION TECHNOLOGY', 'Bachelor of Technology in Information Technology', '']) {
    assert.equal(matchDomain('Information Technology', cert, llm).status, 'MATCHED', llm);
  }
  assert.equal(matchDomain('Civil Engineering', cert, 'BACHELOR OF TECHNOLOGY').status, 'INVALID');
  assert.equal(extractDomain('BACHELOR OF TECHNOLOGY'), '');
});

test('implausible model answers are dropped and name noise is trimmed', async () => {
  process.env.INTERNAL_SERVICE_TOKEN ||= 'x'.repeat(30); process.env.ADMIN_PASSWORD ||= 'password123';
  const { dropImplausible } = await import('../src/llm.js');
  const { trimToName } = await import('../src/verify.js');
  const f = (value) => ({ value, evidence: value, confidence: 0.9 });
  const out = dropImplausible({ fields: { college_name: f('Information Technology'), cgpa: f('First Class with Distinction'), dgpa: f('8.4/10') } }, 'Jawaharlal Nehru Technological University').fields;
  assert.deepEqual([out.college_name.value, out.cgpa.value, out.dgpa.value], ['', '', '8.4/10']);
  assert.equal(trimToName('al _ Naren Dev Sinha', 'Naren Dev Sinha'), 'Naren Dev Sinha');
  assert.equal(trimToName('Rohan Nayar', 'Naren Sinha'), 'Rohan Nayar');
});

test('year of the examination is read when no session is printed', async () => {
  const { extractAcademicYear } = await import('../src/extract.js');
  assert.equal(extractAcademicYear('passed the examination held\nduring May, 2021 in First Class'), '2021');
});

test('class / division is read as its own field, not as CGPA', async () => {
  const { extractDivision, extractCgpa } = await import('../src/extract.js');
  const cert = 'held during May, 2021 in First Class with Distinction';
  assert.equal(extractDivision(cert), 'First Class with Distinction');
  assert.equal(extractCgpa(cert), '');
  assert.equal(extractDivision('This is to certify that'), '');
});

test('a marked document is reported as fake', async () => {
  const { fakeDocument } = await import('../src/verify.js');
  assert.equal(fakeDocument([], []).detected, false);
  const fake = fakeDocument([], ['SAMPLE', 'NOT VALID']);
  assert.equal(fake.detected, true);
  assert.match(fake.reason, /Degree certificate is marked/);
});

test('domain validation uses the same LLM confidence threshold as the displayed extracted domain', async () => {
  const { evaluate } = await import('../src/verify.js');
  const reg = {
    name: 'Aariv Veran', email: 'demo.student@example.com', college_name: 'Rajkiya Engineering College, Azamgarh',
    university_name: 'Abdul Kalam Technical University, Uttar Pradesh',
    date_of_birth: '01/01/2002', domain: 'Information Technology'
  };
  const llm = {
    id: {
      participant_name: { value: 'AARIV VERAN', evidence: 'AARIV VERAN', confidence: 0.9 },
      date_of_birth: { value: '01/01/2002', evidence: 'DOB 01/01/2002', confidence: 0.9 }
    },
    degree: {
      participant_name: { value: 'AARIV VERAN', evidence: 'AARIV VERAN', confidence: 0.9 },
      college_name: { value: 'Abdul Kalam Technical University, Uttar Pradesh', evidence: 'Abdul Kalam Technical University', confidence: 0.9 },
      // This is displayed by buildExtractedData (>= 0.5), so it must also be
      // considered by the domain validator even though it is below 0.75.
      domain: { value: 'Information Technology', evidence: 'Information Technology', confidence: 0.6 }
    }
  };
  const verdict = evaluate(reg,
    'Name: AARIV VERAN\nDOB: 01/01/2002',
    'Name: AARIV VERAN\nUniversity: Abdul Kalam Technical University, Uttar Pradesh\nBranch: Mechanical Engineering',
    llm
  );
  assert.equal(verdict.checks.domain.status, 'MATCHED');
  assert.equal(verdict.checks.domain.value, 'Information Technology');
  assert.equal(verdict.recommendation, 'VALID');
});
