import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Template } from '../models/Template.js';
import { DEFAULT_TEMPLATES } from '../seed/templates.js';

const router = express.Router();

const templateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  category: z
    .enum(['Backend', 'Frontend', 'Full-Stack', 'Internship', 'Referral', 'Follow-Up', 'Custom'])
    .optional(),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  body: z.string().min(1, 'Body is required').max(10000),
  defaultRole: z.string().trim().max(120).optional(),
  isDefault: z.boolean().optional(),
});

router.get('/', async (req, res, next) => {
  try {
    const templates = await Template.find({
      $or: [{ isPredefined: true, ownerId: null }, { isPredefined: true, ownerId: { $exists: false } }, { ownerId: req.user._id }],
    }).sort({ isDefault: -1, isPredefined: -1, updatedAt: -1 });
    res.json(templates);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template ID' });
    }
    const template = await Template.findOne({
      _id: req.params.id,
      $or: [{ isPredefined: true, ownerId: null }, { isPredefined: true, ownerId: { $exists: false } }, { ownerId: req.user._id }],
    });
    if (!template) return res.status(404).json({ error: 'Template not found' });
    res.json(template);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const parsed = templateSchema.parse(req.body);
    if (parsed.isDefault) {
      await Template.updateMany({ ownerId: req.user._id }, { $set: { isDefault: false } });
    }
    const template = await Template.create({
      ...parsed,
      ownerId: req.user._id,
      isPredefined: false,
    });
    res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template ID' });
    }
    const existing = await Template.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Template not found' });
    if (existing.isPredefined) {
      return res.status(403).json({ error: 'Shared predefined templates cannot be edited. Create your own copy instead.' });
    }
    if (!existing.ownerId || String(existing.ownerId) !== String(req.user._id)) {
      return res.status(404).json({ error: 'Template not found' });
    }

    const parsed = templateSchema.partial().parse(req.body);
    if (parsed.isDefault) {
      await Template.updateMany(
        { ownerId: req.user._id, _id: { $ne: req.params.id } },
        { $set: { isDefault: false } }
      );
    }
    const template = await Template.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.user._id },
      { $set: parsed },
      { returnDocument: 'after', runValidators: true }
    );
    res.json(template);
  } catch (err) {
    next(err);
  }
});

router.post('/reset-defaults', async (req, res, next) => {
  try {
    for (const tpl of DEFAULT_TEMPLATES) {
      await Template.findOneAndUpdate(
        { name: tpl.name, isPredefined: true },
        { $set: { ...tpl, ownerId: null } },
        { upsert: true, returnDocument: 'after' }
      );
    }
    const templates = await Template.find({
      $or: [{ isPredefined: true, ownerId: null }, { isPredefined: true, ownerId: { $exists: false } }, { ownerId: req.user._id }],
    }).sort({ isDefault: -1, isPredefined: -1, updatedAt: -1 });
    res.json(templates);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template ID' });
    }
    const existing = await Template.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Template not found' });
    if (existing.isPredefined) {
      return res.status(403).json({ error: 'Shared predefined templates cannot be deleted.' });
    }
    if (!existing.ownerId || String(existing.ownerId) !== String(req.user._id)) {
      return res.status(404).json({ error: 'Template not found' });
    }
    await Template.findOneAndDelete({ _id: req.params.id, ownerId: req.user._id });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
