import express from 'express';
import { z } from 'zod';
import { encryptSecret } from '../services/crypto.js';
import {
  isSafeSmtpHost,
  isValidEmail,
  stripHeaderControlChars,
} from '../services/emailParser.js';
import {
  buildHtmlFromText,
  createTransporter,
  formatEmailAddress,
  getOrCreateSettings,
  resolveSmtpConfig,
} from '../services/mailer.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

const testSmtpLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  message: 'Too many SMTP test requests. Please wait a minute.',
});

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === '' || isValidEmail(v), 'Please enter a valid email address');

const updateSettingsSchema = z.object({
  profile: z
    .object({
      fullName: z.string().trim().max(120).optional(),
      email: optionalEmail.optional(),
      phone: z.string().trim().max(40).optional(),
      linkedin: z.string().trim().max(300).optional(),
      github: z.string().trim().max(300).optional(),
      portfolio: z.string().trim().max(300).optional(),
      experienceSummary: z.string().trim().max(1000).optional(),
    })
    .optional(),
  smtp: z
    .object({
      provider: z.enum(['gmail', 'outlook', 'custom']).optional(),
      host: z
        .string()
        .trim()
        .max(200)
        .refine(isSafeSmtpHost, 'Invalid or disallowed SMTP host')
        .optional(),
      port: z.number().int().min(1).max(65535).optional(),
      secure: z.boolean().optional(),
      user: z.string().trim().max(254).optional(),
      pass: z.string().max(300).optional(),
      clearPassword: z.boolean().optional(),
      fromName: z.string().trim().max(120).optional(),
      fromEmail: optionalEmail.optional(),
    })
    .optional(),
  sending: z
    .object({
      dryRunMode: z.boolean().optional(),
      delayMs: z.number().int().min(0).max(15000).optional(),
      signature: z.string().max(1000).optional(),
    })
    .optional(),
});

function sanitizeSettingsResponse(settings) {
  const resolved = resolveSmtpConfig(settings);
  return {
    profile: settings.profile,
    smtp: {
      provider: settings.smtp?.provider || 'gmail',
      host: resolved.host,
      port: resolved.port,
      secure: resolved.secure,
      user: settings.smtp?.user || process.env.SMTP_USER || '',
      fromName: settings.smtp?.fromName || '',
      fromEmail: settings.smtp?.fromEmail || '',
      hasPassword: resolved.hasPassword,
      isConfigured: resolved.isConfigured,
    },
    sending: {
      dryRunMode: Boolean(settings.sending?.dryRunMode),
      delayMs: Number(settings.sending?.delayMs ?? 1200),
      signature: settings.sending?.signature || '',
    },
  };
}

router.get('/', async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings();
    res.json(sanitizeSettingsResponse(settings));
  } catch (err) {
    next(err);
  }
});

router.put('/', async (req, res, next) => {
  try {
    const parsed = updateSettingsSchema.parse(req.body);
    const settings = await getOrCreateSettings();

    if (parsed.profile) {
      const cleanProfile = { ...parsed.profile };
      if (typeof cleanProfile.fullName === 'string') {
        cleanProfile.fullName = stripHeaderControlChars(cleanProfile.fullName);
      }
      settings.profile = { ...settings.profile.toObject(), ...cleanProfile };
    }

    if (parsed.smtp) {
      const current = settings.smtp.toObject();
      const { pass, clearPassword, ...rest } = parsed.smtp;
      if (typeof rest.fromName === 'string') {
        rest.fromName = stripHeaderControlChars(rest.fromName);
      }
      if (typeof rest.user === 'string') {
        rest.user = stripHeaderControlChars(rest.user);
      }

      let encryptedPass = current.encryptedPass || '';
      if (clearPassword) {
        encryptedPass = '';
      } else if (typeof pass === 'string' && pass.trim().length > 0) {
        const provider = rest.provider || current.provider || 'gmail';
        const host = rest.host || current.host || '';
        const normalizedPass =
          provider === 'gmail' || host.includes('gmail.com')
            ? pass.replace(/\s+/g, '')
            : pass.trim();
        encryptedPass = encryptSecret(normalizedPass);
      }
      settings.smtp = { ...current, ...rest, encryptedPass };
    }

    if (parsed.sending) {
      settings.sending = { ...settings.sending.toObject(), ...parsed.sending };
    }

    await settings.save();
    res.json(sanitizeSettingsResponse(settings));
  } catch (err) {
    next(err);
  }
});

router.post('/test-smtp', testSmtpLimiter, async (req, res) => {
  let testTarget = 'unknown';
  let smtpTarget = 'unconfigured';
  try {
    const testSchema = z.object({
      toEmail: z
        .string()
        .trim()
        .max(254)
        .refine(isValidEmail, 'Enter a valid destination email address'),
    });
    const { toEmail } = testSchema.parse(req.body);
    testTarget = toEmail;

    const settings = await getOrCreateSettings();
    const smtpConfig = resolveSmtpConfig(settings);
    smtpTarget = `${smtpConfig.host}:${smtpConfig.port}`;

    if (!smtpConfig.isConfigured) {
      console.warn(
        `[mailer] TEST FAILED to=${testTarget} reason="SMTP credentials not configured" (${new Date().toISOString()})`
      );
      return res.status(400).json({
        error: 'SMTP host, user, and app password are required before running a connection test.',
      });
    }

    const transporter = createTransporter(smtpConfig);
    try {
      await transporter.verify();
      const bodyText = `Hi!\n\nYour Auto_Mailer SMTP configuration (${smtpConfig.host}:${smtpConfig.port}) is working properly.\n\nYou're all set to send one-click job applications!`;

      const info = await transporter.sendMail({
        from: formatEmailAddress(smtpConfig.fromName, smtpConfig.fromEmail || smtpConfig.user),
        to: toEmail,
        subject: 'Auto_Mailer SMTP Test Successful',
        text: bodyText,
        html: buildHtmlFromText(bodyText),
      });

      console.log(
        `[mailer] TEST SENT to=${toEmail} messageId=${info.messageId || 'n/a'} smtp=${smtpTarget} (${new Date().toISOString()})`
      );
      res.json({ success: true, messageId: info.messageId, toEmail });
    } finally {
      transporter.close();
    }
  } catch (err) {
    const message = stripHeaderControlChars(
      err?.name === 'ZodError'
        ? (err.issues || err.errors)?.[0]?.message || 'Enter a valid destination email address'
        : err?.message || 'SMTP verification failed. Check your host, port, email, and App Password.'
    ).slice(0, 250);
    console.error(
      `[mailer] TEST FAILED to=${testTarget} code=${err?.code || 'n/a'} smtp=${smtpTarget} error="${message}" (${new Date().toISOString()})`
    );
    res.status(400).json({ error: message });
  }
});

export default router;
