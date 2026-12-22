// Date of birth and domain/branch matching. Pure functions, no I/O (tested in tests/dob-domain.test.mjs).
import { extractDateOfBirth, extractDomain, branchOnly } from './extract.js';
import { levenshtein } from './matcher.js';

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const iso = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  const real = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  return real ? date.toISOString().slice(0, 10) : null;
};
// "01" -> 2001, "98" -> 1998: a birth year cannot be in the future
const century = (y) => (y.length === 4 ? Number(y) : 2000 + Number(y) > new Date().getFullYear() ? 1900 + Number(y) : 2000 + Number(y));
const monthNumber = (name) => MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** Any common printed date -> "YYYY-MM-DD", or null. Numeric dates are read as day/month/year (Indian documents). */
export function parseDate(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4}|\d{2})$/);
  if (m) return iso(century(m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4})$/i);
  if (m && monthNumber(m[2])) return iso(+m[3], monthNumber(m[2]), +m[1]);
  m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
  if (m && monthNumber(m[1])) return iso(+m[3], monthNumber(m[1]), +m[2]);
  return null;
}

/** Every date printed anywhere in the text, as ISO strings. */
function allDates(text) {
  const re = /(?<!\d)(\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{4}|\d{1,2}(?:st|nd|rd|th)?[ -][a-z]{3,9}\.?,?[ -]\d{4}|[a-z]{3,9}\.? \d{1,2},? \d{4})(?!\d)/gi;
  return [...String(text || '').matchAll(re)].map((m) => ({ raw: m[1], date: parseDate(m[1]) })).filter((x) => x.date);
}

const result = (status, reason, value = '', source = 'tesseract') => ({ ok: status === 'MATCHED', status, score: status === 'MATCHED' ? 1 : 0, reason, value, source });

export function matchDateOfBirth(registered, idText, llmValue = '') {
  const wanted = parseDate(registered);
  if (!wanted) return result('MANUAL_REVIEW', 'Date of birth was not provided in the registration', '', 'registration');
  const labelled = extractDateOfBirth(idText);
  const found = llmValue || labelled;
  if (llmValue && labelled && parseDate(llmValue) !== parseDate(labelled)) {
    return result('MANUAL_REVIEW', 'Date of birth: OCR and LLM extraction disagree', labelled, 'conflict');
  }
  if (found) {
    if (/^(19|20)\d{2}$/.test(found)) {
      return wanted.startsWith(found)
        ? result('MANUAL_REVIEW', 'Only the year of birth is printed on the ID; the year matches', found)
        : result('INVALID', 'Year of birth on the ID does not match the registered date of birth', found);
    }
    const date = parseDate(found);
    if (!date) return result('MANUAL_REVIEW', 'Date of birth on the ID could not be read clearly', found);
    return date === wanted
      ? result('MATCHED', null, found)
      : result('INVALID', 'Date of birth on the ID does not match the registered value', found);
  }
  // the label was lost by OCR, but the registered date is printed on the card
  const hit = allDates(idText).find((x) => x.date === wanted);
  if (hit) return result('MATCHED', null, hit.raw);
  return result('MANUAL_REVIEW', 'Date of birth could not be identified on the ID document', '', 'insufficient-evidence');
}

const ABBREVIATIONS = {
  cse: 'computer science', cs: 'computer science', it: 'information technology',
  ece: 'electronics communication', etc: 'electronics telecommunication', entc: 'electronics telecommunication',
  ee: 'electrical', eee: 'electrical electronics', me: 'mechanical', mech: 'mechanical', ce: 'civil',
  ai: 'artificial intelligence', ml: 'machine learning', aiml: 'artificial intelligence machine learning',
  ds: 'data science', comp: 'computer', sci: 'science', info: 'information', tech: 'technology', comm: 'communication',
};
const FILLER = new Set(['and', 'engineering', 'engg', 'eng', 'of', 'in', 'the', 'branch', 'department', 'dept']);

const domainWords = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim().split(/\s+/)
  .flatMap((w) => (ABBREVIATIONS[w] || w).split(' ')).filter((w) => w && !FILLER.has(w));

// one OCR slip is allowed in long words only
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 6 && levenshtein(a, b, 1) <= 1);

/** 'same' | 'partial' (one is a narrower form of the other) | 'different' */
export function compareDomain(a, b) {
  const x = domainWords(a), y = domainWords(b);
  if (!x.length || !y.length) return 'different';
  const xInY = x.every((w) => y.some((v) => sameWord(w, v)));
  const yInX = y.every((w) => x.some((v) => sameWord(w, v)));
  return xInY && yInX ? 'same' : xInY || yInX ? 'partial' : 'different';
}

export function matchDomain(registered, degreeText, llmRaw = '') {
  const llmValue = branchOnly(llmRaw); // the LLM sometimes returns the degree name instead of the branch
  if (!domainWords(registered).length) return result('MANUAL_REVIEW', 'Domain was not provided in the registration', '', 'registration');
  const labelled = extractDomain(degreeText);
  const llmComparison = llmValue ? compareDomain(registered, llmValue) : null;
  const ocrComparison = labelled ? compareDomain(registered, labelled) : null;

  // OCR and LLM can disagree because OCR may misread a line. If either independent
  // extraction exactly matches the registered branch, accept the domain match; do
  // not downgrade a positive match solely because the other extractor disagrees.
  if (llmComparison === 'same') return result('MATCHED', null, llmValue, 'llm');
  if (ocrComparison === 'same') return result('MATCHED', null, labelled, 'tesseract');

  // When neither source confirms the registered branch, a disagreement remains
  // ambiguous and should be reviewed instead of being called a definite mismatch.
  if (llmValue && labelled && llmComparison !== ocrComparison) {
    return result('MANUAL_REVIEW', 'Domain: OCR and LLM extraction disagree', labelled, 'conflict');
  }
  const found = llmValue || labelled;
  if (found) {
    const how = llmValue ? llmComparison : ocrComparison;
    if (how === 'partial') return result('MANUAL_REVIEW', 'Domain on the certificate only partly matches the registered value', found);
    return result('INVALID', 'Domain on the certificate does not match the registered value', found);
  }
  // no branch line found: look for the words together, but not inside an institution name
  const want = domainWords(registered);
  const lines = String(degreeText || '').split(/\r?\n/).filter((l) => !/college|institute|university|polytechnic|academy|school/i.test(l));
  const words = domainWords(lines.join(' '));
  const present = words.some((_, i) => want.every((w, k) => words[i + k] && sameWord(w, words[i + k])));
  if (present) return result('MATCHED', null, registered);
  return result('MANUAL_REVIEW', 'Domain could not be identified on the certificate', '', 'insufficient-evidence');
}
