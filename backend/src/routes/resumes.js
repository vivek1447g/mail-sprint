import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { Resume } from '../models/Resume.js';
import { UPLOADS_DIR } from '../services/mailer.js';
import { stripHeaderControlChars } from '../services/emailParser.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();

const uploadLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: 'Too many resume uploads. Please wait a minute.',
});

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'resume.pdf'));
  const clean = stripHeaderControlChars(base).replace(/["\\/:*?<>|]/g, '_');
  return clean.slice(0, 140) || 'resume.pdf';
}

function hasValidMagicBytes(buf, ext) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;

  if (ext === '.pdf') {
    return buf.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (ext === '.docx') {
    return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  }
  if (ext === '.doc') {
    return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    // Require BOTH valid extension AND allowed MIME type to block spoofed uploads
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const err = new Error('Only genuine PDF, DOC, and DOCX resume files are allowed.');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

function removeFileQuietly(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

export function isResumeFileAvailable(resumeDoc) {
  if (Buffer.isBuffer(resumeDoc?.fileData) && resumeDoc.fileData.length > 0) {
    return true;
  }
  if (resumeDoc?.storedName) {
    const safeStored = path.basename(resumeDoc.storedName);
    const filePath = path.resolve(UPLOADS_DIR, safeStored);
    return filePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(filePath);
  }
  return false;
}

function serializeResume(resumeDoc, fileAvailable) {
  const obj = typeof resumeDoc.toObject === 'function' ? resumeDoc.toObject() : { ...resumeDoc };
  delete obj.fileData;
  return {
    ...obj,
    fileAvailable,
  };
}

router.get('/', async (req, res, next) => {
  try {
    const resumes = await Resume.find({ ownerId: req.user._id })
      .select('+fileData')
      .sort({ isDefault: -1, createdAt: -1 });
    res.json(resumes.map((r) => serializeResume(r, isResumeFileAvailable(r))));
  } catch (err) {
    next(err);
  }
});

router.post('/', uploadLimiter, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please select a PDF or DOCX file to upload.' });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!hasValidMagicBytes(req.file.buffer, ext)) {
      return res.status(400).json({
        error: 'Uploaded file contents do not match a valid PDF, DOC, or DOCX document.',
      });
    }

    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.pdf';
    const storedName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    const safeOriginalName = sanitizeFilename(req.file.originalname);
    const existingCount = await Resume.countDocuments({ ownerId: req.user._id });
    const isDefault = req.body.isDefault === 'true' || existingCount === 0;
    if (isDefault) {
      await Resume.updateMany({ ownerId: req.user._id }, { $set: { isDefault: false } });
    }

    const resume = await Resume.create({
      ownerId: req.user._id,
      originalName: safeOriginalName,
      storedName,
      mimeType: req.file.mimetype || 'application/octet-stream',
      size: req.file.size,
      label: stripHeaderControlChars(
        String(req.body.label || safeOriginalName.replace(/\.[^.]+$/, ''))
      ).slice(0, 100),
      isDefault,
      fileData: req.file.buffer,
    });

    console.log(
      `[resume] UPLOADED owner=${req.user._id} file="${safeOriginalName}" bytes=${req.file.size} storage=mongodb`
    );
    res.status(201).json(serializeResume(resume, true));
  } catch (err) {
    next(err);
  }
});

router.put('/:id/default', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }
    const resume = await Resume.findOne({ _id: req.params.id, ownerId: req.user._id }).select(
      '+fileData'
    );
    if (!resume) return res.status(404).json({ error: 'Resume not found' });

    await Resume.updateMany({ ownerId: req.user._id }, { $set: { isDefault: false } });
    resume.isDefault = true;
    await resume.save();
    res.json(serializeResume(resume, isResumeFileAvailable(resume)));
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }
    const resume = await Resume.findOne({ _id: req.params.id, ownerId: req.user._id }).select(
      '+fileData'
    );
    if (!resume) return res.status(404).json({ error: 'Resume not found' });

    const filename = sanitizeFilename(resume.originalName);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (Buffer.isBuffer(resume.fileData) && resume.fileData.length > 0) {
      res.setHeader('Content-Type', resume.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(resume.fileData.length));
      return res.send(resume.fileData);
    }

    const safeStored = path.basename(resume.storedName);
    const filePath = path.resolve(UPLOADS_DIR, safeStored);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
      return res
        .status(404)
        .json({ error: 'Resume file is missing. Please re-upload it in Settings.' });
    }

    return res.download(filePath, filename);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }
    const resume = await Resume.findOneAndDelete({ _id: req.params.id, ownerId: req.user._id });
    if (!resume) return res.status(404).json({ error: 'Resume not found' });

    const safeStored = path.basename(resume.storedName);
    const filePath = path.resolve(UPLOADS_DIR, safeStored);
    if (filePath.startsWith(UPLOADS_DIR + path.sep)) {
      removeFileQuietly(filePath);
    }

    if (resume.isDefault) {
      const nextDefault = await Resume.findOne({ ownerId: req.user._id }).sort({ createdAt: -1 });
      if (nextDefault) {
        nextDefault.isDefault = true;
        await nextDefault.save();
      }
    }

    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
