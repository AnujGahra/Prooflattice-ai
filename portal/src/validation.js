export function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

export function validMobile(value) {
  const mobile = String(value || '').trim();
  return /^[+().\-\s0-9]{8,20}$/.test(mobile) && mobile.replace(/\D/g, '').length >= 8;
}

/** "YYYY-MM-DD" (what a date input sends), a real calendar date, age 10 to 100. */
export function validDateOfBirth(value, today = new Date()) {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== s) return false;
  const age = today.getUTCFullYear() - date.getUTCFullYear();
  return age >= 10 && age <= 100;
}

export function fileExtensionFromBuffer(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (b.subarray(0, 5).toString() === '%PDF-') return '.pdf';
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return '.jpg';
  if (b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}
