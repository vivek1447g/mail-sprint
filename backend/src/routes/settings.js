import crypto from 'crypto';
import express from 'express';
import { google } from 'googleapis';
import { z } from 'zod';
import { encryptSecret } from '../services/crypto.js';
import { isValidEmail, stripHeaderControlChars } from '../services/emailParser.js';
import {
  buildHtmlFromText,
  createOAuth2Client,
  escapeHtml,
  formatEmailAddress,
  getOrCreateSettings,
  resolveGmailConfig,
  sendEmail,
} from '../services/mailer.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

// Short-lived CSRF state tokens for Gmail OAuth2 connect flow (10-minute TTL)
const oauthStates = new Map();
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function cleanupOAuthStates() {
  const now = Date.now();
  for (const [k, v] of oauthStates.entries()) {
    if (now >= v.expiresAt) oauthStates.delete(k);
  }
}

function getCallbackUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}/api/settings/gmail/callback`;
}

function renderOAuthResultHtml({ ok, title, message }) {
  const accent = ok ? '#059669' : '#dc2626';
  const badgeBg = ok ? '#ecfdf5' : '#fef2f2';
  const badgeText = ok ? 'Connected' : 'Error';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)} — MailSprint</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}
      .card{background:#fff;border:1px solid #e2e8f0;border-radius:20px;max-width:440px;width:100%;padding:28px;box-shadow:0 10px 30px rgba(15,23,42,.06);text-align:center}
      .badge{display:inline-block;background:${badgeBg};color:${accent};font-weight:700;font-size:12px;padding:4px 12px;border-radius:999px;margin-bottom:12px}
      h1{font-size:20px;margin:0 0 8px}
      p{font-size:14px;color:#475569;line-height:1.5;margin:0 0 20px}
      a{display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 18px;border-radius:12px}
    </style>
  </head>
  <body>
    <div class="card">
      <div class="badge">${badgeText}</div>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(message)}</p>
      <a href="javascript:window.close()">Close this window</a>
    </div>
  </body>
</html>`;
}

const testEmailLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  message: 'Too many test email requests. Please wait a minute.',
});

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === '' || isValidEmail(v), 'Please enter a valid email address');

