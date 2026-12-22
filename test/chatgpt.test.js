import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash, sign } from 'node:crypto';
import test from 'node:test';

const area = () => {
  let data = {};
  return {
    get: async (key) => (key === null ? { ...data } : { [key]: data[key] }),
    set: async (values) => void (data = { ...data, ...values }),
    remove: async (key) => void delete data[key],
    all: () => data,
  };
};
const event = () => {
  const listeners = new Set();
  return { addListener: (f) => listeners.add(f), removeListener: (f) => listeners.delete(f), emit: (...args) => [...listeners].forEach((f) => f(...args)) };
};
const local = area();
const session = area();
const tabs = { onUpdated: event(), onRemoved: event(), query: async () => [{ id: 1 }], remove: async () => {} };
globalThis.chrome = { i18n: { getUILanguage: () => 'en' }, storage: { local, session, onChanged: event() }, tabs };
Object.defineProperty(globalThis, 'navigator', { value: { locks: { request: (_, run) => run() } } });

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const idToken = (claims, key = privateKey) => {
  const signed = `${part({ alg: 'RS256', kid: 'k1' })}.${part(claims)}`;
  return `${signed}.${sign('sha256', Buffer.from(signed), key).toString('base64url')}`;
};

const PLAN = 'openid chatgpt.tokens.use.direct';
let asked; // parameters of the last sign-in page
let posts; // forms sent to OpenAI
let server; // what the fake OpenAI does
const reset = () => {
  asked = null;
  posts = [];
  server = { callback: {}, claims: {}, scope: PLAN, key: privateKey, token: null };
};
tabs.create = async ({ url }) => {
  asked = Object.fromEntries(new URL(url).searchParams);
  const back = new URLSearchParams({ code: 'CODE', state: asked.state, client_id: 'oaiapp_1', ...server.callback });
  setTimeout(() => (server.close ? tabs.onRemoved.emit(7) : tabs.onUpdated.emit(7, { url: `${asked.redirect_uri}?${back}` })));
  return { id: 7 };
};
globalThis.fetch = async (url, { body } = {}) => {
  if (url.endsWith('jwks.json')) return Response.json({ keys: [jwk] });
  const form = Object.fromEntries(body);
  posts.push({ url, ...form });
  if (server.token) return server.token(form);
  const claims = { iss: 'https://auth.openai.com', aud: 'oaiapp_1', sub: 'user-1', email: 'me@example.com', exp: Date.now() / 1000 + 600, nonce: asked.nonce, ...server.claims };
  return Response.json({ access_token: 'ACCESS', refresh_token: 'REFRESH', expires_in: 3600, scope: server.scope, id_token: idToken(claims, server.key) });
};

const { accessToken, signIn, signOut } = await import('../extension/lib/chatgpt.js');
const { exportBackup } = await import('../extension/lib/store.js');

test('registers, signs in and keeps tokens off the disk', async () => {
  reset();
  assert.equal(await signIn(), 'ACCESS');
  assert.equal(asked.client_id, 'dynamic_agent_client');
  assert.equal(asked.redirect_uri, 'http://127.0.0.1:1455/auth/callback');
  assert.equal(posts[0].client_id, 'oaiapp_1');
  assert.equal(createHash('sha256').update(posts[0].code_verifier).digest('base64url'), asked.code_challenge);
  assert.equal(local.all().chatgpt.client, 'oaiapp_1');
  assert.doesNotMatch(JSON.stringify(local.all()), /ACCESS|REFRESH/);
  assert.doesNotMatch(await exportBackup(), /oaiapp_1|example\.com/);
});

test('reuses the token, refreshes it when it expires, and signs in again when the session is over', async () => {
  reset();
  assert.equal(await accessToken(), 'ACCESS');
  assert.equal(posts.length, 0);

  const expire = async () => session.set({ chatgpt: { ...session.all().chatgpt, expires: 0 } });
  await expire();
  server.token = () => Response.json({ access_token: 'ACCESS2', refresh_token: 'REFRESH2', expires_in: 3600 });
  assert.equal(await accessToken(), 'ACCESS2');
  assert.deepEqual([posts[0].grant_type, posts[0].refresh_token], ['refresh_token', 'REFRESH']);
  assert.equal(session.all().chatgpt.refresh, 'REFRESH2');

  await expire();
  server.token = () => new Response('bad gateway', { status: 502 });
  await assert.rejects(accessToken(), { code: 'sign-in-failed' });
  assert.equal(session.all().chatgpt.refresh, 'REFRESH2'); // an outage does not end the session

  const host = local.all().chatgpt.host;
  server.token = (form) => {
    if (form.grant_type !== 'refresh_token') server.token = null;
    return form.grant_type === 'refresh_token' ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : fetch('token', { body: Object.entries(form) });
  };
  assert.equal(await accessToken(), 'ACCESS');
  assert.deepEqual([asked.client_id, asked.agent_name_hint, asked.login_hint, asked.ext_agent_host_id], ['oaiapp_1', undefined, 'me@example.com', host]);
});

test('rejects replies that do not belong to this sign-in', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const attempts = [
    { callback: { state: 'x' } },
    { callback: { client_id: 'oaiapp_2' } },
    { claims: { nonce: 'x' } },
    { claims: { aud: 'oaiapp_2' } },
    { claims: { iss: 'https://example.com' } },
    { claims: { exp: 1 } },
    { claims: { sub: 'user-2' } },
    { key: other },
  ];
  for (const attempt of attempts) {
    reset();
    await session.remove('chatgpt');
    Object.assign(server, attempt);
    await assert.rejects(signIn(), { code: 'sign-in-failed' }, JSON.stringify(attempt));
    assert.equal(session.all().chatgpt, undefined);
  }
});

test('handles a cancelled sign-in and a declined plan, and asks for the plan again', async () => {
  reset();
  server.close = true;
  await assert.rejects(signIn(), { code: 'sign-in-cancelled' });
  reset();
  server.scope = 'openid';
  await assert.rejects(signIn(), { code: 'plan-refused' });
  assert.equal(session.all().chatgpt, undefined);
  reset();
  await signIn();
  assert.equal(asked.prompt, 'consent');
  reset();
  await signIn();
  assert.equal(asked.prompt, undefined);
});

test('signs out at OpenAI and here, and reports when OpenAI did not confirm', async () => {
  reset();
  server.token = () => new Response('');
  assert.equal(await signOut(), true);
  assert.deepEqual([posts[0].url.split('/').pop(), posts[0].token], ['revoke', 'REFRESH']);
  assert.equal(session.all().chatgpt, undefined);
  reset();
  await signIn();
  server.token = () => new Response('', { status: 503 });
  assert.equal(await signOut(), false);
});
