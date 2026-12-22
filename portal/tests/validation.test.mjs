import test from 'node:test';
import assert from 'node:assert/strict';
import { validEmail, validMobile, validDateOfBirth, fileExtensionFromBuffer } from '../src/validation.js';

test('email validation accepts standard addresses and rejects malformed input', () => {
  assert.equal(validEmail('person@example.org'), true);
  assert.equal(validEmail('first.last+tag@example.co.in'), true);
  assert.equal(validEmail('not-an-email'), false);
  assert.equal(validEmail('person@'), false);
});

test('mobile validation accepts international formatting but rejects invalid values', () => {
  assert.equal(validMobile('+91 98765 43210'), true);
  assert.equal(validMobile('9876543210'), true);
  assert.equal(validMobile('123'), false);
  assert.equal(validMobile('call-me-now'), false);
});

test('file signatures identify PDF, PNG, JPEG and WEBP', () => {
  assert.equal(fileExtensionFromBuffer(Buffer.from('%PDF-1.7 sample')), '.pdf');
  assert.equal(fileExtensionFromBuffer(Buffer.from([137,80,78,71,13,10,26,10])), '.png');
  assert.equal(fileExtensionFromBuffer(Buffer.from([255,216,255,224])), '.jpg');
  assert.equal(fileExtensionFromBuffer(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')])), '.webp');
  assert.equal(fileExtensionFromBuffer(Buffer.from('not a document')), null);
});

test('date of birth must be a real date with a plausible age', () => {
  assert.equal(validDateOfBirth('2001-05-12'), true);
  assert.equal(validDateOfBirth('2001-02-30'), false);
  assert.equal(validDateOfBirth('12/05/2001'), false);
  assert.equal(validDateOfBirth(`${new Date().getFullYear()}-01-01`), false);
});