const optionalHttpUrl = z
  .string()
  .trim()
  .max(400)
  .refine((v) => {
    if (v === '') return true;
    try {
      const u = new URL(v);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Redirect URI must be a valid http(s) URL');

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
  gmail: z
    .object({
      user: optionalEmail.optional(),
      clientId: z.string().trim().max(300).optional(),
      clientSecret: z.string().max(400).optional(),
      refreshToken: z.string().max(1000).optional(),
      clearSecrets: z.boolean().optional(),
      redirectUri: optionalHttpUrl.optional(),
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

function sanitizeSettingsResponse(settings, { allowEnvFallback = false } = {}) {
  const resolved = resolveGmailConfig(settings, { allowEnvFallback });
  return {
    profile: settings.profile,
    gmail: {
      user: settings.gmail?.user || (allowEnvFallback ? process.env.MAILER_USER || '' : ''),
      clientId:
        settings.gmail?.clientId || (allowEnvFallback ? process.env.GOOGLE_CLIENT_ID || '' : ''),
      redirectUri: resolved.redirectUri,
      fromName: settings.gmail?.fromName || '',
      fromEmail: settings.gmail?.fromEmail || '',
      hasClientSecret: resolved.hasClientSecret,
      hasRefreshToken: resolved.hasRefreshToken,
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
    const allowEnvFallback = req.user.role === 'owner';
    const settings = await getOrCreateSettings(req.user._id);
    res.json(sanitizeSettingsResponse(settings, { allowEnvFallback }));
  } catch (err) {
    next(err);
  }
});

router.put('/', async (req, res, next) => {
  try {
    const parsed = updateSettingsSchema.parse(req.body);
    const allowEnvFallback = req.user.role === 'owner';
    const settings = await getOrCreateSettings(req.user._id);

    if (parsed.profile) {
      const cleanProfile = { ...parsed.profile };
      if (typeof cleanProfile.fullName === 'string') {
        cleanProfile.fullName = stripHeaderControlChars(cleanProfile.fullName);
      }
      settings.profile = { ...settings.profile.toObject(), ...cleanProfile };
    }

    if (parsed.gmail) {
      const current = settings.gmail.toObject();
      const { clientSecret, refreshToken, clearSecrets, ...rest } = parsed.gmail;

      if (typeof rest.fromName === 'string') {
        rest.fromName = stripHeaderControlChars(rest.fromName);
      }
      if (typeof rest.user === 'string') {
        rest.user = stripHeaderControlChars(rest.user);
      }

      let encryptedClientSecret = current.encryptedClientSecret || '';
      let encryptedRefreshToken = current.encryptedRefreshToken || '';

      if (clearSecrets) {
        encryptedClientSecret = '';
        encryptedRefreshToken = '';
      } else {
        if (typeof clientSecret === 'string' && clientSecret.trim().length > 0) {
          encryptedClientSecret = encryptSecret(clientSecret.trim());
        }
        if (typeof refreshToken === 'string' && refreshToken.trim().length > 0) {
          encryptedRefreshToken = encryptSecret(refreshToken.trim());
        }
      }

      settings.gmail = {
        ...current,
        ...rest,
        encryptedClientSecret,
        encryptedRefreshToken,
      };
    }

    if (parsed.sending) {
      settings.sending = { ...settings.sending.toObject(), ...parsed.sending };
    }

    await settings.save();
    res.json(sanitizeSettingsResponse(settings, { allowEnvFallback }));
  } catch (err) {
    next(err);
  }
});

router.get('/gmail/auth-url', async (req, res, next) => {
  try {
    cleanupOAuthStates();
    const allowEnvFallback = req.user.role === 'owner';
    const settings = await getOrCreateSettings(req.user._id);
    const gmailConfig = resolveGmailConfig(settings, { allowEnvFallback });

    if (!gmailConfig.clientId || !gmailConfig.clientSecret) {
      return res.status(400).json({
        error: 'Google Client ID and Client Secret are required first. Enter them in Settings.',
      });
    }

    const redirectUri = getCallbackUrl(req);
    const state = crypto.randomBytes(24).toString('hex');
    oauthStates.set(state, {
      redirectUri,
      userId: String(req.user._id),
      allowEnvFallback,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
    });

    const oauth2Client = createOAuth2Client(gmailConfig, redirectUri);
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
      state,
    });

    console.log(`[mailer] OAUTH URL generated redirectUri=${redirectUri}`);
    res.json({ authUrl, redirectUri });
  } catch (err) {
    next(err);
  }
});

router.get('/gmail/callback', async (req, res) => {
  try {
    cleanupOAuthStates();
    const oauthError = req.query.error ? String(req.query.error) : '';
    if (oauthError) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'Google authorization cancelled',
          message: `Google returned: ${oauthError}. Return to MailSprint Settings and try again.`,
        })
      );
    }

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';

    const storedState = oauthStates.get(state);
    if (!code || !storedState) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'Invalid or expired authorization session',
          message:
            'Please go back to MailSprint Settings and click "Connect with Google" again.',
        })
      );
    }
    oauthStates.delete(state);

    const settings = await getOrCreateSettings(storedState.userId);
    const gmailConfig = resolveGmailConfig(settings, {
      allowEnvFallback: Boolean(storedState.allowEnvFallback),
    });
    if (!gmailConfig.clientId || !gmailConfig.clientSecret) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'Missing Client ID or Client Secret',
          message: 'Please save your Google Client ID and Client Secret before connecting.',
        })
      );
    }

    const oauth2Client = createOAuth2Client(gmailConfig, storedState.redirectUri);
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      return res.status(400).send(
        renderOAuthResultHtml({
          ok: false,
          title: 'No refresh token returned',
          message:
            'Google did not return a refresh token. Revoke MailSprint in your Google Account permissions (myaccount.google.com/permissions) and reconnect.',
        })
      );
    }

    oauth2Client.setCredentials(tokens);
    let connectedEmail = gmailConfig.user;
    try {
      const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
      const { data } = await oauth2.userinfo.get();
      if (data?.email && isValidEmail(data.email)) {
        connectedEmail = data.email.trim().toLowerCase();
      }
    } catch {
      // keep existing configured user if userinfo lookup fails
    }

    const current = settings.gmail.toObject();
    settings.gmail = {
      ...current,
      user: connectedEmail || current.user,
      clientId: gmailConfig.clientId,
      encryptedClientSecret: encryptSecret(gmailConfig.clientSecret),
      encryptedRefreshToken: encryptSecret(tokens.refresh_token),
      redirectUri: storedState.redirectUri,
    };
    await settings.save();

    console.log(
      `[mailer] OAUTH CONNECTED user=${connectedEmail || 'unknown'} redirectUri=${storedState.redirectUri} (${new Date().toISOString()})`
    );

    return res.send(
      renderOAuthResultHtml({
        ok: true,
        title: 'Gmail connected successfully!',
        message: `Authorized ${connectedEmail || 'your Gmail account'}. Your refresh token was generated with your own Client ID and saved encrypted. Go back to MailSprint and refresh Settings to send a test email.`,
      })
    );
  } catch (err) {
    const desc = err?.response?.data?.error_description || err?.message || 'Token exchange failed';
    console.error(`[mailer] OAUTH CALLBACK FAILED error="${stripHeaderControlChars(desc)}"`);
    return res.status(400).send(
      renderOAuthResultHtml({
        ok: false,
        title: 'Could not connect Gmail',
        message: stripHeaderControlChars(desc).slice(0, 220),
      })
    );
  }
});

