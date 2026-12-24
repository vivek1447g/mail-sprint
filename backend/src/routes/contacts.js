import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Contact } from '../models/Contact.js';
import {
  parseBulkEmails,
  isValidEmail,
  stripHeaderControlChars,
} from '../services/emailParser.js';

const router = express.Router();

const contactSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254)
    .refine(isValidEmail, 'Please enter a valid email address'),
  name: z.string().trim().max(120).optional().default(''),
  company: z.string().trim().max(120).optional().default(''),
  role: z.string().trim().max(120).optional().default(''),
  group: z.string().trim().max(60).optional().default('General'),
  customNote: z.string().trim().max(500).optional().default(''),
});

const bulkTextSchema = z.object({
  rawText: z.string().min(1, 'Paste at least one email address').max(100000),
  group: z.string().trim().max(60).optional().default('General'),
  company: z.string().trim().max(120).optional().default(''),
  role: z.string().trim().max(120).optional().default(''),
});

const bulkArraySchema = z.object({
  contacts: z.array(contactSchema).min(1).max(500),
});

router.get('/', async (req, res, next) => {
  try {
    const filter = { ownerId: req.user._id };
    if (typeof req.query.group === 'string' && req.query.group && req.query.group !== 'All') {
      filter.group = req.query.group.trim().slice(0, 60);
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const safeSearch = req.query.search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { email: { $regex: safeSearch, $options: 'i' } },
        { name: { $regex: safeSearch, $options: 'i' } },
        { company: { $regex: safeSearch, $options: 'i' } },
        { role: { $regex: safeSearch, $options: 'i' } },
      ];
    }

    const contacts = await Contact.find(filter).sort({ updatedAt: -1 });
    res.json(contacts);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const parsed = contactSchema.parse(req.body);
    const contact = await Contact.create({
      ownerId: req.user._id,
      email: parsed.email.toLowerCase(),
      name: stripHeaderControlChars(parsed.name),
      company: stripHeaderControlChars(parsed.company),
      role: stripHeaderControlChars(parsed.role),
      group: stripHeaderControlChars(parsed.group) || 'General',
      customNote: parsed.customNote,
    });
    res.status(201).json(contact);
  } catch (err) {
    next(err);
  }
});

router.post('/bulk-parse', async (req, res, next) => {
  try {
    const parsed = bulkTextSchema.parse(req.body);
    const extracted = parseBulkEmails(parsed.rawText);

    if (extracted.length === 0) {
      return res.status(400).json({ error: 'No valid email addresses found in the text.' });
    }

    let inserted = 0;
    let skipped = 0;
    const saved = [];

    for (const item of extracted) {
      const existing = await Contact.findOne({ ownerId: req.user._id, email: item.email });
      if (existing) {
        skipped++;
        saved.push(existing);
        continue;
      }
      const doc = await Contact.create({
        ownerId: req.user._id,
        email: item.email,
        name: stripHeaderControlChars(item.name || ''),
        company: stripHeaderControlChars(parsed.company || ''),
        role: stripHeaderControlChars(parsed.role || ''),
        group: stripHeaderControlChars(parsed.group) || 'General',
      });
      inserted++;
      saved.push(doc);
    }

    res.status(201).json({ inserted, skipped, totalFound: extracted.length, contacts: saved });
  } catch (err) {
    next(err);
  }
});

router.post('/bulk-import', async (req, res, next) => {
  try {
    const parsed = bulkArraySchema.parse(req.body);
    let inserted = 0;
    let updated = 0;

    for (const c of parsed.contacts) {
      const email = c.email.toLowerCase().trim();
      if (!isValidEmail(email)) continue;

      const existing = await Contact.findOne({ ownerId: req.user._id, email });
      if (existing) {
        if (c.name) existing.name = stripHeaderControlChars(c.name);
        if (c.company) existing.company = stripHeaderControlChars(c.company);
        if (c.role) existing.role = stripHeaderControlChars(c.role);
        if (c.group) existing.group = stripHeaderControlChars(c.group);
        if (c.customNote) existing.customNote = c.customNote;
        await existing.save();
        updated++;
      } else {
        await Contact.create({
          ownerId: req.user._id,
          email,
          name: stripHeaderControlChars(c.name || ''),
          company: stripHeaderControlChars(c.company || ''),
          role: stripHeaderControlChars(c.role || ''),
          group: stripHeaderControlChars(c.group) || 'General',
          customNote: c.customNote || '',
        });
        inserted++;
      }
    }

    res.status(201).json({ inserted, updated });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid contact ID' });
    }
    const parsed = contactSchema.partial().parse(req.body);
    if (parsed.email) parsed.email = parsed.email.toLowerCase();
    if (typeof parsed.name === 'string') parsed.name = stripHeaderControlChars(parsed.name);
    if (typeof parsed.company === 'string') parsed.company = stripHeaderControlChars(parsed.company);
    if (typeof parsed.role === 'string') parsed.role = stripHeaderControlChars(parsed.role);
    if (typeof parsed.group === 'string') parsed.group = stripHeaderControlChars(parsed.group) || 'General';

    const contact = await Contact.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.user._id },
      { $set: parsed },
      { returnDocument: 'after', runValidators: true }
    );
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    res.json(contact);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid contact ID' });
    }
    const contact = await Contact.findOneAndDelete({ _id: req.params.id, ownerId: req.user._id });
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

router.post('/bulk-delete', async (req, res, next) => {
  try {
    const schema = z.object({
      ids: z.array(z.string().refine((id) => mongoose.isValidObjectId(id), 'Invalid ID')).min(1).max(500),
    });
    const { ids } = schema.parse(req.body);
    const result = await Contact.deleteMany({ ownerId: req.user._id, _id: { $in: ids } });
    res.json({ deletedCount: result.deletedCount });
  } catch (err) {
    next(err);
  }
});

export default router;
