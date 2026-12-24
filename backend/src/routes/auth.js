import express from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import {
  clearAuthCookie,
  hashPassword,
  sanitizeUser,
  setAuthCookie,
  signAuthToken,
  verifyPassword,
} from '../services/auth.js';
import { isValidEmail, stripHeaderControlChars } from '../services/emailParser.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: 'Too many authentication attempts. Please wait a minute.',
});

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().max(254).refine(isValidEmail, 'Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

const loginSchema = z.object({
  email: z.string().trim().max(254).refine(isValidEmail, 'Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'Password is too long'),
});

function isOpenSignupAllowed() {
  return String(process.env.ALLOW_OPEN_SIGNUP || '').toLowerCase() === 'true';
}

router.get('/status', async (req, res, next) => {
  try {
    const userCount = await User.countDocuments();
    res.json({
      hasAccount: userCount > 0,
      openSignup: isOpenSignupAllowed(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const userCount = await User.countDocuments();
    if (userCount > 0 && !isOpenSignupAllowed()) {
      return res.status(403).json({
        error: 'Registration is closed. Please sign in with your existing account.',
      });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const user = await User.create({
      name: stripHeaderControlChars(parsed.name),
      email,
      passwordHash: hashPassword(parsed.password),
      role: userCount === 0 ? 'owner' : 'user',
      lastLoginAt: new Date(),
    });

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    console.log(`[auth] REGISTER user=${user.email} role=${user.role} (${new Date().toISOString()})`);
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const user = await User.findOne({ email });
    if (!user || !verifyPassword(parsed.password, user.passwordHash)) {
      console.warn(`[auth] LOGIN FAILED email=${email} (${new Date().toISOString()})`);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    console.log(`[auth] LOGIN OK user=${user.email} (${new Date().toISOString()})`);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.put('/change-password', requireAuth, authLimiter, async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.parse(req.body);
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    if (!verifyPassword(parsed.currentPassword, user.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    user.passwordHash = hashPassword(parsed.newPassword);
    await user.save();

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    console.log(`[auth] PASSWORD CHANGED user=${user.email} (${new Date().toISOString()})`);
    res.json({ ok: true, token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

export default router;
