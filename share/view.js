// Shows the content carried after '#' in the address. Browsers never send that part to a server.
import { h, fill } from '../extension/lib/dom.js';
import { CSS, decode, render } from '../extension/lib/page.js';

const korean = navigator.language.startsWith('ko');
const t = (ko, en) => (korean ? ko : en);
const main = document.getElementById('main');
document.documentElement.lang = korean ? 'ko' : 'en';

// A constructed stylesheet needs no inline styles, so the page's policy can stay closed.
const sheet = new CSSStyleSheet();
sheet.replaceSync(CSS);
document.adoptedStyleSheets = [sheet];

async function show() {
  try {
    const page = await decode(location.hash.slice(1));
    document.title = page.title;
    fill(main, render(page, { key: t('핵심 요약', 'Key points'), script: t('스크립트', 'Script'), contents: t('목차', 'Contents') }),
      h('p', { class: 'meta' }, t('LiveWiki Alter에서 공유한 페이지입니다. 내용은 링크 안에 들어 있습니다.', 'Shared with LiveWiki Alter. The content is inside the link.')));
  } catch (error) {
    fill(main, h('p', { role: 'alert' }, error.code === 'large'
      ? t('내용이 너무 커서 열지 않았습니다.', 'This content is too large to open.')
      : t('링크가 잘렸거나 잘못되었습니다. 링크 전체를 다시 복사해 주세요.', 'This link is broken or cut off. Copy the whole link again.')));
  }
}

// The table of contents scrolls; following it as an address would replace the content in the link.
main.addEventListener('click', (event) => {
  const anchor = event.target.closest('a[href^="#"]');
  if (!anchor) return;
  event.preventDefault();
  document.getElementById(anchor.getAttribute('href').slice(1))?.scrollIntoView();
});
addEventListener('hashchange', show);
show();