router.post('/test-email', testEmailLimiter, async (req, res) => {
  let testTarget = 'unknown';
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

    const settings = await getOrCreateSettings(req.user._id);
    const gmailConfig = resolveGmailConfig(settings, {
      allowEnvFallback: req.user.role === 'owner',
    });

    if (!gmailConfig.isConfigured) {
      console.warn(
        `[mailer] TEST FAILED to=${testTarget} reason="Gmail API OAuth2 credentials not configured" (${new Date().toISOString()})`
      );
      return res.status(400).json({
        error:
          'Gmail API credentials (MAILER_USER, Client ID, Client Secret, Refresh Token) are required before sending a test email.',
      });
    }

    const bodyText =
      'Hi!\n\nYour MailSprint Gmail API (OAuth2) configuration is working properly.\n\nYou are all set to send one-click job applications!';

    const { info, error } = await sendEmail({
      from: formatEmailAddress(gmailConfig.fromName, gmailConfig.fromEmail || gmailConfig.user),
      to: toEmail,
      subject: 'MailSprint Gmail API Test Successful',
      text: bodyText,
      html: buildHtmlFromText(bodyText),
      gmailConfig,
    });

    if (error) {
      throw error;
    }

    const messageId = info?.id || '';
    console.log(
      `[mailer] TEST SENT to=${toEmail} messageId=${messageId || 'n/a'} via=gmail-api (${new Date().toISOString()})`
    );
    res.json({ success: true, messageId, toEmail });
  } catch (err) {
    const message = stripHeaderControlChars(
      err?.name === 'ZodError'
        ? (err.issues || err.errors)?.[0]?.message || 'Enter a valid destination email address'
        : err?.message || 'Gmail API test failed. Check your Client ID, Client Secret, and Refresh Token.'
    ).slice(0, 250);
    console.error(
      `[mailer] TEST FAILED to=${testTarget} code=${err?.code || err?.status || 'n/a'} via=gmail-api error="${message}" (${new Date().toISOString()})`
    );
    res.status(400).json({ error: message });
  }
});

export default router;
