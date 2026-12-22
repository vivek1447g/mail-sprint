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
    const templates = await Template.find().sort({ isDefault: -1, isPredefined: -1, updatedAt: -1 });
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
    const template = await Template.findById(req.params.id);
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
      await Template.updateMany({}, { $set: { isDefault: false } });
    }
    const template = await Template.create({
      ...parsed,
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
    const parsed = templateSchema.partial().parse(req.body);
    if (parsed.isDefault) {
      await Template.updateMany({ _id: { $ne: req.params.id } }, { $set: { isDefault: false } });
    }
    const template = await Template.findByIdAndUpdate(
      req.params.id,
      { $set: parsed },
      { returnDocument: 'after', runValidators: true }
    );
    if (!template) return res.status(404).json({ error: 'Template not found' });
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
        { $set: tpl },
        { upsert: true, returnDocument: 'after' }
      );
    }
    const templates = await Template.find().sort({ isDefault: -1, isPredefined: -1, updatedAt: -1 });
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
    const template = await Template.findByIdAndDelete(req.params.id);
    if (!template) return res.status(404).json({ error: 'Template not found' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
