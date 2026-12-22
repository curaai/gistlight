// Sign in with ChatGPT: requests use the user's ChatGPT plan instead of an API key.
// Follows https://developers.openai.com/siwc/token-sharing-open-source
import * as store from './store.js';

const AUTH = 'https://auth.openai.com';
export const API = 'https://api.openai.com/v1';
export const USAGE = 'https://chatgpt.com/settings/usage';
export const ORIGINS = ['https://auth.openai.com/*', 'https://api.openai.com/*', 'http://127.0.0.1/*'];
// OpenAI accepts only this loopback address. Nothing listens there: the extension reads the address of
// the sign-in tab when it arrives, and PKCE makes the code useless to anyone else.
const CALLBACK = 'http://127.0.0.1:1455/auth/callback';
const PLAN = 'chatgpt.tokens.use.direct';

// OpenAI asks apps to keep tokens out of browser storage. `session` lives in memory only and is
// closed to web pages, so tokens never reach the disk and the user signs in again after a restart.
const memory = chrome.storage.session;
const tokens = async () => (await memory.get('chatgpt')).chatgpt;
export const signedIn = async () => !!(await tokens());
export const forget = () => memory.remove('chatgpt');

const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const decode = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
const json = (part) => JSON.parse(new TextDecoder().decode(decode(part)));
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (text) => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
const fail = (code, message = code) => Object.assign(new Error(message), { code });

const post = (path, fields) => fetch(`${AUTH}/api/accounts/oauth/${path}`, { method: 'POST', credentials: 'omit', body: new URLSearchParams(fields) });

/** Checks the signature and claims of an ID token and returns the claims. */
async function verify(token, clientId, nonce) {
  const [head, body, signature] = token.split('.');
  const { keys } = await (await fetch(`${AUTH}/.well-known/jwks.json`)).json();
  const jwk = keys.find((key) => key.kid === json(head).kid);
  if (!jwk) throw fail('sign-in-failed', 'Unknown signing key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signed = await crypto.subtle.verify(key.algorithm.name, key, decode(signature), new TextEncoder().encode(`${head}.${body}`));
  const claims = json(body);
  const valid = signed && claims.iss === AUTH && [claims.aud].flat().includes(clientId) && claims.nonce === nonce && claims.exp * 1000 > Date.now();
  if (!valid) throw fail('sign-in-failed', 'Invalid ID token');
  return claims;
}

/** Opens the sign-in tab and resolves to the parameters it comes back with. */
async function authorize(url) {
  const [opener] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { promise, resolve, reject } = Promise.withResolvers();
  const tab = await chrome.tabs.create({ url, openerTabId: opener?.id }); // Chrome returns to the opener afterwards
  const updated = (id, change) => id === tab.id && change.url?.startsWith(CALLBACK + '?') && resolve(new URL(change.url).searchParams);
  const removed = (id) => id === tab.id && reject(fail('sign-in-cancelled'));
  chrome.tabs.onUpdated.addListener(updated);
  chrome.tabs.onRemoved.addListener(removed);
  try {
    return await promise;
  } finally {
    chrome.tabs.onUpdated.removeListener(updated);
    chrome.tabs.onRemoved.removeListener(removed);
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function save(reply) {
  await memory.set({ chatgpt: { access: reply.access_token, refresh: reply.refresh_token, expires: Date.now() + reply.expires_in * 1000 } });
  return reply.access_token;
}

/** Signs in with the account used before, or registers this browser for a new one. Resolves to an access token. */
export async function signIn(another = false) {
  const saved = await store.chatgpt();
  const host = saved.host ?? 'urn:uuid:' + crypto.randomUUID();
  const account = another ? {} : saved;
  if (!saved.host) await store.saveChatgpt({ host }); // the same ID must be used even if this attempt fails
  const [state, nonce, verifier] = [random(), random(), random()];
  const back = await authorize(`${AUTH}/api/accounts/authorize?` + new URLSearchParams({
    ...(account.client ? { client_id: account.client, ...(account.email && { login_hint: account.email }) } : { client_id: 'dynamic_agent_client', agent_name_hint: 'LiveWiki Alter' }),
    ...(account.refused && { prompt: 'consent' }), // ask again after the user declined to share the plan
    ext_agent_host_id: host,
    response_type: 'code',
    redirect_uri: CALLBACK,
    scope: `openid profile email offline_access resource.invoke ${PLAN}`,
    resource: API,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: await digest(verifier),
  }));
  if (back.get('state') !== state) throw fail('sign-in-failed', 'State mismatch');
  if (back.get('error') === 'access_denied') {
    if (account.client) await store.saveChatgpt({ ...saved, refused: true });
    throw fail('plan-refused');
  }
  if (back.get('error')) throw fail('sign-in-failed', back.get('error'));
  const client = account.client ?? back.get('client_id');
  if (!client || (back.get('client_id') ?? client) !== client) throw fail('sign-in-failed', 'Wrong client');

  const response = await post('token', { grant_type: 'authorization_code', client_id: client, code: back.get('code'), code_verifier: verifier, redirect_uri: CALLBACK, resource: API });
  if (!response.ok) throw fail('sign-in-failed', `${response.status} ${(await response.text()).slice(0, 200)}`);
  const reply = await response.json();
  const { sub, email } = await verify(reply.id_token, client, nonce);
  if (account.subject && account.subject !== sub) throw fail('sign-in-failed', 'Different account');
  const refused = !reply.scope.split(' ').includes(PLAN);
  await store.saveChatgpt({ host, client, subject: sub, email, refused });
  if (refused) throw fail('plan-refused');
  return save(reply);
}

/** A valid access token. Refreshes it when it is about to expire, and signs in when there is none. */
export const accessToken = () =>
  // One at a time: a refresh token works only once.
  navigator.locks.request('chatgpt', async () => {
    const saved = await tokens();
    if (!saved) return signIn();
    if (saved.expires > Date.now() + 60_000) return saved.access;
    const response = await post('token', { grant_type: 'refresh_token', client_id: (await store.chatgpt()).client, refresh_token: saved.refresh, resource: API });
    if (response.ok) return save(await response.json());
    const reason = await response.text();
    if (!/invalid_grant|token_expired|refresh_token/.test(reason)) throw fail('sign-in-failed', `${response.status} ${reason.slice(0, 200)}`);
    await forget();
    return signIn();
  });

/** The models this account may use, in OpenAI's order: [{slug, display_name}]. */
export async function models() {
  const response = await fetch(API + '/models', { headers: { authorization: 'Bearer ' + (await accessToken()) } });
  if (!response.ok) throw fail('sign-in-failed', `${response.status} ${(await response.text()).slice(0, 200)}`);
  return (await response.json()).models.filter((model) => model.visibility === 'list');
}

/** Resolves to false when OpenAI did not confirm that the session ended. The registration stays for the next sign-in. */
export async function signOut() {
  const saved = await tokens();
  await forget();
  if (!saved) return true;
  const fields = { token: saved.refresh, token_type_hint: 'refresh_token', client_id: (await store.chatgpt()).client };
  return post('revoke', fields).then((response) => response.ok, () => false);
}
