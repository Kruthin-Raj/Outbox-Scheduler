import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { log } from './logger.js';

export async function connectMongo(): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  log.info(`MongoDB connected (${mongoose.connection.name})`);
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}
