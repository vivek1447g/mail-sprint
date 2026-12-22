import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { fileURLToPath } from 'url';
import { Settings } from '../models/Settings.js';
import { Campaign } from '../models/Campaign.js';
import { Contact } from '../models/Contact.js';
import { Resume } from '../models/Resume.js';
import { Template } from '../models/Template.js';
import { decryptSecret } from './crypto.js';
import { isSafeSmtpHost, isValidEmail, stripHeaderControlChars } from './emailParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

export async function getOrCreateSettings() {
  let settings = await Settings.findOne({ singletonKey: 'default' });
  if (!settings) {
    settings = await Settings.create({ singletonKey: 'default' });
  }
  return settings;
}

export function resolveSmtpConfig(settings) {
  const dbSmtp = settings?.smtp || {};
  const decryptedPass = decryptSecret(dbSmtp.encryptedPass || '');

  const host = String(dbSmtp.host || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(dbSmtp.port || process.env.SMTP_PORT || 465);
  const secure =
    typeof dbSmtp.secure === 'boolean'
      ? dbSmtp.secure
      : String(process.env.SMTP_SECURE || 'true') === 'true';
  const user = String(dbSmtp.user || process.env.SMTP_USER || '').trim();
  const pass = decryptedPass || process.env.SMTP_PASS || '';
  const fromName = stripHeaderControlChars(
    dbSmtp.fromName || settings?.profile?.fullName || process.env.SMTP_FROM_NAME || ''
  );
  const rawFromEmail = String(
    dbSmtp.fromEmail || settings?.profile?.email || user || process.env.SMTP_FROM_EMAIL || ''
  ).trim();
  const fromEmail = isValidEmail(rawFromEmail) ? rawFromEmail : user;

  return {
    provider: dbSmtp.provider || 'gmail',
    host,
    port,
    secure,
    user,
    pass,
    fromName,
    fromEmail,
    hasPassword: Boolean(pass),
    isConfigured: Boolean(host && port && user && pass && isSafeSmtpHost(host)),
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

export function createTransporter(smtpConfig) {
  if (!isSafeSmtpHost(smtpConfig.host)) {
    throw new Error('Invalid or disallowed SMTP host.');
  }
  return nodemailer.createTransport({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.secure,
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass,
    },
    disableFileAccess: false,
    disableUrlAccess: true,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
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

  let transporter = null;

  try {
    const campaign = await Campaign.findById(campaignId);
    if (!campaign) return;

    const settings = await getOrCreateSettings();
    const smtpConfig = resolveSmtpConfig(settings);
    const isDryRun = campaign.mode === 'dry-run';

    if (!isDryRun) {
      if (!smtpConfig.isConfigured) {
        console.warn(
          `[mailer] FAILED campaign=${id} reason="SMTP credentials not configured" (${new Date().toISOString()})`
        );
        campaign.status = 'failed';
        campaign.completedAt = new Date();
        for (const r of campaign.recipients) {
          if (r.status === 'pending' || r.status === 'sending') {
            r.status = 'failed';
            r.error =
              'SMTP credentials are not configured. Update Settings or enable Test / Dry-Run mode.';
          }
        }
        campaign.failedCount = campaign.recipients.filter((r) => r.status === 'failed').length;
        await campaign.save();
        return;
      }
      transporter = createTransporter(smtpConfig);
    }

    // Prepare attachment if selected (verify path stays strictly inside UPLOADS_DIR)
    const attachments = [];
    if (campaign.resumeId) {
      const resume = await Resume.findById(campaign.resumeId);
      if (resume) {
        const safeStored = path.basename(resume.storedName);
        const filePath = path.resolve(UPLOADS_DIR, safeStored);
        if (filePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(filePath)) {
          attachments.push({
            filename: stripHeaderControlChars(resume.originalName).replace(/["\\/:*?<>|]/g, '_'),
            path: filePath,
            contentType: resume.mimeType,
          });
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
        senderName: profile.fullName || smtpConfig.fromName,
        senderEmail: profile.email || smtpConfig.fromEmail,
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
            `[mailer] SIMULATED campaign=${id} to=${recipient.email} subject="${renderedSubject}" (${recipient.sentAt.toISOString()})`
          );
        } else {
          const info = await transporter.sendMail({
            from: formatEmailAddress(smtpConfig.fromName, smtpConfig.fromEmail || smtpConfig.user),
            to: formatEmailAddress(recipient.name, recipient.email),
            subject: renderedSubject,
            text: renderedBody,
            html: buildHtmlFromText(renderedBody),
            attachments,
          });

          recipient.status = 'sent';
          recipient.sentAt = new Date();
          recipient.messageId = info.messageId || '';
          recipient.error = '';
          console.log(
            `[mailer] SENT campaign=${id} to=${recipient.email} subject="${renderedSubject}" messageId=${recipient.messageId || 'n/a'} smtp=${smtpConfig.host}:${smtpConfig.port} (${recipient.sentAt.toISOString()})`
          );
        }

        // Update matching saved contact's send metadata if it exists
        await Contact.findOneAndUpdate(
          { email: recipient.email },
          { $set: { lastSentAt: new Date() }, $inc: { sendCount: 1 } }
        );
      } catch (err) {
        recipient.status = 'failed';
        recipient.error = stripHeaderControlChars(err?.message || 'Failed to send email').slice(
          0,
          250
        );
        console.error(
          `[mailer] FAILED campaign=${id} to=${recipient.email} code=${err?.code || 'n/a'} smtp=${smtpConfig.host}:${smtpConfig.port} error="${recipient.error}" (${new Date().toISOString()})`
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
      await Template.findByIdAndUpdate(campaign.templateId, { $inc: { usageCount: 1 } });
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
    if (transporter) {
      try {
        transporter.close();
      } catch {
        // ignore close error
      }
    }
    activeCampaigns.delete(id);
  }
}
