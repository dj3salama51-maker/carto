import type {
  AIChatResponse,
  AIProviderType,
  Coordinates,
  LanguageCode,
  Product,
  Store,
  UserPreferences,
} from '@carto/shared';

export interface AIContext {
  message: string;
  lang: LanguageCode;
  coords?: Coordinates;
  preferences: UserPreferences;
  stores: Store[];
  products: Product[];
  runtimeCredentials?: {
    apiKey: string;
    model: string;
  };
}

export interface AIProvider {
  readonly name: 'local' | AIProviderType;
  assistOrder(ctx: AIContext): Promise<AIChatResponse>;
}

export class AIProviderError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly isRateLimit: boolean
  ) {
    super(message);
  }
}

export function extractUpstreamAIError(
  providerLabel: string,
  status: number,
  rawBody: string
): string {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    return `${providerLabel} HTTP ${status}`;
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string; status?: string };
      message?: string;
    };
    const msg = parsed.error?.message || parsed.message;
    const code = parsed.error?.code || parsed.error?.status;
    if (msg) {
      return code
        ? `${providerLabel} HTTP ${status} (${code}): ${msg}`
        : `${providerLabel} HTTP ${status}: ${msg}`;
    }
  } catch {
    // non-JSON fallback
  }
  return `${providerLabel} HTTP ${status}: ${trimmed.slice(0, 160)}`;
}
