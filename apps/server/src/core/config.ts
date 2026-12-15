import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export type AIProviderName = 'local' | 'gemini' | 'groq' | 'openai';

const rawProvider = (process.env.AI_PROVIDER ?? 'local').toLowerCase();
const aiProvider: AIProviderName =
  rawProvider === 'gemini' || rawProvider === 'groq' || rawProvider === 'openai'
    ? rawProvider
    : 'local';

const railwayVolumePath = (process.env.RAILWAY_VOLUME_MOUNT_PATH ?? '').trim();

function resolveDbPath(): string {
  const envPath = (process.env.DB_PATH ?? '').trim();
  // Prefer attached Railway Persistent Volume automatically over unset or ephemeral /tmp path
  if (railwayVolumePath && (!envPath || envPath.startsWith('/tmp'))) {
    return path.join(railwayVolumePath, 'carto.db');
  }
  return envPath || './data/carto.db';
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? 'carto-dev-secret-change-in-prod',
  dbPath: resolveDbPath(),
  railwayVolumePath,
  seedDemoData: process.env.SEED_DEMO_DATA === 'true',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@carto.app',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'carto123',
  aiProvider,
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-3.6-flash',
  groqApiKey: process.env.GROQ_API_KEY ?? '',
  groqModel: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  paymobApiKey: process.env.PAYMOB_API_KEY ?? '',
  paymobIntegrationId: process.env.PAYMOB_INTEGRATION_ID ?? '',
  paymobHmacSecret: process.env.PAYMOB_HMAC_SECRET ?? '',
  instapayWebhookSecret: process.env.INSTAPAY_WEBHOOK_SECRET ?? '',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  redisUrl: process.env.REDIS_URL ?? '',
  databaseUrl:
    process.env.DATABASE_URL ||
    process.env.DATABASE_PRIVATE_URL ||
    process.env.DATABASE_PUBLIC_URL ||
    '',
};
