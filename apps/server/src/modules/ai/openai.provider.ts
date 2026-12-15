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

export class OpenAIProvider implements AIProvider {
  readonly name = 'openai' as const;
  private readonly fallback = new LocalSmartAIProvider();

  async assistOrder(ctx: AIContext): Promise<AIChatResponse> {
    const apiKey = (ctx.runtimeCredentials?.apiKey || config.openaiApiKey).trim();
    const model = (ctx.runtimeCredentials?.model || config.openaiModel).trim();

    if (!apiKey) {
      if (ctx.runtimeCredentials) {
        throw new AIProviderError('OpenAI API key missing', 400, false);
      }
      return this.fallback.assistOrder(ctx);
    }

    const baseline = await this.fallback.assistOrder(ctx);
    const prompt = buildGroundedAIPrompt(ctx, baseline);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          {
            role: 'system',
            content: 'You are Carto AI Robot. Always respond strictly in valid JSON matching the requested schema.',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new AIProviderError(
        extractUpstreamAIError('OpenAI', response.status, errText),
        response.status,
        response.status === 429
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content?.trim() ?? '';
    return applyStructuredLLMOutput(rawText, 'openai', ctx, baseline);
  }
}
