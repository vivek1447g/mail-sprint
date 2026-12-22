import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    singletonKey: { type: String, unique: true, default: 'default' },
    profile: {
      fullName: { type: String, default: '', trim: true },
      email: { type: String, default: '', trim: true },
      phone: { type: String, default: '', trim: true },
      linkedin: { type: String, default: '', trim: true },
      github: { type: String, default: '', trim: true },
      portfolio: { type: String, default: '', trim: true },
      experienceSummary: { type: String, default: '', trim: true },
    },
    smtp: {
      provider: {
        type: String,
        enum: ['gmail', 'outlook', 'custom'],
        default: 'gmail',
      },
      host: { type: String, default: 'smtp.gmail.com', trim: true },
      port: { type: Number, default: 465 },
      secure: { type: Boolean, default: true },
      user: { type: String, default: '', trim: true },
      encryptedPass: { type: String, default: '' },
      fromName: { type: String, default: '', trim: true },
      fromEmail: { type: String, default: '', trim: true },
    },
    sending: {
      dryRunMode: { type: Boolean, default: true },
      delayMs: { type: Number, default: 1200, min: 0, max: 15000 },
      signature: { type: String, default: '' },
    },
  },
  { timestamps: true }
);

export const Settings = mongoose.model('Settings', settingsSchema);
