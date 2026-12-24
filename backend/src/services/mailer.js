import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { google } from 'googleapis';
import { fileURLToPath } from 'url';
import { Settings } from '../models/Settings.js';
import { Campaign } from '../models/Campaign.js';
import { Contact } from '../models/Contact.js';
import { Resume } from '../models/Resume.js';
import { Template } from '../models/Template.js';
import { User } from '../models/User.js';
import { decryptSecret } from './crypto.js';
import { isValidEmail, stripHeaderControlChars } from './emailParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

const DEFAULT_REDIRECT_URI = 'https://developers.google.com/oauthplayground';

export async function getOrCreateSettings(ownerId) {
  if (!ownerId) {
    let settings = await Settings.findOne({ singletonKey: 'default' });
    if (!settings) {
      settings = await Settings.create({ singletonKey: 'default' });
    }
    return settings;
  }

  const key = String(ownerId);
  let settings = await Settings.findOne({ singletonKey: key });
  if (!settings) {
    settings = await Settings.create({ singletonKey: key, ownerId });
  }
  return settings;
}

export function resolveGmailConfig(settings, { allowEnvFallback = false } = {}) {
  const dbGmail = settings?.gmail || {};
  const decryptedClientSecret = decryptSecret(dbGmail.encryptedClientSecret || '');
  const decryptedRefreshToken = decryptSecret(dbGmail.encryptedRefreshToken || '');

  const envUser = allowEnvFallback ? process.env.MAILER_USER || '' : '';
  const envClientId = allowEnvFallback ? process.env.GOOGLE_CLIENT_ID || '' : '';
  const envClientSecret = allowEnvFallback ? process.env.GOOGLE_CLIENT_SECRET || '' : '';
  const envRefreshToken = allowEnvFallback ? process.env.GOOGLE_REFRESH_TOKEN || '' : '';
  const envRedirectUri = allowEnvFallback ? process.env.GOOGLE_REDIRECT_URI || '' : '';
  const envFromName = allowEnvFallback ? process.env.MAILER_FROM_NAME || '' : '';

  const user = String(dbGmail.user || envUser).trim();
  const clientId = String(dbGmail.clientId || envClientId).trim();
  const clientSecret = String(decryptedClientSecret || envClientSecret).trim();
  const refreshToken = String(decryptedRefreshToken || envRefreshToken).trim();
  const redirectUri = String(
    dbGmail.redirectUri || envRedirectUri || DEFAULT_REDIRECT_URI
  ).trim();
  const fromName = stripHeaderControlChars(
    dbGmail.fromName ||
      settings?.profile?.fullName ||
      envFromName ||
      'MailSprint'
  );
  const rawFromEmail = String(
    dbGmail.fromEmail || user || settings?.profile?.email || ''
  ).trim();
  const fromEmail = isValidEmail(rawFromEmail) ? rawFromEmail : user;

  return {
    user,
    clientId,
    clientSecret,
    refreshToken,
    redirectUri,
    fromName,
    fromEmail,
    hasClientSecret: Boolean(clientSecret),
    hasRefreshToken: Boolean(refreshToken),
    isConfigured: Boolean(user && clientId && clientSecret && refreshToken),
  };
}

export function renderTemplateString(templateStr, vars) {
  if (!templateStr || typeof templateStr !== 'string') return '';

  const fallbackName = vars?.name || 'Hiring Team';
  const fallbackCompany = vars?.company || 'your team';
  const fallbackRole = vars?.role || 'Software Developer';
  const fallbackSender = vars?.senderName || 'Applicant';

  const map = {
    name: String(fallbackName),
    company: String(fallbackCompany),
    role: String(fallbackRole),
    senderName: String(fallbackSender),
    senderEmail: String(vars?.senderEmail || ''),
    phone: String(vars?.phone || ''),
    linkedin: String(vars?.linkedin || ''),
    github: String(vars?.github || ''),
    portfolio: String(vars?.portfolio || ''),
    experienceSummary: String(vars?.experienceSummary || ''),
    customNote: String(vars?.customNote || ''),
  };

  let rendered = templateStr.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : '';
  });

  // Clean up awkward empty bullet lines or extra blank lines when optional links/notes are omitted
  rendered = rendered
    .replace(/^[•*-]\s*[A-Za-z ]+:\s*$/gm, '')
    .replace(/ at your team\b/g, ' with your team')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return rendered;
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildHtmlFromText(text) {
  const escaped = escapeHtml(text);

  // Auto-link only clean http(s) URLs without swallowing quotes, brackets, or trailing punctuation
  const linked = escaped.replace(
    /(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%]+)/g,
    (match) => {
      const cleaned = match.replace(/[.,;:!?)]+$/, '');
      const trailing = match.slice(cleaned.length);
      return `<a href="${cleaned}" rel="noopener noreferrer" style="color:#4f46e5;text-decoration:none;">${cleaned}</a>${trailing}`;
    }
  );

  const paragraphs = linked
    .split(/\n{2,}/)
    .map(
      (p) => `<p style="margin:0 0 14px 0;line-height:1.6;">${p.replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;color:#1e293b;max-width:600px;">${paragraphs}</div>`;
}

