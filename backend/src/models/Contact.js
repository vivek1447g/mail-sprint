import mongoose from 'mongoose';

const contactSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    name: { type: String, default: '', trim: true, maxlength: 120 },
    company: { type: String, default: '', trim: true, maxlength: 120 },
    role: { type: String, default: '', trim: true, maxlength: 120 },
    group: { type: String, default: 'General', trim: true, maxlength: 60 },
    customNote: { type: String, default: '', trim: true, maxlength: 500 },
    lastSentAt: { type: Date, default: null },
    sendCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

contactSchema.index({ group: 1 });

export const Contact = mongoose.model('Contact', contactSchema);
