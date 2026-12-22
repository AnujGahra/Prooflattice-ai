// Rule-based extraction of the extra fields from OCR text (used when the local LLM is off or finds nothing).
// Pure functions, no I/O. Values are returned as printed on the document; null/'' when not found.

const clean = (s) => String(s || '').replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim();
const toLines = (text) => String(text || '').split(/\r?\n/).map(clean).filter(Boolean);
/** Each line, plus each line joined with the next one, so "label / value on the next line" layouts work. */
const windows = (text) => {
  const lines = toLines(text);
  return lines.flatMap((l, i) => (i + 1 < lines.length ? [l, `${l} ${lines[i + 1]}`] : [l]));
};

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE = `(\\d{1,2}\\s*[/\\-.]\\s*\\d{1,2}\\s*[/\\-.]\\s*\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}|(?:${MONTHS})\\.?\\s+\\d{1,2},?\\s+\\d{4})`;
const DOB_LABEL = '(?:date\\s*of\\s*birth|(?<![a-z])d\\.?\\s?o\\.?\\s?b\\.?(?![a-z])|birth\\s*date|जन्म\\s*(?:तिथि|तारीख)|जन्मतिथि)';

export function extractDateOfBirth(text) {
  const re = new RegExp(`${DOB_LABEL}[^\\d\\n]{0,25}${DATE}`, 'iu');
  for (const w of windows(text)) {
    const m = w.match(re);
    if (m) return m[1].replace(/\s*([/\-.])\s*/g, '$1');
  }
  // Aadhaar-style cards sometimes print only the year
  const y = String(text || '').match(/year\s*of\s*birth\s*[:：-]?\s*((?:19|20)\d{2})(?!\d)/i);
  return y ? y[1] : '';
}

const gpa = (labelPattern) => {
  const re = new RegExp(`(?<![a-z])${labelPattern}(?![a-z])[^\\d\\n]{0,30}(\\d{1,2}(?:\\.\\d{1,3})?)(?!\\d)(?:\\s*(?:/|out\\s+of)\\s*(\\d{1,2}(?:\\.\\d+)?))?`, 'i');
  return (text) => {
    for (const w of windows(text)) {
      const m = w.match(re);
      if (m && Number(m[1]) <= 10) return m[2] ? `${m[1]}/${m[2]}` : m[1];
    }
    return '';
  };
};
export const extractCgpa = gpa('(?:c\\.?\\s?g\\.?\\s?p\\.?\\s?a\\.?|cumulative\\s+(?:grade\\s+point\\s+average|gpa))');
export const extractDgpa = gpa('(?:d\\.?\\s?g\\.?\\s?p\\.?\\s?a\\.?)');

/** The class/division awarded when the certificate states one, e.g. "First Class with Distinction". */
export function extractDivision(text) {
  const all = toLines(text).join(' ');
  const m = all.match(/(?<![a-z0-9])(?:first|second|third|pass|1st|2nd|3rd)\s+(?:class|division)(?:\s+with\s+(?:distinction|honou?rs))?(?![a-z])/i)
    || all.match(/(?<![a-z])with\s+(distinction|honou?rs)(?![a-z])/i);
  return m ? (m[1] || m[0]) : '';
}

const fullYear = (y, ref) => (y.length === 4 ? y : ref.slice(0, 2) + y);
export function extractAcademicYear(text) {
  const range = /(?<![\d/.\-])((?:19|20)\d{2})\s*(?:-|–|—|to|\/)\s*((?:19|20)?\d{2})(?!\d)/gi;
  const labelled = /(?:academic\s*year|session|batch|period|year\s*of\s*(?:passing|graduation)|passing\s*year)[^\d\n]{0,25}((?:19|20)\d{2})(?!\d)/i;
  for (const w of windows(text)) {
    for (const m of w.matchAll(range)) {
      const end = fullYear(m[2], m[1]);
      if (Number(end) > Number(m[1]) && Number(end) - Number(m[1]) <= 8) return `${m[1]}-${end}`;
    }
  }
  for (const w of windows(text)) { const m = w.match(labelled); if (m) return m[1]; }
  // "examination held during May, 2021": the year of the examination (never the date of issue)
  for (const w of windows(text)) { const m = w.match(new RegExp(`held\\s+(?:during|in)\\s+(?:(?:${MONTHS})\\.?,?\\s*)?((?:19|20)\\d{2})(?!\\d)`, 'i')); if (m) return m[1]; }
  return '';
}

