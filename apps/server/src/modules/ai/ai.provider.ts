import type {
  AIChatResponse,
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
}

export interface AIProvider {
  readonly name: 'local' | 'gemini' | 'openai';
  assistOrder(ctx: AIContext): Promise<AIChatResponse>;
}
