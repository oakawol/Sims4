const esc = (value: string) => value.replace(/[&<>\"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface AiModelRoute { feature: string; detail: string; models: string[]; }

export const AI_MODEL_ROUTES: AiModelRoute[] = [
  { feature: 'DilSe chat', detail: 'Deep roleplay replies', models: ['Cloudflare · Llama 3.3 70B Fast', 'Cloudflare · Llama 3.1 8B Fast', 'Gemini 3.5 Flash Lite', 'Gemini 3.1 Flash Lite', 'Z AI · GLM-4.7 Flash'] },
  { feature: 'Phone messages', detail: 'NPC messages and calls', models: ['Cloudflare · Llama 3.3 70B Fast', 'Cloudflare · Llama 3.1 8B Fast', 'Gemini 3.5 Flash Lite', 'Gemini 3.1 Flash Lite', 'Z AI · GLM-4.7 Flash'] },
  { feature: 'In-person chat', detail: 'Saamne khade hokar baat', models: ['Gemini 3.5 Flash Lite', 'Gemini 3.1 Flash Lite', 'Z AI · GLM-4.7 Flash'] },
  { feature: 'Manager mail', detail: 'Boss email and work review', models: ['Kilo Auto', 'Z AI · GLM-4.7 Flash', 'Gemini 3.5 Flash Lite'] },
  { feature: 'NPC ambient life', detail: 'NPC-to-NPC talk, thinking and social plans', models: ['Kilo Auto'] },
  { feature: 'Town news', detail: 'Indore Post khabar and afwah', models: ['Kilo Auto'] },
  { feature: 'Town decisions', detail: 'Community Aid, gang market and venue reviews', models: ['Kilo Auto'] },
  { feature: 'Election manifesto', detail: 'BJP and Congress slogans and rates', models: ['Kilo Auto'] },
  { feature: 'DilSe profiles', detail: 'NPC bios and profile prompts', models: ['Kilo Auto'] },
  { feature: 'IndoreGram posts', detail: 'Captions, comments and pixel-art', models: ['Kilo Auto'] },
  { feature: 'IndoreGram view photos', detail: 'Real-looking NPC scenery photos', models: ['Gemini 3.1 Flash Lite Image', 'Gemini 3.1 Flash Image', 'Gemini 2.5 Flash Image'] },
  { feature: 'Play Store reviews', detail: 'App ratings and reviews refresh', models: ['Z AI · GLM-4.7 Flash'] },
];

/**
 * AI model routing directory, iOS grouped-list style: one row per feature
 * with its models as ordered pills (1 = tried first). Content only — which
 * model is used for what, in order. No status, usage or other telemetry.
 */
export function aiSettingsHtml(): string {
  const rows = AI_MODEL_ROUTES.map(route => `<li class="ai-route-row ios-row">
    <div class="ai-route-copy ios-row-copy"><strong>${esc(route.feature)}</strong><small>${esc(route.detail)}</small>
    <ol class="ai-route-models">${route.models.map((model, index) => `<li class="ai-model-pill${index === 0 ? ' ai-model-first' : ''}"><span class="ai-model-order" aria-hidden="true">${index + 1}</span>${esc(model)}</li>`).join('')}</ol></div>
  </li>`).join('');
  return `<section class="ios-group ai-models-group"><div class="section-heading ios-group-title"><h3>AI models</h3><span>Kaunsa model, kis kaam ke liye</span></div>
  <div class="settings-card ai-models-card ios-group-card">
    <p class="ai-models-note ios-footnote">Har feature ke models order me likhe hain — pehla model pehle try hota hai, phir uske baad wala.</p>
    <ul class="ai-route-list">${rows}</ul>
  </div></section>`;
}
