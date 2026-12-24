import mongoose from 'mongoose';

const contactSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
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

contactSchema.index({ ownerId: 1, email: 1 }, { unique: true });
contactSchema.index({ ownerId: 1, group: 1 });

export const Contact = mongoose.model('Contact', contactSchema);
