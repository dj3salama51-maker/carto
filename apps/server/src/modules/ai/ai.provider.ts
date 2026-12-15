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
