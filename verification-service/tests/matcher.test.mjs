import test from 'node:test';
import assert from 'node:assert/strict';
import { nameMatch, collegeMatch } from '../src/matcher.js';

const CERT = `
  UTTARAKHAND TECHNICAL UNIVERSITY
  This is to certify that Riven Singh Vora
  son of Shri Rajan Vora has successfully completed the Diploma in Computer Science
  from Uttarakhand Government Polytechnic, Dehradun
  Controller of Examinations
`;

test('name: exact, honorific, order and case do not matter', () => {
  assert.equal(nameMatch('Riven Singh Vora', CERT).ok, true);
  assert.equal(nameMatch('MR. RIVEN SINGH VORA', CERT).ok, true);
  assert.equal(nameMatch('Vora Riven Singh', CERT).ok, true);
});

test('name: middle name missing on the document is accepted', () => {
  assert.equal(nameMatch('Riven Vora', CERT).ok, true);
  assert.equal(nameMatch('Riven Kumar Vora', 'certify that Riven Vora passed').ok, true);
});

test('name: a different person is rejected', () => {
  assert.equal(nameMatch('Kiran Dutta', CERT).ok, false);
  assert.equal(nameMatch('Riven Singh Dutta', CERT).ok, false);
});

test('name: similar short names are different people', () => {
  assert.equal(nameMatch('Sanam Majumder', 'certify that Sonam Majumder has').ok, false);
});

test('name: small OCR / spelling slip on a long word is accepted', () => {
  assert.equal(nameMatch('Sanam Majumder', 'certify that Sanam Majumdar has').ok, true);
});

test('name: words scattered far apart are not a match', () => {
  const far = `Riven ${'lorem ipsum dolor sit amet '.repeat(20)} Vora`;
  assert.equal(nameMatch('Riven Vora', far).ok, false);
});

test('name: empty / unreadable text fails', () => {
  assert.equal(nameMatch('Riven Vora', '').ok, false);
  assert.equal(nameMatch('', CERT).ok, false);
});

test('name: initial on the document matches the full registered word', () => {
  assert.equal(nameMatch('Rajesh Kumar', 'Name: Rajesh K').ok, true);
});

test('college: same name, abbreviations and punctuation', () => {
  assert.equal(collegeMatch('Uttarakhand Government Polytechnic', CERT).ok, true);
  assert.equal(collegeMatch('Uttarakhand Govt. Polytechnic', CERT).ok, true);
  assert.equal(collegeMatch('uttarakhand government polytechnic dehradun', CERT).ok, true);
});

test('college: a different institute is rejected', () => {
  assert.equal(collegeMatch('Govt. Women IT Siliguri', CERT).ok, false);
  assert.equal(collegeMatch('Himalayan Government Polytechnic', CERT).ok, false);
});

test('college: acronym in the form matches the full name on the certificate', () => {
  const t = 'Indian Institute of Technology Delhi hereby confers the degree of Bachelor of Technology';
  assert.equal(collegeMatch('IIT Delhi', t).ok, true);
  assert.equal(collegeMatch('IIT Kanpur', t).ok, false);
});

test('college: generic words alone do not make a match', () => {
  assert.equal(collegeMatch('Government College', 'Sunrise Public School Dehradun').ok, false);
});

test('college: unreadable text fails', () => {
  assert.equal(collegeMatch('Uttarakhand Government Polytechnic', '  ').ok, false);
});

test('college: OCR-misread initials do not sink an otherwise exact match', () => {
  const t = '3. 2. PODDAR INSTITUTE OF MANAGEMENT & TECHNOLOGY\nThis is to certify that';
  assert.equal(collegeMatch('B P Poddar Institute of Management and Technology', t).ok, true);
  assert.equal(collegeMatch('R V College', 'B M College of Engineering and something else').ok, false);
  assert.equal(collegeMatch('B P Poddar Institute of Management and Technology', 'S K Sharma Institute of Management and Technology').ok, false);
});


test('name: OCR-joined name parts match the registered name exactly', () => {
  assert.equal(nameMatch('NILA VAREN', 'NILAVAREN').ok, true);
  assert.equal(nameMatch('NILA VAREN', 'Student: NILAVAREN passed').ok, true);
  assert.equal(nameMatch('NILA VAREN', 'NILA VAREN').ok, true);
  assert.equal(nameMatch('NILA VAREN', 'NILAVAREYA').ok, false);
});
