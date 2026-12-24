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

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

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

function hasValidMagicBytes(filePath, ext) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    if (bytesRead < 4) return false;

    if (ext === '.pdf') {
      // PDF files begin with "%PDF-"
      return buf.subarray(0, 4).toString('ascii') === '%PDF';
    }
    if (ext === '.docx') {
      // DOCX (ZIP archive) begins with PK\x03\x04
      return buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    }
    if (ext === '.doc') {
      // DOC (OLE Compound File) begins with D0 CF 11 E0 A1 B1 1A E1
      return (
        buf[0] === 0xd0 &&
        buf[1] === 0xcf &&
        buf[2] === 0x11 &&
        buf[3] === 0xe0
      );
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.pdf';
    const safeName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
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

router.get('/', async (req, res, next) => {
  try {
    const resumes = await Resume.find({ ownerId: req.user._id }).sort({ isDefault: -1, createdAt: -1 });
    res.json(resumes);
  } catch (err) {
    next(err);
  }
});

router.post('/', uploadLimiter, upload.single('file'), async (req, res, next) => {
  const uploadedPath = req.file ? path.resolve(UPLOADS_DIR, path.basename(req.file.filename)) : '';
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a PDF or DOCX file to upload.' });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!hasValidMagicBytes(uploadedPath, ext)) {
      removeFileQuietly(uploadedPath);
      return res.status(400).json({
        error: 'Uploaded file contents do not match a valid PDF, DOC, or DOCX document.',
      });
    }

    const safeOriginalName = sanitizeFilename(req.file.originalname);
    const existingCount = await Resume.countDocuments({ ownerId: req.user._id });
    const isDefault = req.body.isDefault === 'true' || existingCount === 0;
    if (isDefault) {
      await Resume.updateMany({ ownerId: req.user._id }, { $set: { isDefault: false } });
    }

    const resume = await Resume.create({
      ownerId: req.user._id,
      originalName: safeOriginalName,
      storedName: path.basename(req.file.filename),
      mimeType: req.file.mimetype || 'application/octet-stream',
      size: req.file.size,
      label: stripHeaderControlChars(
        String(req.body.label || safeOriginalName.replace(/\.[^.]+$/, ''))
      ).slice(0, 100),
      isDefault,
    });

    res.status(201).json(resume);
  } catch (err) {
    removeFileQuietly(uploadedPath);
    next(err);
  }
});

router.put('/:id/default', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }
    const resume = await Resume.findOne({ _id: req.params.id, ownerId: req.user._id });
    if (!resume) return res.status(404).json({ error: 'Resume not found' });

    await Resume.updateMany({ ownerId: req.user._id }, { $set: { isDefault: false } });
    resume.isDefault = true;
    await resume.save();
    res.json(resume);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/download', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid resume ID' });
    }
    const resume = await Resume.findOne({ _id: req.params.id, ownerId: req.user._id });
    if (!resume) return res.status(404).json({ error: 'Resume not found' });

    const safeStored = path.basename(resume.storedName);
    const filePath = path.resolve(UPLOADS_DIR, safeStored);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Resume file is missing on disk.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(filePath, sanitizeFilename(resume.originalName));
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
