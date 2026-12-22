// RFC 4648 Base32 (alphabet A-Z and 2-7, "=" padding). No Base64 anywhere in this project.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const LOOKUP = new Map([...ALPHABET].map((c, i) => [c, i]));

export function base32Encode(buffer) {
  let bits = 0, value = 0, out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  while (out.length % 8) out += '=';
  return out;
}

/** Strict decoder: throws on any character outside the alphabet or on impossible lengths. */
export function base32Decode(text) {
  const s = String(text || '').replace(/\s+/g, '').toUpperCase().replace(/=+$/, '');
  if (!s || ![0, 2, 4, 5, 7].includes(s.length % 8)) throw new Error('invalid Base32 length');
  const out = Buffer.alloc(Math.floor((s.length * 5) / 8));
  let bits = 0, value = 0, n = 0;
  for (const ch of s) {
    const v = LOOKUP.get(ch);
    if (v === undefined) throw new Error('invalid Base32 character');
    value = (value << 5) | v; bits += 5;
    if (bits >= 8) { out[n++] = (value >>> (bits - 8)) & 255; bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return out;
}
