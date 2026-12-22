// Name / college matching on OCR text. Pure functions, no I/O (tested in tests/matcher.test.mjs).
//
// Design rules
//  * Everything is compared in a normalised form (lower case, punctuation removed, honorifics removed).
//  * The registered words must appear TOGETHER (inside a small window of the OCR text). This stops a name from being
//    "found" because its words are scattered over a whole certificate.
//  * Fuzzy spelling is allowed only for longer words (OCR noise / spelling variants). Short words must match exactly,
//    so "Sanam" and "Sonam" are different people.

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'shri', 'shree', 'sri', 'smt', 'sh', 'dr', 'prof', 'kumari']);
const STOP = new Set(['of', 'the', 'and', 'for', 'in', 'at', 'a', 'an']);
const ABBREV = {
  govt: 'government', gov: 'government', univ: 'university', inst: 'institute', coll: 'college',
  engg: 'engineering', sci: 'science', tech: 'technology', poly: 'polytechnic', dept: 'department',
};
// words that appear in thousands of institute names, so they do not identify one
const GENERIC = new Set([
  'college', 'institute', 'university', 'school', 'government', 'polytechnic', 'engineering', 'technology', 'science',
  'sciences', 'autonomous', 'aided', 'institution', 'higher', 'education', 'private', 'public', 'women', 'womens', 'mens',
  'it', 'iti', 'department',
]);

export function normalize(s = '') {
  return String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function tokens(s = '') {
  return normalize(s).split(' ').filter(Boolean);
}

export function levenshtein(a, b, max = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** How many spelling differences a word of this length may have. Short words must be exact. */
export function allowedDistance(len) {
  if (len <= 5) return 0;
  if (len <= 9) return 1;
  return 2;
}

function wordFound(word, candidates, { initials = false } = {}) {
  const allow = allowedDistance(word.length);
  for (const c of candidates) {
    if (c === word) return true;
    if (allow > 0 && Math.abs(c.length - word.length) <= allow && levenshtein(c, word, allow) <= allow) return true;
    if (initials) {
      // "K" on the document for "Kumar" in the form, or the other way round
      if (word.length === 1 && c.length >= 1 && c[0] === word) return true;
      if (c.length === 1 && word.length >= 1 && word[0] === c) return true;
    }
  }
  return false;
}

/** Slides a window over the OCR words and returns the window where most registered words are found. */
function bestWindow(regWords, ocrWords, extra, opts) {
  const n = regWords.length;
  const size = n + extra;
  let best = { matched: 0, hits: regWords.map(() => false), start: 0 };
  const last = Math.max(1, ocrWords.length - size + 1);
  for (let i = 0; i < last; i++) {
    const win = ocrWords.slice(i, i + size);
    // OCR sometimes splits one word in two ("Maju mder"), so also try neighbouring words glued together
    const cands = win.concat(win.slice(0, -1).map((w, k) => w + win[k + 1]));
    const hits = regWords.map((w) => wordFound(w, cands, opts));
    const m = hits.filter(Boolean).length;
    if (m > best.matched) best = { matched: m, hits, start: i };
    if (m === n) break;
  }
  return best;
}

export function nameMatch(registered, ocrText) {
  const reg = tokens(registered).filter((t) => !HONORIFICS.has(t));
  const ocr = tokens(ocrText);
  if (!reg.length) return { ok: false, score: 0, missing: [], reason: 'Registered name is empty' };

  // OCR frequently removes spaces between adjacent name parts (e.g. "Mahi Rusia" ->
  // "MAHIRUSIA"). Accept only an exact compact whole-name match, not a fuzzy
  // concatenation, so this does not weaken checks for genuinely different people.
  const compact = (value) => normalize(value).replace(/\s+/g, '');
  const registeredCompact = reg.join('');
  if (registeredCompact.length >= 5 && ocr.some((word) => compact(word) === registeredCompact)) {
    return { ok: true, score: 1, missing: [], reason: null, source: 'compact-name' };
  }
  if (ocr.length < 2) return { ok: false, score: 0, missing: reg, reason: 'Document text could not be read' };
  const best = bestWindow(reg, ocr, 3, { initials: true });
  const n = reg.length;
  const score = best.matched / n;
  const firstLastOk = n === 1 ? best.hits[0] : best.hits[0] && best.hits[n - 1];
  // initials alone (a stray "a" for "Amit") are not evidence: one full word must be present
  const words = ocr.concat(ocr.slice(0, -1).map((w, k) => w + ocr[k + 1]));
  const hasFullWord = reg.every((w) => w.length < 2) || reg.some((w) => w.length >= 2 && wordFound(w, words));
  const ok = hasFullWord && (n <= 2 ? best.matched === n : firstLastOk && score >= 0.66);
  return { ok, score: Number(score.toFixed(2)), missing: reg.filter((_, i) => !best.hits[i]), reason: ok ? null : 'Name on the document does not match the registered name' };
}

function expandCollege(s) {
  return tokens(s).map((t) => ABBREV[t] || t).filter((t) => !STOP.has(t));
}

/** Adds an acronym word (IIT, GLA, ...) next to the words it stands for, so "IIT Delhi" matches "Indian Institute of Technology Delhi". */
function injectAcronyms(ocrWords, acronyms) {
  if (!acronyms.length) return ocrWords;
  const out = [...ocrWords];
  for (const ac of acronyms) {
    const len = ac.length;
    for (let i = 0; i + len <= ocrWords.length; i++) {
      const initials = ocrWords.slice(i, i + len).map((w) => w[0]).join('');
      if (initials === ac) { out.push(ac); break; }
    }
  }
  return out;
}

export function collegeMatch(registered, ocrText) {
  const reg = expandCollege(registered);
  let ocr = expandCollege(ocrText);
  if (!reg.length) return { ok: false, score: 0, missing: [], reason: 'Registered institute name is empty' };
  if (ocr.length < 3) return { ok: false, score: 0, missing: reg, reason: 'Document text could not be read' };
  const acronyms = (String(registered).match(/\b[A-Z]{2,6}\b/g) || []).map((a) => a.toLowerCase());
  ocr = injectAcronyms(ocr, acronyms);

  const best = bestWindow(reg, ocr, 6, {});
  const distinctive = reg.map((w, i) => ({ w, hit: best.hits[i] })).filter((x) => !GENERIC.has(x.w) && x.w.length >= 2);
  let score = best.matched / reg.length;
  let ok;
  if (!distinctive.length) ok = score === 1;
  else {
    // single-letter initials ("B. P. Poddar") are easily misread by OCR: once the distinctive words
    // are present they must not sink the match, so the score counts words of 2+ letters only
    const core = reg.map((w, i) => ({ w, hit: best.hits[i] })).filter((x) => x.w.length >= 2);
    score = core.filter((x) => x.hit).length / core.length;
    const distHit = distinctive.filter((x) => x.hit).length;
    const distOk = distinctive.length <= 2 ? distHit === distinctive.length : distHit / distinctive.length >= 0.8;
    ok = distOk && score >= 0.7;
  }
  return { ok, score: Number(score.toFixed(2)), missing: reg.filter((_, i) => !best.hits[i]), reason: ok ? null : 'Institute name on the document does not match the registered name' };
}
