import mongoose from 'mongoose';

const templateSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    category: {
      type: String,
      enum: ['Backend', 'Frontend', 'Full-Stack', 'Internship', 'Referral', 'Follow-Up', 'Custom'],
      default: 'Custom',
    },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 10000 },
    defaultRole: { type: String, default: '', trim: true, maxlength: 120 },
    isPredefined: { type: Boolean, default: false },
    isDefault: { type: Boolean, default: false },
    usageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Template = mongoose.model('Template', templateSchema);
