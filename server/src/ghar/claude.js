// Optional helper. Without a key, menu reading uses OCR and review summaries use word counts.
const key = () => process.env.ANTHROPIC_API_KEY || process.env.MENU_VISION_API_KEY || '';
const hasClaude = () => Boolean(key());

async function askClaude(content, { maxTokens = 1000, timeoutMs = 30000 } = {}) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key(), 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.CLAUDE_MODEL || 'claude-haiku-5-5', max_tokens: maxTokens, messages: [{ role: 'user', content }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Claude API answered ${res.status}`);
  const body = await res.json();
  return (body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}
module.exports = { hasClaude, askClaude };
