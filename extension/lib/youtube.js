import { ctx } from './context.js';

const YOUTUBE = 'https://www.youtube.com';
const WEB = { clientName: 'WEB', clientVersion: '2.20261221.00.00' };
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;

async function api(endpoint, client, body) {
  const response = await fetch(`${YOUTUBE}/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ context: { client }, ...body }),
  });
  if (!response.ok) throw new Error(`YouTube ${response.status}`);
  return response.json();
}

/** Every value stored under `key`, at any depth, in document order. */
function findAll(node, key, found = []) {
  if (node && typeof node === 'object')
    for (const [name, value] of Object.entries(node)) name === key ? found.push(value) : findAll(value, key, found);
  return found;
}

export function videoId(text) {
  return (
    String(text).match(
      /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/,
    )?.[1] ?? null
  );
}

// The Android client returns caption URLs that work without a proof-of-origin token.
const playerFromApi = (id) => api('player', { clientName: 'ANDROID', clientVersion: '20.10.38' }, { videoId: id });

// Fallback: the watch page as the signed-in user sees it.
async function playerFromPage(id) {
  const html = await (await fetch(`${YOUTUBE}/watch?v=${id}`)).text();
  const json = html.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var\s|<\/script>)/s)?.[1];
  if (!json) throw new Error('YouTube player data not found');
  return JSON.parse(json);
}

/** Dubbed videos list one track per language: follow the default audio, and prefer human captions. */
export function pickTrack(player) {
  const list = player.captions?.playerCaptionsTracklistRenderer;
  const tracks = list?.captionTracks ?? [];
  const auto = tracks.filter((track) => track.kind === 'asr');
  const audio = list?.audioTracks?.[list.defaultAudioTrackIndex ?? 0];
  // Auto-generated captions are in the spoken language, so a single one settles it.
  const spoken = auto.length === 1 ? auto[0] : (tracks[audio?.captionTrackIndices?.[0] ?? 0] ?? tracks[0]);
  if (!spoken) return null;
  const language = (track) => track.languageCode.split('-')[0];
  return tracks.find((track) => track.kind !== 'asr' && language(track) === language(spoken)) ?? spoken;
}

/** YouTube json3 captions to paragraphs of about 15 seconds: {s: start, d: duration, x: text}. */
export function toLines(json) {
  const lines = [];
  for (const event of json.events ?? []) {
    const text = (event.segs ?? []).map((seg) => seg.utf8).join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const start = (event.tStartMs ?? 0) / 1000;
    const end = start + (event.dDurationMs ?? 0) / 1000;
    const last = lines.at(-1);
    const full = last && (start - last.s >= 15 || (last.x.length > 100 && /[.?!。？！]["')\]]*$/.test(last.x)));
    if (last && !full) {
      last.x += ' ' + text;
      last.d = Math.max(last.d, end - last.s);
    } else {
      lines.push({ s: start, d: end - start, x: text });
    }
  }
  return lines;
}

const fail = (code, detail) => Object.assign(new Error(detail ?? code), { code });

async function load(track) {
  const url = new URL(track.baseUrl, YOUTUBE);
  url.searchParams.set('fmt', 'json3');
  const response = await fetch(url, { credentials: 'omit' });
  if (response.status === 429) throw fail('blocked');
  const body = response.ok ? await response.text() : '';
  // An empty 200 means YouTube wants a proof-of-origin token for this URL.
  if (!body) throw fail('withheld');
  return toLines(JSON.parse(body));
}

/** The transcript panel of the watch page: lines with start times only, or [] when there is none. */
export function panelLines(json, length = 0) {
  const rows = findAll(json, 'timelineItemViewModel').map((row) => ({
    start: String(row.timestamp).split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000,
    segs: (row.contentItems ?? []).map((item) => ({ utf8: item.transcriptSegmentViewModel?.simpleText ?? '' })),
  }));
  return toLines({
    events: rows.map(({ start, segs }, i) => ({
      tStartMs: start,
      dDurationMs: Math.max(0, (rows[i + 1]?.start ?? length * 1000) - start),
      segs,
    })),
  });
}

async function panel(id, length) {
  // The protobuf message that names the video, as the watch page sends it.
  const params = btoa(`\xaa\x09\x0f\x0a\x0b${id}\x18\x01`);
  try {
    return panelLines(await api('get_panel', { ...WEB, hl: 'ko' }, { panelId: 'PAmodern_transcript_view', params }), length);
  } catch {
    return []; // timedtext is still left to try
  }
}

const microformatDate = (player) => player.microformat?.playerMicroformatRenderer?.publishDate?.slice(0, 10);

// Only the web client tells the publish date. A summary works without it.
const publishDate = (id) => api('player', WEB, { videoId: id }).then(microformatDate, () => undefined);

/**
 * Returns {meta, text}, or throws an Error with one of these codes:
 * 'no-captions', 'blocked' (too many requests), 'withheld' (no usable caption URL), 'unavailable'.
 */
export async function captions(id) {
  if (!VIDEO_ID.test(id)) throw fail('unavailable', 'Invalid video id');
  let failure, fromPanel, date;
  for (const source of [playerFromApi, playerFromPage]) {
    try {
      const player = await source(id);
      const status = player.playabilityStatus;
      if (status?.status !== 'OK') throw fail('unavailable', status?.reason ?? '');
      const details = player.videoDetails;
      date ??= microformatDate(player) ?? publishDate(id);
      fromPanel ??= await panel(id, Number(details.lengthSeconds));
      const track = pickTrack(player);
      let lines = fromPanel;
      if (!lines.length) {
        if (!track) throw fail('no-captions');
        lines = await load(track);
      }
      return {
        meta: {
          title: details.title,
          channel: details.author,
          channelId: details.channelId,
          views: details.viewCount ? Number(details.viewCount) : undefined,
          published: await date,
          duration: Number(details.lengthSeconds),
          url: `${YOUTUBE}/watch?v=${id}`,
        },
        text: { lines, lang: track?.languageCode.split('-')[0] },
      };
    } catch (error) {
      failure = error.code ? error : fail('unavailable', error.message);
      if (error.code === 'blocked') break; // more requests would only prolong the block
    }
  }
  throw failure;
}

const textOf = (value) => value?.simpleText ?? value?.runs?.map((run) => run.text).join('') ?? '';

/** Videos for a search, with the texts as YouTube words them. */
export async function searchVideos(words) {
  const query = String(words).trim();
  if (!query) return [];
  const client = { ...WEB, hl: ctx.settings?.ui ?? 'ko' };
  const json = await api('search', client, { query, params: 'EgIQAQ==' }); // videos only
  return findAll(json, 'videoRenderer')
    .filter((video) => VIDEO_ID.test(video.videoId))
    .map((video) => ({
      id: video.videoId,
      title: textOf(video.title),
      channel: textOf(video.ownerText ?? video.longBylineText),
      duration: textOf(video.lengthText),
      views: textOf(video.shortViewCountText ?? video.viewCountText),
      published: textOf(video.publishedTimeText),
    }));
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text = '') =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const point = parseInt(hex ?? decimal, hex ? 16 : 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });

/** The latest videos of a channel from its feed, newest first. No DOMParser, so that it runs in Node too. */
export async function channelVideos(channelId) {
  if (!CHANNEL_ID.test(channelId)) throw new Error('Invalid channel id');
  const response = await fetch(`${YOUTUBE}/feeds/videos.xml?channel_id=${channelId}`, { credentials: 'omit' });
  if (!response.ok) throw new Error(`YouTube ${response.status}`);
  const [head, ...entries] = (await response.text()).split('<entry>');
  const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1]);
  const videos = entries.map((entry) => ({
    id: tag(entry, 'yt:videoId'),
    title: tag(entry, 'title'),
    published: tag(entry, 'published').slice(0, 10),
    views: Number(entry.match(/<media:statistics views="(\d+)"/)?.[1] ?? 0),
  }));
  return {
    title: tag(head, 'title'),
    url: `${YOUTUBE}/channel/${channelId}`,
    videos: videos.filter((video) => VIDEO_ID.test(video.id)).sort((a, b) => b.published.localeCompare(a.published)),
  };
}
