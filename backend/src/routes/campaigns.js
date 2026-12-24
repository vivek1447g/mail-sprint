import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Campaign } from '../models/Campaign.js';
import { Contact } from '../models/Contact.js';
import { Resume } from '../models/Resume.js';
import { isResumeFileAvailable } from './resumes.js';
import { Template } from '../models/Template.js';
import {
  isValidEmail,
  normalizeRecipients,
  stripHeaderControlChars,
} from '../services/emailParser.js';
import {
  getOrCreateSettings,
  isCampaignActive,
  processCampaignInBackground,
  resolveGmailConfig,
} from '../services/mailer.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

const sendLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  message: 'Too many send requests. Please wait a minute before launching another batch.',
});

const recipientSchema = z.object({
  email: z.string().trim().max(254).refine(isValidEmail, 'Invalid recipient email'),
  name: z.string().trim().max(120).optional().default(''),
  company: z.string().trim().max(120).optional().default(''),
  role: z.string().trim().max(120).optional().default(''),
  customNote: z.string().trim().max(500).optional().default(''),
});

const sendCampaignSchema = z.object({
  templateId: z.string().nullable().optional(),
  templateName: z.string().trim().max(120).optional(),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  body: z.string().min(1, 'Email body is required').max(10000),
  roleOverride: z.string().trim().max(120).optional().default(''),
  resumeId: z.string().nullable().optional(),
  mode: z.enum(['live', 'dry-run']).optional(),
  delayMs: z.number().int().min(0).max(15000).optional(),
  recipients: z.array(recipientSchema).min(1, 'Add at least one recipient email').max(200),
});

router.get('/', async (req, res, next) => {
  try {
    const campaigns = await Campaign.find({ ownerId: req.user._id }).sort({ createdAt: -1 }).limit(50);
    res.json(campaigns);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid campaign ID' });
    }
    const campaign = await Campaign.findOne({ _id: req.params.id, ownerId: req.user._id });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    res.json(campaign);
  } catch (err) {
    next(err);
  }
});

router.post('/send', sendLimiter, async (req, res, next) => {
  try {
    const parsed = sendCampaignSchema.parse(req.body);
    const recipients = normalizeRecipients(parsed.recipients);

    if (recipients.length === 0) {
      return res.status(400).json({ error: 'No valid recipient email addresses provided.' });
    }

    // Automatically save any newly added recipient emails to this user's Contacts
    const contactOps = recipients.map((r) => ({
      updateOne: {
        filter: { ownerId: req.user._id, email: r.email },
        update: {
          $setOnInsert: {
            ownerId: req.user._id,
            email: r.email,
            name: r.name || '',
            company: r.company || '',
            role: r.role || '',
            group: 'General',
            customNote: r.customNote || '',
          },
        },
        upsert: true,
      },
    }));
    if (contactOps.length > 0) {
      await Contact.bulkWrite(contactOps, { ordered: false }).catch((err) => {
        console.warn('[contacts] Auto-save on send failed:', err?.message || err);
      });
    }

    const allowEnvFallback = req.user.role === 'owner';
    const settings = await getOrCreateSettings(req.user._id);
    const gmailConfig = resolveGmailConfig(settings, { allowEnvFallback });
    const mode = parsed.mode || (settings.sending?.dryRunMode ? 'dry-run' : 'live');

    if (mode === 'live' && !gmailConfig.isConfigured) {
      return res.status(400).json({
        error:
          'Gmail API OAuth2 credentials are not configured yet. Open Settings and click "Connect with Google" (or enable Dry-Run mode).',
      });
    }

    let resumeName = '';
    let validResumeId = null;
    if (parsed.resumeId) {
      if (!mongoose.isValidObjectId(parsed.resumeId)) {
        return res.status(400).json({ error: 'Invalid resume ID' });
      }
      const resume = await Resume.findOne({ _id: parsed.resumeId, ownerId: req.user._id }).select(
        '+fileData'
      );
      if (resume) {
        if (!isResumeFileAvailable(resume)) {
          return res.status(400).json({
            error: `Resume file "${resume.originalName}" is missing. Please re-upload it in Settings (or choose "Don't attach a resume").`,
          });
        }
        validResumeId = resume._id;
        resumeName = resume.originalName;
      }
    }

    let templateName = stripHeaderControlChars(parsed.templateName || 'Custom Email');
    let validTemplateId = null;
    if (parsed.templateId) {
      if (!mongoose.isValidObjectId(parsed.templateId)) {
        return res.status(400).json({ error: 'Invalid template ID' });
      }
      const template = await Template.findOne({
        _id: parsed.templateId,
        $or: [
          { isPredefined: true, ownerId: null },
          { isPredefined: true, ownerId: { $exists: false } },
          { ownerId: req.user._id },
        ],
      });
      if (template) {
        validTemplateId = template._id;
        templateName = template.name;
      }
    }

    const campaign = await Campaign.create({
      ownerId: req.user._id,
      templateId: validTemplateId,
      templateName,
      subject: stripHeaderControlChars(parsed.subject),
      body: parsed.body,
      roleOverride: stripHeaderControlChars(parsed.roleOverride || ''),
      resumeId: validResumeId,
      resumeName,
      mode,
      delayMs:
        typeof parsed.delayMs === 'number'
          ? parsed.delayMs
          : Number(settings.sending?.delayMs ?? 1200),
      status: 'queued',
      totalCount: recipients.length,
      sentCount: 0,
      failedCount: 0,
      recipients: recipients.map((r) => ({ ...r, status: 'pending' })),
    });

    setImmediate(() => {
      processCampaignInBackground(campaign._id);
    });

    res.status(202).json(campaign);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/retry-failed', sendLimiter, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid campaign ID' });
    }
    if (isCampaignActive(req.params.id)) {
      return res.status(409).json({ error: 'This campaign is already sending.' });
    }

    const campaign = await Campaign.findOne({ _id: req.params.id, ownerId: req.user._id });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    if (campaign.status === 'queued' || campaign.status === 'sending') {
      return res.status(409).json({ error: 'This campaign is currently in progress.' });
    }

    let resetCount = 0;
    for (const r of campaign.recipients) {
      if (r.status === 'failed') {
        r.status = 'pending';
        r.error = '';
        resetCount++;
      }
    }

    if (resetCount === 0) {
      return res.status(400).json({ error: 'No failed recipients to retry.' });
    }

    const settings = await getOrCreateSettings(req.user._id);
    const gmailConfig = resolveGmailConfig(settings, { allowEnvFallback: req.user.role === 'owner' });
    if (campaign.mode === 'live' && !gmailConfig.isConfigured) {
      return res.status(400).json({
        error: 'Gmail API credentials are not configured yet. Update Settings before retrying.',
      });
    }

    campaign.status = 'queued';
    campaign.failedCount = 0;
    await campaign.save();

    setImmediate(() => {
      processCampaignInBackground(campaign._id);
    });

    res.status(202).json(campaign);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid campaign ID' });
    }
    if (isCampaignActive(req.params.id)) {
      return res.status(409).json({ error: 'Wait for this campaign to finish before deleting.' });
    }
    const campaign = await Campaign.findOneAndDelete({ _id: req.params.id, ownerId: req.user._id });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