export function formatEmailAddress(name, email) {
  const safeEmail = String(email || '').trim();
  const safeName = stripHeaderControlChars(String(name || '')).replace(/["\\<>]/g, '');
  if (safeName) {
    return `"${safeName}" <${safeEmail}>`;
  }
  return safeEmail;
}

export function sanitizeSubject(subject) {
  return stripHeaderControlChars(String(subject || '')).slice(0, 200);
}

function encodeHeaderWord(value) {
  const clean = stripHeaderControlChars(String(value || ''));
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function wrapBase64(b64) {
  return b64.match(/.{1,76}/g)?.join('\r\n') || '';
}

export function encodeBase64Url(input) {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function formatMimeHeaderAddress(formattedOrEmail) {
  const str = String(formattedOrEmail || '').trim();
  const match = str.match(/^"([^"]*)"\s*<([^>]+)>$/);
  if (!match) return stripHeaderControlChars(str);
  const name = match[1];
  const email = stripHeaderControlChars(match[2]);
  if (/^[\x20-\x7E]*$/.test(name)) {
    return `"${name}" <${email}>`;
  }
  return `${encodeHeaderWord(name)} <${email}>`;
}

/**
 * Builds an RFC 2822 MIME message supporting UTF-8 subject, text+HTML alternative bodies,
 * and optional binary file attachments.
 */
export function buildRawMimeMessage({ from, to, subject, text = '', html = '', attachments = [] }) {
  const safeSubject = sanitizeSubject(subject);
  const headers = [
    `From: ${formatMimeHeaderAddress(from)}`,
    `To: ${formatMimeHeaderAddress(to)}`,
    `Subject: ${encodeHeaderWord(safeSubject)}`,
    'MIME-Version: 1.0',
  ];

  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const altBoundary = `alt_${crypto.randomBytes(12).toString('hex')}`;

  const bodyParts = [];
  if (text) {
    bodyParts.push(
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(text, 'utf8').toString('base64'))
    );
  }
  if (html || !text) {
    bodyParts.push(
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(html || text || '', 'utf8').toString('base64'))
    );
  }
  bodyParts.push(`--${altBoundary}--`);

  if (!hasAttachments) {
    if (text && html) {
      headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`, '');
      return [...headers, ...bodyParts].join('\r\n');
    }
    const isHtml = Boolean(html);
    headers.push(
      `Content-Type: ${isHtml ? 'text/html' : 'text/plain'}; charset="UTF-8"`,
      'Content-Transfer-Encoding: base64',
      ''
    );
    return [...headers, wrapBase64(Buffer.from(html || text || '', 'utf8').toString('base64'))].join('\r\n');
  }

  const mixedBoundary = `mix_${crypto.randomBytes(12).toString('hex')}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`, '');

  const lines = [
    ...headers,
    `--${mixedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    ...bodyParts,
  ];

  for (const att of attachments) {
    const filename = stripHeaderControlChars(String(att.filename || 'attachment')).replace(
      /["\\/:*?<>|]/g,
      '_'
    );
    const mimeType = stripHeaderControlChars(String(att.contentType || 'application/octet-stream'));
    const contentBuffer = Buffer.isBuffer(att.content)
      ? att.content
      : fs.readFileSync(att.path);

    lines.push(
      `--${mixedBoundary}`,
      `Content-Type: ${mimeType}; name="${filename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${filename}"`,
      '',
      wrapBase64(contentBuffer.toString('base64'))
    );
  }

  lines.push(`--${mixedBoundary}--`);
  return lines.join('\r\n');
}

export function createOAuth2Client(gmailConfig, redirectUriOverride) {
  return new google.auth.OAuth2(
    gmailConfig.clientId,
    gmailConfig.clientSecret,
    redirectUriOverride || gmailConfig.redirectUri || DEFAULT_REDIRECT_URI
  );
}

function createGmailClient(gmailConfig) {
  const oauth2Client = createOAuth2Client(gmailConfig);
  oauth2Client.setCredentials({ refresh_token: gmailConfig.refreshToken });
  return google.gmail({ version: 'v1', auth: oauth2Client });
}

export async function sendEmail({
  to,
  subject,
  text = '',
  html = '',
  attachments = [],
  from,
  gmailConfig,
}) {
  try {
    if (!to) {
      throw new Error('Recipient email is required');
    }

    const config = gmailConfig || resolveGmailConfig(null);
    if (!config.isConfigured) {
      throw new Error(
        'Gmail API OAuth2 credentials are not configured. Set MAILER_USER, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN.'
      );
    }

    const gmail = createGmailClient(config);
    const fromHeader =
      from || formatEmailAddress(config.fromName, config.fromEmail || config.user);

    const rawMessage = buildRawMimeMessage({
      from: fromHeader,
      to,
      subject,
      text,
      html,
      attachments,
    });

    const encodedMessage = encodeBase64Url(rawMessage);

    const res = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw: encodedMessage },
    });

    return { info: res.data };
  } catch (error) {
    const desc = error?.response?.data?.error_description;
    console.error(
      '[mailer] GMAIL API ERROR:',
      desc ? `${error?.message || 'error'} (${desc})` : error?.message || error
    );
    return { error };
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Track active campaign runners so duplicate triggers don't overlap
const activeCampaigns = new Set();

export function isCampaignActive(campaignId) {
  return activeCampaigns.has(String(campaignId));
}

export async function processCampaignInBackground(campaignId) {
  const id = String(campaignId);
  if (activeCampaigns.has(id)) return;
  activeCampaigns.add(id);

  try {
    const campaign = await Campaign.findById(campaignId);
    if (!campaign) return;

    const owner = campaign.ownerId ? await User.findById(campaign.ownerId).select('role') : null;
    const allowEnvFallback = owner?.role === 'owner';
    const settings = await getOrCreateSettings(campaign.ownerId);
    const gmailConfig = resolveGmailConfig(settings, { allowEnvFallback });
    const isDryRun = campaign.mode === 'dry-run';

    if (!isDryRun && !gmailConfig.isConfigured) {
      console.warn(
        `[mailer] FAILED campaign=${id} reason="Gmail API OAuth2 credentials not configured" (${new Date().toISOString()})`
      );
      campaign.status = 'failed';
      campaign.completedAt = new Date();
      for (const r of campaign.recipients) {
        if (r.status === 'pending' || r.status === 'sending') {
          r.status = 'failed';
          r.error =
            'Gmail API credentials are not configured. Update Settings or env vars (MAILER_USER, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN).';
        }
      }
      campaign.failedCount = campaign.recipients.filter((r) => r.status === 'failed').length;
      await campaign.save();
      return;
    }

    // Prepare attachment if selected (prefer MongoDB fileData; fallback to legacy disk file)
    const attachments = [];
    if (campaign.resumeId) {
      const resume = await Resume.findOne({
        _id: campaign.resumeId,
        ownerId: campaign.ownerId,
      }).select('+fileData');
      if (resume) {
        const safeFilename = stripHeaderControlChars(resume.originalName).replace(
          /["\\/:*?<>|]/g,
          '_'
        );
        if (Buffer.isBuffer(resume.fileData) && resume.fileData.length > 0) {
          attachments.push({
            filename: safeFilename,
            content: resume.fileData,
            contentType: resume.mimeType,
          });
        } else {
          const safeStored = path.basename(resume.storedName);
          const filePath = path.resolve(UPLOADS_DIR, safeStored);
          if (filePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(filePath)) {
            attachments.push({
              filename: safeFilename,
              path: filePath,
              contentType: resume.mimeType,
            });
          } else {
            const missingMsg =
              'Selected resume file is missing. Please re-upload it in Settings before sending.';
            console.error(
              `[mailer] FAILED campaign=${id} reason="Resume file missing" resume=${safeStored} (${new Date().toISOString()})`
            );
            campaign.status = 'failed';
            campaign.completedAt = new Date();
            for (const r of campaign.recipients) {
              if (r.status === 'pending' || r.status === 'sending') {
                r.status = 'failed';
                r.error = missingMsg;
              }
            }
            campaign.failedCount = campaign.recipients.filter((r) => r.status === 'failed').length;
            await campaign.save();
            return;
          }
        }
      }
    }

    campaign.status = 'sending';
    campaign.startedAt = campaign.startedAt || new Date();
    await campaign.save();

    const profile = settings.profile || {};
    const signature = settings.sending?.signature?.trim() || '';

    for (let i = 0; i < campaign.recipients.length; i++) {
      const recipient = campaign.recipients[i];
      if (recipient.status === 'sent' || recipient.status === 'simulated') {
        continue;
      }

      const vars = {
        name: recipient.name,
        company: recipient.company,
        role: recipient.role || campaign.roleOverride,
        customNote: recipient.customNote,
        senderName: profile.fullName || gmailConfig.fromName,
        senderEmail: profile.email || gmailConfig.fromEmail,
        phone: profile.phone,
        linkedin: profile.linkedin,
        github: profile.github,
        portfolio: profile.portfolio,
        experienceSummary: profile.experienceSummary,
      };

      const renderedSubject = sanitizeSubject(renderTemplateString(campaign.subject, vars));
      let renderedBody = renderTemplateString(campaign.body, vars);
      if (signature && !renderedBody.includes(signature)) {
        renderedBody = `${renderedBody}\n\n${signature}`;
      }

      recipient.renderedSubject = renderedSubject;
      recipient.status = 'sending';
      await campaign.save();

      try {
        if (isDryRun) {
          await sleep(Math.min(Math.max(campaign.delayMs, 150), 600));
          recipient.status = 'simulated';
          recipient.sentAt = new Date();
          recipient.messageId = `dry-run-${Date.now()}-${i}`;
          recipient.error = '';
          console.log(
            `[mailer] SIMULATED campaign=${id} to=${recipient.email} subject="${renderedSubject}" attachments=${attachments.length} (${recipient.sentAt.toISOString()})`
          );
        } else {
          const { info, error } = await sendEmail({
            from: formatEmailAddress(gmailConfig.fromName, gmailConfig.fromEmail || gmailConfig.user),
            to: formatEmailAddress(recipient.name, recipient.email),
            subject: renderedSubject,
            text: renderedBody,
            html: buildHtmlFromText(renderedBody),
            attachments,
            gmailConfig,
          });

          if (error) {
            throw error;
          }

          recipient.status = 'sent';
          recipient.sentAt = new Date();
          recipient.messageId = info?.id || '';
          recipient.error = '';
          console.log(
            `[mailer] SENT campaign=${id} to=${recipient.email} subject="${renderedSubject}" attachments=${attachments.length} messageId=${recipient.messageId || 'n/a'} via=gmail-api (${recipient.sentAt.toISOString()})`
          );
        }

        // Update matching saved contact's send metadata if it exists for this owner
        await Contact.findOneAndUpdate(
          { ownerId: campaign.ownerId, email: recipient.email },
          { $set: { lastSentAt: new Date() }, $inc: { sendCount: 1 } }
        );
      } catch (err) {
        recipient.status = 'failed';
        recipient.error = stripHeaderControlChars(err?.message || 'Failed to send email').slice(
          0,
          250
        );
        console.error(
          `[mailer] FAILED campaign=${id} to=${recipient.email} code=${err?.code || err?.status || 'n/a'} via=gmail-api error="${recipient.error}" (${new Date().toISOString()})`
        );
      }

      campaign.sentCount = campaign.recipients.filter(
        (r) => r.status === 'sent' || r.status === 'simulated'
      ).length;
      campaign.failedCount = campaign.recipients.filter((r) => r.status === 'failed').length;
      await campaign.save();

      const hasMorePending = campaign.recipients
        .slice(i + 1)
        .some((r) => r.status === 'pending');
      if (!isDryRun && hasMorePending && campaign.delayMs > 0) {
        await sleep(campaign.delayMs);
      }
    }

    if (campaign.failedCount === 0 && campaign.sentCount > 0) {
      campaign.status = 'completed';
    } else if (campaign.sentCount > 0 && campaign.failedCount > 0) {
      campaign.status = 'partial';
    } else {
      campaign.status = 'failed';
    }
    campaign.completedAt = new Date();
    await campaign.save();

    if (campaign.templateId && campaign.sentCount > 0) {
      await Template.findOneAndUpdate(
        { _id: campaign.templateId, ownerId: campaign.ownerId },
        { $inc: { usageCount: 1 } }
      );
    }
  } catch (err) {
    console.error('Campaign runner error:', err?.message || err);
    try {
      await Campaign.findByIdAndUpdate(campaignId, {
        status: 'failed',
        completedAt: new Date(),
      });
    } catch {
      // ignore secondary error
    }
  } finally {
    activeCampaigns.delete(id);
  }
}
