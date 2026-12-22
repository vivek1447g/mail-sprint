import mongoose from 'mongoose';
import { seedDefaultTemplates } from '../seed/templates.js';

export async function connectDB() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/auto_mailer';
  mongoose.set('strictQuery', true);

  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);

  await seedDefaultTemplates();
}
