import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captions, channelVideos, panelLines, pickTrack, searchVideos, toLines, videoId } from '../extension/lib/youtube.js';

test('finds video ids', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=3Fx5Q8xGU8k',
    'https://m.youtube.com/watch?list=PL1&v=3Fx5Q8xGU8k&t=3',
    'https://youtu.be/3Fx5Q8xGU8k?si=x',
    'youtube.com/shorts/3Fx5Q8xGU8k',
    'https://www.youtube.com/live/3Fx5Q8xGU8k',
  ])
    assert.equal(videoId(url), '3Fx5Q8xGU8k', url);
  for (const url of ['', 'https://example.com', 'https://www.youtube.com/@ycombinator', 'https://youtu.be/short'])
    assert.equal(videoId(url), null, url);
});

const player = (captionTracks, audioTracks, defaultAudioTrackIndex) => ({
  captions: { playerCaptionsTracklistRenderer: { captionTracks, audioTracks, defaultAudioTrackIndex } },
});
const asr = (languageCode) => ({ languageCode, kind: 'asr' });

test('picks captions in the spoken language', () => {
  // Dubbed video: one automatic track per dub, the default audio points at the original.
  assert.equal(pickTrack(player([asr('nl-NL'), asr('en')], [{ captionTrackIndices: [1, 0] }], 0)).languageCode, 'en');
  // Human captions win over automatic ones, but only in the same language.
  const human = { languageCode: 'en-GB' };
  assert.equal(pickTrack(player([{ languageCode: 'ar' }, human, asr('en')])), human);
  assert.equal(pickTrack(player([{ languageCode: 'ar' }, asr('en')])).kind, 'asr');
  assert.equal(pickTrack(player([{ languageCode: 'ko' }])).languageCode, 'ko');
  assert.equal(pickTrack({}), null);
});

test('joins caption fragments into paragraphs', () => {
  const event = (tStartMs, text) => ({ tStartMs, dDurationMs: 2000, segs: [{ utf8: text }] });
  const lines = toLines({ events: [{ tStartMs: 0 }, event(0, 'all right'), event(2000, '\n'), event(3000, 'good'), event(16000, 'next')] });
  assert.deepEqual(lines, [{ s: 0, d: 5, x: 'all right good' }, { s: 16, d: 2, x: 'next' }]);
});

const ID = 'CDwemQH2zDU';
// Answers recorded from YouTube, cut down to what the code reads.
const fixture = (name) => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');

