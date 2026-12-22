// Channel pages: what the user saved from a channel, and its newest videos.
import * as store from './lib/store.js';
import { fill, h, icon } from './lib/dom.js';
import { channelVideos } from './lib/youtube.js';
import { clock } from './lib/summary.js';
import { ctx, t } from './lib/context.js';

const channelUrl = (id) => 'https://www.youtube.com/channel/' + encodeURIComponent(id);

/** Rejects when the feed does not answer in time, so that no page waits on it for ever. */
const feed = (id) => Promise.race([
  channelVideos(id),
  new Promise((_, reject) => setTimeout(() => reject(new TypeError('timeout')), 10000)),
]);

const savedFrom = async (channelId, name) =>
  (await store.listItems()).filter((item) => item.type === 'youtube' && !item.archived &&
    // Items saved by an older version know the channel by its name only.
    (item.channelId ? item.channelId === channelId : name && item.channel === name));

/** A video of the channel. `item` is the saved summary, when there is one. */
function videoCard(app, video, item) {
  const date = video.published && new Date(video.published).toLocaleDateString(ctx.settings.ui, { year: 'numeric', month: 'short', day: 'numeric' });
  const views = video.views != null && new Intl.NumberFormat(ctx.settings.ui, { notation: 'compact' }).format(video.views);
  const title = video.title || app.titleOf(item);
  // Inside youtube.com the panel stays with the video on the page, so a saved one opens in a tab.
  const inTab = item && app.embed && ((event) => { event.preventDefault(); app.openTab(app.link(item)); });
  return h(item ? 'a' : 'div', { class: 'media video-card', href: item && app.link(item), onclick: inTab },
    h('span', { class: 'media-shot' }, h('img', { src: `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`, alt: '', loading: 'lazy' })),
    h('span', { class: 'media-text' },
      h('span', { class: 'media-title' }, title),
      h('small', {}, [item?.duration && clock(item.duration), date, views && t(`조회수 ${views}회`, `${views} views`)].filter(Boolean).join(' · '))),
    item
      ? h('small', { class: 'saved' }, icon('check'), t('요약 있음', 'Summarized'))
      : h('button', { type: 'button', 'aria-label': t(`요약하기: ${title}`, `Summarize: ${title}`), onclick: () => app.openYoutube(video.id) }, t('요약하기', 'Summarize')));
}
const savedCard = (app, item) => videoCard(app, { id: item.id.slice(3), title: item.title, published: item.published, views: item.views }, item);

export function channelView(channelId, app) {
  const title = h('h1', {}, t('채널', 'Channel'));
  const counts = h('p', { class: 'muted counts' });
  const saved = h('div');
  const latest = h('div', { 'aria-live': 'polite' });
  const node = h('section', { class: 'channel' },
    h('div', { class: 'channel-head' }, h('div', {}, title, counts),
      h('a', { class: 'button', href: channelUrl(channelId), target: '_blank', rel: 'noreferrer' }, icon('open'), t('YouTube에서 열기', 'Open on YouTube'))),
    saved, latest);
  let savedCount = 0;
  let newest = null;
  const count = () => {
    counts.textContent = [
      savedCount && t(`저장한 요약 ${savedCount}개`, `${savedCount} saved summaries`),
      newest != null && t(`최신 영상 ${newest}개`, `${newest} newest videos`),
    ].filter(Boolean).join(' · ');
  };
  const rows = (videos) => h('div', { class: 'video-list' }, videos);

  const drawSaved = (items) => {
    if (items[0]?.channel) title.textContent = items[0].channel;
    savedCount = items.length;
    count();
    fill(saved, items.length > 0 && [h('h2', {}, t('저장한 요약', 'Your summaries')), rows(items.map((item) => savedCard(app, item)))]);
  };

  async function load() {
    fill(latest, h('div', { class: 'row busy', role: 'status' }, h('span', { class: 'spinner' }), t('새 영상을 불러오는 중입니다…', 'Loading the newest videos…')));
    let items = await savedFrom(channelId);
    drawSaved(items);
    try {
      const channel = await feed(channelId);
      items = await savedFrom(channelId, channel.title);
      drawSaved(items);
      if (channel.title) title.textContent = channel.title;
      const known = new Map(items.map((item) => [item.id, item]));
      newest = channel.videos.length;
      count();
      fill(latest,
        h('h2', {}, t('최신 영상', 'Newest videos')),
        channel.videos.length
          ? rows(channel.videos.map((video) => videoCard(app, video, known.get('yt-' + video.id))))
          : h('p', { class: 'muted' }, t('올라온 영상이 없습니다.', 'No videos yet.')));
    } catch (error) {
      // A TypeError is a request that never got an answer; anything else is an answer about this channel.
      const offline = !navigator.onLine || error instanceof TypeError;
      fill(latest, h('div', { class: 'notice' },
        h('p', { role: 'alert' }, offline
          ? t('YouTube에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.', 'Could not reach YouTube. Check your internet connection.')
          : t('이 채널을 찾을 수 없거나 영상 목록을 가져오지 못했습니다.', 'This channel was not found, or its videos could not be loaded.')),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: load }, t('다시 시도', 'Try again')))));
    }
  }
  load();
  return node;
}

/** Up to four more videos of the item's channel, saved ones first. Null when there is nothing to show. */
export async function channelMore(item, app) {
  if (!item?.channelId) return null;
  try {
    const channel = await feed(item.channelId).catch(() => null);
    const others = (await savedFrom(item.channelId, item.channel)).filter((other) => other.id !== item.id).slice(0, 4);
    const known = new Set([item.id, ...others.map((other) => other.id)]);
    const fresh = (channel?.videos ?? []).filter((video) => !known.has('yt-' + video.id)).slice(0, 4 - others.length);
    if (!others.length && !fresh.length) return null;
    return h('section', { class: 'more' },
      h('div', { class: 'row spread' },
        h('h2', {}, t('이 채널의 다른 영상', 'More from this channel')),
        h('a', { href: '#/channel/' + item.channelId, onclick: (event) => { if (app.embed) { event.preventDefault(); app.openTab('#/channel/' + item.channelId); } } }, t('채널 보기', 'View channel'))),
      h('div', { class: 'video-list' }, others.map((other) => savedCard(app, other)), fresh.map((video) => videoCard(app, video))));
  } catch {
    return null;
  }
}
