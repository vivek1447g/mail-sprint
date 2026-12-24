import mongoose from 'mongoose';

const recipientLogSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, default: '' },
    company: { type: String, default: '' },
    role: { type: String, default: '' },
    customNote: { type: String, default: '' },
    renderedSubject: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'sending', 'sent', 'simulated', 'failed'],
      default: 'pending',
    },
    error: { type: String, default: '' },
    messageId: { type: String, default: '' },
    sentAt: { type: Date, default: null },
  },
  { _id: true }
);

const campaignSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Template', default: null },
    templateName: { type: String, default: 'Custom Email' },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    roleOverride: { type: String, default: '' },
    resumeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', default: null },
    resumeName: { type: String, default: '' },
    mode: { type: String, enum: ['live', 'dry-run'], default: 'live' },
    delayMs: { type: Number, default: 1200, min: 0, max: 15000 },
    status: {
      type: String,
      enum: ['queued', 'sending', 'completed', 'partial', 'failed'],
      default: 'queued',
    },
    totalCount: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    recipients: [recipientLogSchema],
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

campaignSchema.index({ createdAt: -1 });

export const Campaign = mongoose.model('Campaign', campaignSchema);
