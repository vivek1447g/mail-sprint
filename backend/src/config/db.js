import dns from 'node:dns';
import mongoose from 'mongoose';
import { seedDefaultTemplates } from '../seed/templates.js';
import { User } from '../models/User.js';
import { Contact } from '../models/Contact.js';
import { Campaign } from '../models/Campaign.js';
import { Resume } from '../models/Resume.js';
import { Settings } from '../models/Settings.js';
import { Template } from '../models/Template.js';

/**
 * One-time, idempotent migration from single-tenant to per-user ownership:
 * - Assigns legacy unowned contacts, campaigns, resumes, custom templates, and 'default' settings
 *   to the first owner account (keeping shared predefined templates owned by null).
 * - Replaces Contact's legacy global unique `email_1` index with per-user `{ ownerId, email }`.
 */
async function migrateLegacyDataToOwner() {
  try {
    // Replace old global unique index on Contact.email if present
    const contactIndexes = await Contact.collection.indexes().catch(() => []);
    const hasLegacyEmailIdx = contactIndexes.some(
      (idx) => idx.name === 'email_1' && idx.unique
    );
    if (hasLegacyEmailIdx) {
      await Contact.collection.dropIndex('email_1');
      console.log('[migration] Dropped legacy global Contact email_1 unique index.');
    }

    const owner =
      (await User.findOne({ role: 'owner' }).sort({ createdAt: 1 })) ||
      (await User.findOne().sort({ createdAt: 1 }));

    if (owner) {
      const missingOwnerFilter = {
        $or: [{ ownerId: { $exists: false } }, { ownerId: null }],
      };

      const [contactRes, campaignRes, resumeRes, templateRes] = await Promise.all([
        Contact.updateMany(missingOwnerFilter, { $set: { ownerId: owner._id } }),
        Campaign.updateMany(missingOwnerFilter, { $set: { ownerId: owner._id } }),
        Resume.updateMany(missingOwnerFilter, { $set: { ownerId: owner._id } }),
        Template.updateMany(
          { isPredefined: { $ne: true }, ...missingOwnerFilter },
          { $set: { ownerId: owner._id } }
        ),
      ]);

      // Migrate legacy singletonKey='default' settings doc to the owner if owner doesn't have one yet
      const ownerKey = String(owner._id);
      const legacySettings = await Settings.findOne({ singletonKey: 'default' });
      const ownerSettings = await Settings.findOne({ singletonKey: ownerKey });
      if (legacySettings && !ownerSettings) {
        legacySettings.singletonKey = ownerKey;
        legacySettings.ownerId = owner._id;
        await legacySettings.save();
        console.log(`[migration] Assigned legacy settings to owner ${owner.email}.`);
      }

      const migratedCount =
        (contactRes.modifiedCount || 0) +
        (campaignRes.modifiedCount || 0) +
        (resumeRes.modifiedCount || 0) +
        (templateRes.modifiedCount || 0);
      if (migratedCount > 0) {
        console.log(
          `[migration] Assigned ${migratedCount} legacy record(s) to owner ${owner.email}.`
        );
      }
    }

    await Contact.syncIndexes();
  } catch (err) {
    console.warn('[migration] Warning during multi-user migration:', err?.message || err);
  }
}

export async function connectDB() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/auto_mailer';
  mongoose.set('strictQuery', true);

  // On Windows, Node's c-ares resolver sometimes defaults to 127.0.0.1, causing
  // mongodb+srv:// lookups to fail with querySrv ECONNREFUSED.
  if (uri.startsWith('mongodb+srv://')) {
    const servers = dns.getServers();
    const onlyLoopback =
      servers.length === 0 || servers.every((s) => s === '127.0.0.1' || s === '::1');
    if (onlyLoopback) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
    }
  }

  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);

  await seedDefaultTemplates();
  await migrateLegacyDataToOwner();
}
