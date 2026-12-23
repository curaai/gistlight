/** Shared state: the saved settings and the active LLM connection. */
export const ctx = { settings: null, connection: null };
export const t = (ko, en) => (ctx.settings.ui === 'ko' ? ko : en);
/** Address of the published share/index.html. Empty until then; what needs it stays hidden. */
export const VIEWER = '';
export const EMAIL = 'gistlight.help@gmail.com';
/** Opens the user's mail app with the questions of a bug report filled in. Nothing is sent until they send it. */
export const feedbackUrl = () => {
  const subject = `[Gistlight ${chrome.runtime.getManifest().version}] `;
  const body = t(
    '무엇이 잘못됐나요? (오류 메시지 그대로)\n\n\n다시 일어나게 하는 순서\n\n\n영상이나 페이지 주소 (공개된 것만)\n\n\nLLM 서비스와 모델, 브라우저, 운영체제\n\n\nAPI 키나 개인 문서 내용은 적지 마세요.',
    'What went wrong? (exact error message)\n\n\nSteps to reproduce\n\n\nVideo or page URL (public only)\n\n\nLLM service and model, browser, OS\n\n\nDo not include API keys or private documents.');
  return `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`;
};
