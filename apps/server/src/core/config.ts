import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export type AIProviderName = 'local' | 'gemini' | 'openai';

const rawProvider = (process.env.AI_PROVIDER ?? 'local').toLowerCase();
const aiProvider: AIProviderName =
  rawProvider === 'gemini' || rawProvider === 'openai' ? rawProvider : 'local';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? 'carto-dev-secret-change-in-prod',
  dbPath: process.env.DB_PATH ?? './data/carto.db',
  aiProvider,
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  redisUrl: process.env.REDIS_URL ?? '',
  databaseUrl: process.env.DATABASE_URL ?? '',
};
