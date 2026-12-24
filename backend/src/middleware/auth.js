import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { extractTokenFromRequest, verifyAuthToken } from '../services/auth.js';

export async function requireAuth(req, res, next) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const payload = verifyAuthToken(token);
    if (!payload || !mongoose.isValidObjectId(payload.sub)) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    const user = await User.findById(payload.sub).select('-passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Account not found. Please sign in again.' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Protects /api/settings except Google's OAuth2 redirect callback,
 * which is validated using its short-lived random CSRF state token.
 */
export function settingsAuthGate(req, res, next) {
  if (req.method === 'GET' && req.path === '/gmail/callback') {
    return next();
  }
  return requireAuth(req, res, next);
}
