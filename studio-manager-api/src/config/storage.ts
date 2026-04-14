import { Client } from 'minio';
import { env } from './env';
import { logger } from './logger';

export const storage = new Client({
  endPoint: env.MINIO_ENDPOINT,
  port: env.MINIO_PORT,
  useSSL: env.MINIO_USE_SSL,
  accessKey: env.MINIO_ACCESS_KEY,
  secretKey: env.MINIO_SECRET_KEY,
});

export async function connectStorage(): Promise<void> {
  try {
    const bucketExists = await storage.bucketExists(env.MINIO_BUCKET);
    if (!bucketExists) {
      await storage.makeBucket(env.MINIO_BUCKET);
      logger.info({ bucket: env.MINIO_BUCKET }, 'MinIO bucket created');
    }
    logger.info('MinIO connected');
  } catch (err) {
    logger.warn({ err }, 'MinIO not available');
  }
}

export async function uploadFile(
  key: string,
  data: Buffer | import('node:stream').Readable,
  size: number,
  contentType = 'application/octet-stream',
): Promise<string> {
  await storage.putObject(env.MINIO_BUCKET, key, data, size, { 'Content-Type': contentType });
  return key;
}

export async function getFileUrl(key: string, expirySeconds = 3600): Promise<string> {
  return storage.presignedGetObject(env.MINIO_BUCKET, key, expirySeconds);
}

export async function deleteFile(key: string): Promise<void> {
  await storage.removeObject(env.MINIO_BUCKET, key);
}
