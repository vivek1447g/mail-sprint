import express from 'express';
import { z } from 'zod';
import {
  generateEmailDraft,
  generateFollowUpDraft,
  getAiStatus,
  parseContactsWithAi,
  rewriteEmail,
} from '../services/ai.js';
import { getOrCreateSettings } from '../services/mailer.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

const aiLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 25,
  message: 'Too many AI requests. Please wait a minute and try again.',
});

const generateEmailSchema = z
  .object({
    mode: z.enum(['jd', 'template']).optional().default('jd'),
    jobDescription: z.string().trim().max(12000).optional().default(''),
    prompt: z.string().trim().max(2000).optional().default(''),
    role: z.string().trim().max(120).optional().default(''),
    company: z.string().trim().max(120).optional().default(''),
    category: z.string().trim().max(40).optional().default('Custom'),
  })
  .refine(
    (d) => d.jobDescription.length > 0 || d.prompt.length > 0 || d.role.length > 0,
    'Enter a job description, role, or short prompt.'
  );

const rewriteSchema = z.object({
  subject: z.string().max(200).optional().default(''),
  body: z.string().min(1, 'Email body is required').max(10000),
  action: z.enum(['shorter', 'formal', 'friendly', 'grammar', 'subjects']),
});

const parseContactsSchema = z.object({
  rawText: z.string().trim().min(1, 'Paste some text containing emails').max(25000),
});

const followUpSchema = z.object({
  subject: z.string().max(200).optional().default(''),
  role: z.string().max(120).optional().default(''),
  company: z.string().max(120).optional().default(''),
});

router.get('/status', (req, res) => {
  res.json(getAiStatus());
});

router.post('/generate-email', aiLimiter, async (req, res, next) => {
  try {
    const parsed = generateEmailSchema.parse(req.body);
    const settings = await getOrCreateSettings(req.user._id);
    const draft = await generateEmailDraft({
      ...parsed,
      profile: settings.profile?.toObject ? settings.profile.toObject() : settings.profile,
    });
    res.json(draft);
  } catch (err) {
    next(err);
  }
});

router.post('/rewrite', aiLimiter, async (req, res, next) => {
  try {
    const parsed = rewriteSchema.parse(req.body);
    const result = await rewriteEmail(parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/parse-contacts', aiLimiter, async (req, res, next) => {
  try {
    const parsed = parseContactsSchema.parse(req.body);
    const contacts = await parseContactsWithAi(parsed.rawText);
    res.json({ contacts, count: contacts.length });
  } catch (err) {
    next(err);
  }
});

router.post('/follow-up', aiLimiter, async (req, res, next) => {
  try {
    const parsed = followUpSchema.parse(req.body);
    const settings = await getOrCreateSettings(req.user._id);
    const draft = await generateFollowUpDraft({
      ...parsed,
      profile: settings.profile?.toObject ? settings.profile.toObject() : settings.profile,
    });
    res.json(draft);
  } catch (err) {
    next(err);
  }
});

export default router;
