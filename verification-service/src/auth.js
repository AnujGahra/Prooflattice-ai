import crypto from 'node:crypto';
import { config } from './config.js';
import { failure } from './response.js';

const safeEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

export function requireServiceToken(req, res, next) {
  const key = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!safeEqual(key, config.serviceToken)) return res.status(401).json(failure(req, 'Invalid API key.'));
  next();
}

// Admin sessions are random tokens held in RAM; a restart signs everyone out.
const sessions = new Map();
const SESSION_MS = 8 * 60 * 60 * 1000;

export function adminLogin(email, password) {
  const okEmail = safeEqual(String(email || '').trim().toLowerCase(), config.adminEmail);
  const okPass = safeEqual(password || '', config.adminPassword);
  if (!(okEmail && okPass)) return null;
  for (const [t, expires] of sessions) if (expires < Date.now()) sessions.delete(t);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_MS);
  return token;
}

export function requireAdmin(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!(sessions.get(token) > Date.now())) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  next();
}

// small in-memory limiter for the login endpoint: 10 tries per 15 minutes per address
const tries = new Map();
export function loginLimiter(req, res, next) {
  const now = Date.now();
  const key = req.ip;
  const rec = (tries.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (rec.length >= 10) return res.status(429).json({ error: 'Too many attempts. Try again after 15 minutes.' });
  rec.push(now); tries.set(key, rec);
  next();
}
