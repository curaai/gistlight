const YOUTUBE = 'https://www.youtube.com';

export function videoId(text) {
  return (
    String(text).match(
      /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/,
    )?.[1] ?? null
  );
}

// The Android client returns caption URLs that work without a proof-of-origin token.
async function playerFromApi(id) {
  const response = await fetch(`${YOUTUBE}/youtubei/v1/player?prettyPrint=false`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } },
      videoId: id,
    }),
  });
  if (!response.ok) throw new Error(`YouTube ${response.status}`);
  return response.json();
}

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

/**
 * Returns {meta, text}, or throws an Error with one of these codes:
 * 'no-captions', 'blocked' (too many requests), 'withheld' (no usable caption URL), 'unavailable'.
 */
export async function captions(id) {
  let failure;
  for (const source of [playerFromApi, playerFromPage]) {
    try {
      const player = await source(id);
      const status = player.playabilityStatus;
      if (status?.status !== 'OK') throw fail('unavailable', status?.reason ?? '');
      const track = pickTrack(player);
      if (!track) throw fail('no-captions');
      const lines = await load(track);
      const details = player.videoDetails;
      return {
        meta: {
          title: details.title,
          channel: details.author,
          duration: Number(details.lengthSeconds),
          url: `${YOUTUBE}/watch?v=${id}`,
        },
        text: { lines, lang: track.languageCode.split('-')[0] },
      };
    } catch (error) {
      failure = error.code ? error : fail('unavailable', error.message);
      if (error.code === 'blocked') break; // more requests would only prolong the block
    }
  }
  throw failure;
}
