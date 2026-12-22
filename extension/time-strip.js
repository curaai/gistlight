// The whole video as one thin bar: a segment for each topic, as wide as the topic is long.
import { h } from './lib/dom.js';
import { clock, spans } from './lib/summary.js';

/**
 * `topics` are {s, title}, `duration` is in seconds and may be missing, `seek(seconds)` moves the video.
 * Returns {node, setTime(seconds)}, or null without topics. The timeline lists the same topics as buttons,
 * so the strip is hidden from assistive technology and the keyboard.
 */
export function timeStrip(topics, duration, seek) {
  const parts = spans(topics, duration);
  if (!parts.length) return null;
  const tip = h('span', { class: 'tip', hidden: true });
  const show = (segment, part) => {
    tip.textContent = `${clock(part.s)} ${part.title}`;
    tip.hidden = false;
    // Centered under the segment, but never outside the strip.
    const center = segment.offsetLeft + segment.offsetWidth / 2;
    tip.style.left = Math.max(0, Math.min(center - tip.offsetWidth / 2, bar.clientWidth - tip.offsetWidth)) + 'px';
  };
  const segments = parts.map((part) =>
    h('i', { style: `flex-grow:${part.length}`, onclick: () => seek(part.s), onpointerenter: (event) => show(event.target, part) }));
  const bar = h('div', { class: 'strip', onpointerleave: () => (tip.hidden = true) }, segments, tip);
  const at = h('b');
  const node = h('div', { 'aria-hidden': 'true' }, bar, h('div', { class: 'times' }, at, duration > 0 && h('span', {}, clock(duration))));
  const setTime = (seconds) => {
    const playing = seconds == null ? -1 : parts.findLastIndex((part) => part.s <= seconds);
    segments.forEach((segment, i) => (segment.className = i < playing ? 'played' : i === playing ? 'playing' : ''));
    at.textContent = clock(seconds ?? 0);
  };
  setTime(null);
  return { node, setTime };
}
