/** Shared state: the saved settings and the active LLM connection. */
export const ctx = { settings: null, connection: null };
export const t = (ko, en) => (ctx.settings.ui === 'ko' ? ko : en);
/** Addresses of the published repository and of share/index.html. Empty until then; what needs them stays hidden. */
export const REPO = '';
export const VIEWER = '';
