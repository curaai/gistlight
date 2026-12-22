import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { listModels, stream } from '../extension/lib/llm.js';

/** Runs `use` against a server that answers every request with `reply(request, body)`. */
async function withServer(reply, use) {
  const seen = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    seen.push({ url: request.url, headers: request.headers, body: body && JSON.parse(body) });
    const { status = 200, chunks } = reply(request);
    response.writeHead(status);
    for (const chunk of chunks) {
      response.write(chunk);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await use(`http://127.0.0.1:${server.address().port}/v1`, seen);
  } finally {
    server.close();
  }
}
const ask = { system: 'sys', source: 'SRC', turns: [{ role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }] };

test('streams from an OpenAI-compatible API, even when chunks split lines', async () => {
  const chunks = ['data: {"choices":[{"delta":{"content":"안', '녕"}}]}\n\ndata: {"choices":[{"delta":{"content":"!"},"finish_reason":"length"}]}\n\n', 'data: [DONE]\n\n'];
  await withServer(() => ({ chunks }), async (base, seen) => {
    const progress = [];
    const result = await stream({ provider: 'openai', base, key: 'k', model: 'm' }, { ...ask, onText: (text) => progress.push(text) });
    assert.deepEqual(result, { text: '안녕!', truncated: true });
    assert.deepEqual(progress, ['안녕', '안녕!']);
    assert.equal(seen[0].url, '/v1/chat/completions');
    assert.equal(seen[0].headers.authorization, 'Bearer k');
    assert.deepEqual(seen[0].body.messages.map((message) => message.content), ['sys', 'SRC\n\nQ1', 'A1', 'Q2']);
  });
});

test('streams from Claude and caches the source', async () => {
  const event = (data) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
  const chunks = [
    event({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hidden' } }),
    event({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } }),
    event({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
  ];
  await withServer(() => ({ chunks }), async (base, seen) => {
    const result = await stream({ provider: 'anthropic', base, key: 'k', model: 'm' }, ask);
    assert.deepEqual(result, { text: 'hi', truncated: false });
    const [{ url, headers, body }] = seen;
    assert.equal(url, '/v1/messages');
    assert.equal(headers['x-api-key'], 'k');
    assert.equal(body.system, 'sys');
    assert.deepEqual(body.messages[0].content[0], { type: 'text', text: 'SRC', cache_control: { type: 'ephemeral' } });
    assert.equal(body.messages.length, 3);
  });
});

test('streams from a ChatGPT plan with a fresh token', async () => {
  const event = (data) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
  const delta = event({ type: 'response.output_text.delta', delta: 'hi' });
  const run = async (chunks, status, forget) => {
    let result;
    let request;
    await withServer(() => ({ chunks, status }), async (base, seen) => {
      result = stream({ provider: 'chatgpt', base, model: 'm', token: async () => 'fresh', forget }, ask);
      await result.catch(() => {});
      request = seen[0];
    });
    return { result, request };
  };

  const { result, request } = await run([event({ type: 'response.created', response: { error: null } }), delta, event({ type: 'response.completed', response: { error: null } })]);
  assert.deepEqual(await result, { text: 'hi', truncated: false });
  assert.equal(request.url, '/v1/responses');
  assert.equal(request.headers.authorization, 'Bearer fresh');
  assert.deepEqual(request.body, {
    model: 'm',
    stream: true,
    store: false,
    instructions: 'sys',
    input: [{ role: 'user', content: 'SRC\n\nQ1' }, { role: 'assistant', content: 'A1' }, { role: 'user', content: 'Q2' }],
  });

  const cut = await run([delta, event({ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } })]);
  assert.equal((await cut.result).truncated, true);
  const limit = await run([delta, event({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } } })]);
  await assert.rejects(limit.result, { code: 'subscription_sharing_usage_limit_exceeded' });
  await assert.rejects((await run([delta])).result, /ended early/);
  let forgotten = false;
  await assert.rejects((await run(['{"detail":"no identity"}'], 401, () => (forgotten = true))).result, /401 no identity/);
  assert.equal(forgotten, true);
});

test('reports errors, refusals and empty replies', async () => {
  const run = (chunks, status) => {
    let result;
    return withServer(() => ({ chunks, status }), async (base) => {
      result = stream({ provider: 'custom', base, model: 'm' }, ask);
      await result.catch(() => {});
    }).then(() => result);
  };
  await assert.rejects(run(['{"error":{"message":"bad key"}}'], 401), /401 bad key/);
  await assert.rejects(run(['data: {"error":{"message":"overloaded"}}\n\n']), /overloaded/);
  await assert.rejects(run(['data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n']), /declined/);
  await assert.rejects(run(['data: [DONE]\n\n']), /empty/);
});

test('lists models', async () => {
  await withServer(() => ({ chunks: ['{"data":[{"id":"a"},{"id":"b"}]}'] }), async (base, seen) => {
    assert.deepEqual(await listModels({ provider: 'ollama', base: base + '/' }), ['a', 'b']);
    assert.equal(seen[0].url, '/v1/models');
    assert.equal(seen[0].headers.authorization, undefined);
  });
});
