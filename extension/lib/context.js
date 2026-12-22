/** Shared state: the saved settings and the active LLM connection. */
export const ctx = { settings: null, connection: null };
export const t = (ko, en) => (ctx.settings.ui === 'ko' ? ko : en);
