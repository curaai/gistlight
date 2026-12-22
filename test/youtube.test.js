import assert from 'node:assert/strict';
import test from 'node:test';
import { captions, pickTrack, toLines, videoId } from '../extension/lib/youtube.js';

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

test('names the reason when captions cannot be loaded', async (context) => {
  const track = { ...asr('en'), baseUrl: 'https://www.youtube.com/api/timedtext?v=x' };
  const ok = { playabilityStatus: { status: 'OK' }, videoDetails: { title: 'T', author: 'A', lengthSeconds: '9' } };
  const run = async (video, caption) => {
    let calls = 0;
    context.mock.method(globalThis, 'fetch', async (url) => {
      if (String(url).includes('timedtext')) return calls++, new Response(...caption);
      return new Response(String(url).includes('youtubei') ? JSON.stringify(video) : `ytInitialPlayerResponse = ${JSON.stringify(video)};</script>`);
    });
    const code = await captions('x').then((found) => found.text.lines.length, (error) => error.code);
    return [code, calls];
  };
  const withTrack = { ...ok, ...player([track]) };
  assert.deepEqual(await run(withTrack, ['{"events":[{"tStartMs":0,"segs":[{"utf8":"hi"}]}]}']), [1, 1]);
  assert.deepEqual(await run(withTrack, ['Sorry', { status: 429 }]), ['blocked', 1]); // no second try
  assert.deepEqual(await run(withTrack, ['']), ['withheld', 2]);
  assert.deepEqual(await run(ok, ['']), ['no-captions', 0]);
  assert.deepEqual(await run({ playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Private' } }, ['']), ['unavailable', 0]);
});