test('names the reason when captions cannot be loaded', async (context) => {
  const track = { ...asr('en'), baseUrl: 'https://www.youtube.com/api/timedtext?v=x' };
  const ok = { playabilityStatus: { status: 'OK' }, videoDetails: { title: 'T', author: 'A', lengthSeconds: '9' } };
  const run = async (video, caption, panel = '{}') => {
    const asked = [];
    context.mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).includes('timedtext')) return asked.push('timedtext'), new Response(...caption);
      if (String(url).includes('get_panel')) return asked.push('panel'), new Response(...[panel].flat());
      if (options?.body?.includes('"WEB"')) return new Response('', { status: 500 }); // no publish date
      return new Response(String(url).includes('youtubei') ? JSON.stringify(video) : `ytInitialPlayerResponse = ${JSON.stringify(video)};</script>`);
    });
    const found = await captions(ID).then((result) => result.text.lines.length, (error) => error.code);
    return [found, asked.join()];
  };
  const withTrack = { ...ok, ...player([track]) };
  const caption = ['{"events":[{"tStartMs":0,"segs":[{"utf8":"hi"}]}]}'];
  // The panel comes first, timedtext only when it has nothing.
  assert.deepEqual(await run(withTrack, caption, fixture('panel.json')), [await panelCount(), 'panel']);
  assert.deepEqual(await run(withTrack, caption, fixture('panel-none.json')), [1, 'panel,timedtext']);
  assert.deepEqual(await run(withTrack, caption, ['', { status: 500 }]), [1, 'panel,timedtext']);
  assert.deepEqual(await run(withTrack, ['Sorry', { status: 429 }]), ['blocked', 'panel,timedtext']); // no second try
  assert.deepEqual(await run(withTrack, ['']), ['withheld', 'panel,timedtext,timedtext']);
  assert.deepEqual(await run(ok, [''], fixture('panel-none.json')), ['no-captions', 'panel']);
  assert.deepEqual(await run({ playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Private' } }, ['']), ['unavailable', '']);
  await assert.rejects(captions('x&y'), { code: 'unavailable' });
});

const panelCount = async () => panelLines(JSON.parse(fixture('panel.json')), 432).length;

test('reads the transcript panel', async (context) => {
  const lines = panelLines(JSON.parse(fixture('panel.json')), 432);
  assert.equal(lines[0].s, 0);
  assert.ok(lines[0].x.startsWith('Observatories like the Webb and Hubble'));
  assert.ok(lines.at(-1).x.endsWith('[ NASA MEATBALL!!!!! ]'));
  assert.equal(lines.at(-1).s + lines.at(-1).d, 432);
  assert.equal(lines.length, 7);
  assert.deepEqual(panelLines(JSON.parse(fixture('panel-none.json'))), []);
  const row = (timestamp, simpleText) => ({ timelineItemViewModel: { timestamp, contentItems: [{ transcriptSegmentViewModel: { simpleText } }] } });
  assert.deepEqual(panelLines([row('59:59', 'a'), row('1:02:03', 'b')], 3730), [{ s: 3599, d: 124, x: 'a' }, { s: 3723, d: 7, x: 'b' }]);

  const sent = [];
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    sent.push(body);
    if (String(url).includes('get_panel')) return new Response(fixture('panel.json'));
    return new Response(fixture(body.context.client.clientName === 'WEB' ? 'player-web.json' : 'player-android.json'));
  });
  const { meta, text } = await captions(ID);
  assert.equal(sent.find((body) => body.panelId).params, 'qgkPCgtDRHdlbVFIMnpEVRgB');
  assert.deepEqual(meta, {
    title: "Everything You Need To Know About NASA's Roman Space Telescope",
    channel: 'NASA Goddard', channelId: 'UCAY-SMFNfynqz1bdoaV8BeQ', views: 473061, published: '2026-08-26', duration: 432,
    url: 'https://www.youtube.com/watch?v=' + ID,
  });
  assert.equal(text.lang, 'en');
});

test('reads a channel feed', async (context) => {
  context.mock.method(globalThis, 'fetch', async () => new Response(fixture('feed.xml')));
  const channel = await channelVideos('UCAY-SMFNfynqz1bdoaV8BeQ');
  assert.equal(channel.title, 'NASA Goddard');
  assert.equal(channel.url, 'https://www.youtube.com/channel/UCAY-SMFNfynqz1bdoaV8BeQ');
  assert.equal(channel.videos.length, 3);
  assert.deepEqual(channel.videos[0], { id: 'SOmkPjV66ZM', title: 'NASA Mission Pinpoints Our Place in the Galaxy', published: '2026-12-18', views: 8486 });
  assert.equal(channel.videos[1].title, 'Q&A: "Roman" <3 \'s');
  await assert.rejects(channelVideos('UC&x=1'));
});

test('reads search results', async (context) => {
  context.mock.method(globalThis, 'fetch', async () => new Response(fixture('search.json')));
  const videos = await searchVideos('james webb');
  assert.equal(videos.length, 2);
  assert.deepEqual(videos[0], {
    id: '0_0HJbNzGb8', title: 'James Webb Space Telescope  - Real 4K Footage of Our Universe from the NASA JWST with Relaxing Music',
    channel: 'Arctic Audio', duration: '7:08:33', views: '조회수 92만회', published: '1년 전',
  });
  assert.deepEqual(await searchVideos('  '), []);
});