const STOP = '(?:from|at|with|during|held|securing|having|under|affiliated|awarded|in\\s+the|and\\s+has|and\\s+is|passed|examination|of\\s+the|class|division|grade)';
const DEGREE_ONLY = /^(?:(?:bachelor|master|doctor)(?:['’]?s)?(?:\s+degree)?\s+of\s+(?:technology|engineering|science|arts|commerce|philosophy)|diploma|degree|b\.?\s?tech\.?|m\.?\s?tech\.?|b\.?\s?e\.?|m\.?\s?e\.?|b\.?\s?sc\.?|m\.?\s?sc\.?)(?:\s+degree)?$/i;
/** The branch only: "Bachelor of Technology in IT" -> "IT"; a bare degree name ("Bachelor of Technology") is not a branch -> ''. */
export function branchOnly(value) {
  const v = clean(value)
    .replace(/^.*?\b(?:bachelor|master|diploma|b\.?\s?tech|m\.?\s?tech)\b.*?(?:\s+in\s+|\s*\()/i, '')
    .replace(/[\s,.;:()\-]+$/g, '');
  return DEGREE_ONLY.test(v) ? '' : v;
}

/** Certificates often print the degree, "in" and the branch on separate centred lines. */
function branchBelowDegree(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (!/\b(?:bachelor|master)\s+of\s+(?:technology|engineering|science|arts|commerce)$|^(?:diploma|[bm]\.?\s?tech\.?)$/i.test(lines[i])) continue;
    let j = i + 1;
    const sawIn = /^in$/i.test(lines[j] || '');
    if (sawIn) j++;
    const next = lines[j] || '';
    // without the "in" line (OCR can miss such a short word) accept only a line that reads like a branch
    if (/^[A-Za-z][A-Za-z &,()\-]{2,80}$/.test(next) && (sawIn || /engineering|technology$|science|applications|electronics|electrical|mechanical|civil/i.test(next))) return next;
  }
  return '';
}

export function extractDomain(text) {
  const cleanDomain = (s) => clean(s).replace(/^[\s:\-–]+|[\s,.;:\-–]+$/g, '');
  for (const w of windows(text)) {
    const m = w.match(/(?:^|\/\s*)(?:branch|discipline|specialization|specialisation|stream|domain|major|programme|program)\s*[:：-]\s*(.{3,90})$/i);
    if (m) {
      const v = cleanDomain(m[1].split(new RegExp(`\\s+${STOP}\\b`, 'i'))[0]);
      if (v.length >= 3 && !/\d{4}/.test(v) && branchOnly(v)) return branchOnly(v);
    }
  }
  const degree = '(?:bachelor|master|diploma|b\\.?\\s?tech|m\\.?\\s?tech|b\\.?\\s?e\\.?|m\\.?\\s?e\\.?|b\\.?\\s?sc\\.?|m\\.?\\s?sc\\.?|b\\.?\\s?c\\.?\\s?a\\.?|m\\.?\\s?c\\.?\\s?a\\.?|mba|b\\.?\\s?com|m\\.?\\s?com|b\\.?\\s?pharm|b\\.?\\s?arch)';
  const re = new RegExp(`(?<![a-z])${degree}(?![a-z])[A-Za-z .&]{0,40}?\\s*(?:\\bin\\b|\\()\\s*([A-Za-z][A-Za-z &,\\-]{2,80}?)(?=\\s+${STOP}\\b|[.;()]|\\s+\\d|$)`, 'i');
  const lines = toLines(text);
  const below = branchOnly(branchBelowDegree(lines));
  if (below) return below;
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1] || '';
    // "Computer Science and / Engineering": read on when the branch wraps to the next line
    const wraps = /(?:\band|&|\bof)$/i.test(lines[i]) || /^(?:and\b|&|engineering\b)/i.test(next);
    const candidates = wraps ? [`${lines[i]} ${next}`, lines[i]] : [lines[i], `${lines[i]} ${next}`.trim()];
    for (const w of candidates) {
      const m = w.match(re);
      if (m) { const v = cleanDomain(m[1]); if (v.length >= 3 && branchOnly(v)) return branchOnly(v); }
    }
  }
  return '';
}

const INSTITUTION = /(college|institute|institution|polytechnic|academy|vidyalaya|school\s+of|university|vishwavidyalaya)/i;
const NOT_NAME = /(this\s+is\s+to\s+certify|hereby|has\s+(?:successfully|passed|completed)|awarded|conferred|affiliated|approved\s+by|recognized|recognised|controller|registrar|principal|certificate\s+no|given\s+under|seal\s+of)/i;
/** The institution printed near the top of a certificate. A college/institute line is preferred over a university line. */
export function extractCollegeName(text) {
  const lines = toLines(text).slice(0, 12).filter((l) => l.length >= 8 && l.length <= 140 && INSTITUTION.test(l) && !NOT_NAME.test(l));
  const strong = lines.find((l) => /(college|institute|institution|polytechnic|academy|vidyalaya|school\s+of)/i.test(l));
  return strong || lines[0] || '';
}

/** "Name: Sudhanshu Kumar" -> "Sudhanshu Kumar" */
export function stripLabel(value) {
  return clean(value).replace(/^(?:[\p{L} .'()/]{0,30}?(?:name|नाम)[\p{L} ()]{0,15})\s*[:：-]\s*/iu, '').trim();
}
