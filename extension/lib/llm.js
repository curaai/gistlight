export const PROVIDERS = {
  anthropic: {
    name: 'Anthropic (Claude)',
    base: 'https://api.anthropic.com/v1',
    keys: 'https://platform.claude.com/settings/keys',
    model: 'claude-opus-5-6',
  },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  gemini: {
    name: 'Google Gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keys: 'https://aistudio.google.com/apikey',
  },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys' },
  ollama: { name: 'Ollama (local)', base: 'http://localhost:11434/v1', keyless: true },
  custom: { name: 'OpenAI-compatible', base: '', keyless: true },
};

const headers = ({ provider, key }) =>
  provider === 'anthropic'
    ? {
        'content-type': 'application/json',
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
        'x-api-key': key,
      }
    : { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) };

async function request(connection, path, init = {}) {
  const response = await fetch(connection.base.replace(/\/+$/, '') + path, { ...init, headers: headers(connection) });
  if (response.ok) return response;
  const body = await response.text();
  let message = body.slice(0, 300);
  try {
    const json = [JSON.parse(body)].flat()[0];
    message = json.error?.message ?? json.error ?? message;
  } catch {}
  throw new Error(`${response.status} ${message}`);
}

export async function listModels(connection) {
  const query = connection.provider === 'anthropic' ? '?limit=1000' : '';
  const { data } = await (await request(connection, '/models' + query)).json();
  return (data ?? []).map((model) => model.id);
}

/** Yields the JSON payload of each server-sent event. */
export async function* events(body) {
  let buffer = '';
  const parse = (line) => {
    const data = line.startsWith('data:') ? line.slice(5).trim() : '';
    return data && data !== '[DONE]' ? JSON.parse(data) : null;
  };
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) {
      const event = parse(line);
      if (event) yield event;
    }
  }
  const event = parse(buffer);
  if (event) yield event;
}

/** Reads one stream event of either API as {text, stop}. */
export function readEvent(event) {
  if (event.error) throw new Error(event.error.message ?? String(event.error));
  const choice = event.choices?.[0];
  return {
    text: (choice ? choice.delta?.content : event.delta?.type === 'text_delta' && event.delta.text) || '',
    stop: choice?.finish_reason ?? event.delta?.stop_reason ?? null,
  };
}

/**
 * Streams a reply about `source`. `turns` alternates user and assistant messages.
 * The source goes first in the first message so that providers can cache it between questions.
 */
export async function stream(connection, { system, source, turns, signal, onText }) {
  const claude = connection.provider === 'anthropic';
  const [first, ...rest] = turns;
  const body = claude
    ? {
        max_tokens: 32000,
        system,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: source, cache_control: { type: 'ephemeral' } },
              { type: 'text', text: first.content },
            ],
          },
          ...rest,
        ],
      }
    : {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `${source}\n\n${first.content}` },
          ...rest,
        ],
      };
  const response = await request(connection, claude ? '/messages' : '/chat/completions', {
    method: 'POST',
    signal,
    body: JSON.stringify({ model: connection.model, stream: true, ...body }),
  });
  let text = '';
  let stop = null;
  for await (const event of events(response.body)) {
    const part = readEvent(event);
    stop = part.stop ?? stop;
    text += part.text;
    if (part.text) onText?.(text);
  }
  if (stop === 'refusal' || stop === 'content_filter') throw new Error(`The model declined this request (${stop}).`);
  if (!text.trim()) throw new Error('The model returned an empty reply.');
  return { text, truncated: stop === 'max_tokens' || stop === 'length' };
}
