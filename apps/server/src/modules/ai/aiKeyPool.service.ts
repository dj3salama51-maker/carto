import crypto from 'node:crypto';
import type { AIApiKeyRecord, AIProviderType } from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';

export interface AIKeyRow {
  id: string;
  label: string;
  provider: AIProviderType;
  api_key: string;
  model: string;
  is_active: number;
  priority: number;
  request_count: number;
  error_count: number;
  last_used_at: string | null;
  last_error: string | null;
  cooldown_until: string | null;
  created_at: string;
}

const DEFAULT_MODELS: Record<AIProviderType, string> = {
  gemini: 'gemini-3.6-flash',
  groq: 'llama-3.3-70b-versatile',
  openai: 'gpt-4o-mini',
};

export function maskApiKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function mapKeyRow(row: AIKeyRow): AIApiKeyRecord {
  return {
    id: row.id,
    label: row.label,
    provider: row.provider,
    maskedKey: maskApiKey(row.api_key),
    model: row.model,
    isActive: row.is_active === 1,
    priority: row.priority,
    requestCount: row.request_count,
    errorCount: row.error_count,
    lastUsedAt: row.last_used_at,
    lastError: row.last_error,
    cooldownUntil: row.cooldown_until,
    createdAt: row.created_at,
  };
}

export class AIKeyPoolService {
  constructor(private readonly db: CartoDb) {}

  listKeys(): AIApiKeyRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM ai_api_keys ORDER BY priority ASC, created_at ASC')
      .all() as unknown as AIKeyRow[];
    return rows.map(mapKeyRow);
  }

  getKeyByIdRaw(id: string): AIKeyRow | null {
    const row = this.db
      .prepare('SELECT * FROM ai_api_keys WHERE id = ?')
      .get(id) as AIKeyRow | undefined;
    return row ?? null;
  }

  addKey(input: {
    label: string;
    provider: AIProviderType;
    apiKey: string;
    model?: string;
    priority?: number;
    isActive?: boolean;
  }): AIApiKeyRecord {
    const id = `aikey-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const model = (input.model ?? '').trim() || DEFAULT_MODELS[input.provider];

    this.db
      .prepare(`
        INSERT INTO ai_api_keys (
          id, label, provider, api_key, model, is_active, priority,
          request_count, error_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
      `)
      .run(
        id,
        input.label.trim(),
        input.provider,
        input.apiKey.trim(),
        model,
        input.isActive === false ? 0 : 1,
        input.priority ?? 1,
        now
      );

    return mapKeyRow(this.getKeyByIdRaw(id)!);
  }

  updateKey(
    id: string,
    patch: Partial<{
      label: string;
      model: string;
      isActive: boolean;
      priority: number;
      clearCooldown: boolean;
    }>
  ): AIApiKeyRecord | null {
    const existing = this.getKeyByIdRaw(id);
    if (!existing) return null;

    this.db
      .prepare(`
        UPDATE ai_api_keys
        SET label = ?, model = ?, is_active = ?, priority = ?,
            cooldown_until = ?
        WHERE id = ?
      `)
      .run(
        patch.label?.trim() ?? existing.label,
        patch.model?.trim() ?? existing.model,
        patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.is_active,
        patch.priority ?? existing.priority,
        patch.clearCooldown ? null : existing.cooldown_until,
        id
      );

    return mapKeyRow(this.getKeyByIdRaw(id)!);
  }

  deleteKey(id: string): boolean {
    const res = this.db.prepare('DELETE FROM ai_api_keys WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  /**
   * Returns active, non-cooled-down keys ordered by priority then least request_count
   * (round-robin load balancing across multiple Gemini, Groq, and OpenAI API keys).
   */
  getOrderedHealthyKeys(): AIKeyRow[] {
    const now = new Date().toISOString();
    return this.db
      .prepare(`
        SELECT * FROM ai_api_keys
        WHERE is_active = 1
          AND (cooldown_until IS NULL OR cooldown_until <= ?)
        ORDER BY priority ASC, request_count ASC, COALESCE(last_used_at, '') ASC
      `)
      .all(now) as unknown as AIKeyRow[];
  }

  recordSuccess(id: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE ai_api_keys
        SET request_count = request_count + 1,
            last_used_at = ?,
            last_error = NULL,
            cooldown_until = NULL
        WHERE id = ?
      `)
      .run(now, id);
  }

  recordFailure(id: string, errorMessage: string, isRateLimit: boolean): void {
    const cooldownMs = isRateLimit ? 60_000 : 30_000;
    const cooldownUntil = new Date(Date.now() + cooldownMs).toISOString();
    this.db
      .prepare(`
        UPDATE ai_api_keys
        SET error_count = error_count + 1,
            last_error = ?,
            cooldown_until = ?
        WHERE id = ?
      `)
      .run(errorMessage.slice(0, 200), cooldownUntil, id);
  }
}
