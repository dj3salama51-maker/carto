import type { AIChatResponse } from '@carto/shared';
import { config } from '../../core/config.js';
import {
  AIProviderError,
  extractUpstreamAIError,
  type AIContext,
  type AIProvider,
} from './ai.provider.js';
import { applyStructuredLLMOutput, buildGroundedAIPrompt } from './aiCatalogHelper.js';
import { LocalSmartAIProvider } from './local.provider.js';

export class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini' as const;
  private readonly fallback = new LocalSmartAIProvider();

  async assistOrder(ctx: AIContext): Promise<AIChatResponse> {
    const apiKey = (ctx.runtimeCredentials?.apiKey || config.geminiApiKey).trim();
    const model = (ctx.runtimeCredentials?.model || config.geminiModel).trim();

    if (!apiKey) {
      if (ctx.runtimeCredentials) {
        throw new AIProviderError('Gemini API key missing', 400, false);
      }
      return this.fallback.assistOrder(ctx);
    }

    const baseline = await this.fallback.assistOrder(ctx);
    const prompt = buildGroundedAIPrompt(ctx, baseline);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3 },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new AIProviderError(
        extractUpstreamAIError('Gemini', response.status, errText),
        response.status,
        response.status === 429
      );
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
    return applyStructuredLLMOutput(rawText, 'gemini', ctx, baseline);
  }
}
