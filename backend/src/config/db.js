import dns from 'node:dns';
import mongoose from 'mongoose';
import { seedDefaultTemplates } from '../seed/templates.js';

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
}
