import { describe, expect, it } from 'vitest';
import { AI_MODEL_ROUTES, aiSettingsHtml } from '../client/ai-settings';

describe('Settings AI model list', () => {
  it('maps each feature to its models in order', () => {
    const byFeature = Object.fromEntries(AI_MODEL_ROUTES.map(r => [r.feature, r.models]));
    expect(byFeature['DilSe chat'][0]).toContain('Llama 3.3 70B');
    expect(byFeature['Phone messages'][0]).toContain('Cloudflare');
    expect(byFeature['In-person chat']).toEqual(['Gemini 3.5 Flash Lite', 'Gemini 3.1 Flash Lite', 'Z AI · GLM-4.7 Flash']);
    expect(byFeature['Manager mail'][0]).toBe('Kilo Auto');
    expect(byFeature['Play Store reviews'][0]).toContain('Z AI');
  });

  it('renders a clean list with no status, usage or secret text', () => {
    const html = aiSettingsHtml();
    expect(html).toContain('AI models');
    expect(html).toContain('DilSe chat');
    expect(html).not.toMatch(/neuron|latency|configured|api[_ ]?key|token|quota/i);
  });
});
