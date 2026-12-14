// Identify a product from a photo with the owner's own Anthropic key. Returns a guess the user must confirm.
export async function identifyImage({ mime, data }, env) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: env.VISION_MODEL || 'claude-haiku-5-5', max_tokens: 1024, output_config: { effort: 'low' }, // thinking tokens bill as output, so cap both
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data } },
        { type: 'text', text: 'Name the retail product in this photo as a shopper would search for it: brand, model, key spec. If you cannot tell, say so. Reply with JSON only: {"name": string, "confidence": "high"|"medium"|"low"}' },
      ] }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw Object.assign(new Error('Vision request failed (' + r.status + ')'), { status: 502 });
  const text = (await r.json()).content?.find((c) => c.type === 'text')?.text || '';
  const m = text.match(/\{[\s\S]*\}/);
  try { const j = JSON.parse(m[0]); if (typeof j.name === 'string' && j.name.trim()) return { name: j.name.trim().slice(0, 140), confidence: j.confidence || 'low' }; } catch { /* fall through */ }
  throw Object.assign(new Error('The model could not name the product. Type the name instead.'), { status: 422 });
}
