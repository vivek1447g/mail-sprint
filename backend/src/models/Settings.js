import mongoose from 'mongoose';

const settingsSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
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
    gmail: {
      user: { type: String, default: '', trim: true },
      clientId: { type: String, default: '', trim: true },
      encryptedClientSecret: { type: String, default: '' },
      encryptedRefreshToken: { type: String, default: '' },
      redirectUri: { type: String, default: '', trim: true },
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
