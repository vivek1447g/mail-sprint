import mongoose from 'mongoose';

const resumeSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, unique: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    label: { type: String, default: '', trim: true, maxlength: 100 },
    isDefault: { type: Boolean, default: false },
    fileData: { type: Buffer, default: null, select: false },
  },
  { timestamps: true }
);

export const Resume = mongoose.model('Resume', resumeSchema);
