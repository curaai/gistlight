// Wiki documents: saved summaries collected into sections.
import * as store from './lib/store.js';
import { dialog, fill, h, icon, iconButton, toast } from './lib/dom.js';
import { inline, parse } from './lib/summary.js';
import { t } from './lib/context.js';

let editNext = null; // a new document opens in edit mode

const blankSection = () => ({ title: '', description: '', items: [] });

export async function newDoc(app) {
  const doc = await store.createItem({ type: 'doc', title: '', description: '', sections: [blankSection()] });
  editNext = doc.id;
  app.go('#/doc/' + doc.id);
}

/** The first key point of a summary, or how a note starts. */
function point(item) {
  const line = item.type === 'note' ? item.body?.split('\n').find(Boolean) : parse(item.raw).summary[0];
  return line ? inline(line).filter((piece) => piece.type !== 'ref').map((piece) => piece.text).join('').trim() : '';
}

export async function docView(id, app) {
  const doc = await store.getItem(id);
  if (doc?.type !== 'doc') return h('p', { class: 'empty' }, t('찾을 수 없는 문서입니다.', 'This document does not exist.'));
  let editing = editNext === id;
  editNext = null;
  const items = new Map((await store.listItems()).map((item) => [item.id, item]));
  let { title = '', description = '' } = doc;
  // Items deleted elsewhere drop out.
  const sections = (doc.sections ?? []).map((section) => ({ ...section, items: section.items.filter((entry) => items.has(entry)) }));

  let saving = Promise.resolve();
  const save = () => {
    const patch = structuredClone({ title, description, sections });
    saving = saving.then(() => store.updateItem(id, patch));
  };

  const node = h('section', { class: 'doc' });
  const heading = (section, i) => section.title || t(`섹션 ${i + 1}`, `Section ${i + 1}`);

  /** Saves, redraws and puts the focus back on the control that was used. */
  const change = (focus) => {
    save();
    draw();
    const target = focus && node.querySelector(`[data-key="${focus}"]`);
    if (!target) return;
    // At the end of its range a button is disabled: take its neighbour.
    (target.disabled ? target.parentElement.querySelector('button:not(:disabled)') : target)?.focus();
  };

  // ----- moving -----

  /** Puts `entry` into section `to` before the card `before`, or at its end. */
  function put(entry, from, to, before) {
    if (entry === before && from === to) return false;
    if (from !== to && sections[to].items.includes(entry)) {
      toast(t('그 섹션에 이미 있습니다.', 'That section already has it.'));
      return false;
    }
    sections[from].items.splice(sections[from].items.indexOf(entry), 1);
    const at = sections[to].items.indexOf(before);
    sections[to].items.splice(at < 0 ? sections[to].items.length : at, 0, entry);
    return true;
  }

  /** One step up or down, on into the next section at either end. */
  function step(entry, i, delta) {
    const list = sections[i].items;
    const at = list.indexOf(entry) + delta;
    if (at >= 0 && at < list.length) {
      list.splice(at - delta, 1);
      list.splice(at, 0, entry);
      return change(`${delta < 0 ? 'up' : 'down'}-${i}-${entry}`);
    }
    const to = i + delta;
    if (put(entry, i, to, delta > 0 ? sections[to].items[0] : null)) change(`${delta < 0 ? 'up' : 'down'}-${to}-${entry}`);
  }

  function moveSection(from, to) {
    sections.splice(to, 0, ...sections.splice(from, 1));
    change(`section-${to < from ? 'up' : 'down'}-${to}`);
  }

  let dragged = null; // {section} or {entry, from}
  const after = (event, target) => {
    const box = target.getBoundingClientRect();
    return event.clientY > box.top + box.height / 2;
  };
  const dragStart = (value, image) => (event) => {
    event.stopPropagation();
    dragged = value;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', '');
    if (image) event.dataTransfer.setDragImage(image(), 0, 0);
  };
  const dragOver = (event) => {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
  };
  /** A drop on section `i`, on its card `card` when the pointer is over one. */
  function drop(event, i, card) {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    const value = dragged;
    dragged = null;
    if ('section' in value) {
      if (value.section !== i) moveSection(value.section, i);
      return;
    }
    let before = card;
    if (card && after(event, event.currentTarget)) before = sections[i].items[sections[i].items.indexOf(card) + 1];
    if (before !== value.entry && put(value.entry, value.from, i, before)) change();
  }

  // ----- changes -----

  function add(i) {
    app.search((picked) => {
      if (!picked.id) return toast(t('저장한 항목만 담을 수 있습니다.', 'Only saved items can be added.'));
      if (sections[i].items.includes(picked.id)) return toast(t('이미 담겨 있습니다.', 'It is already there.'));
      store.getItem(picked.id).then((item) => {
        items.set(item.id, item);
        sections[i].items.push(item.id);
        change(`add-${i}`);
      });
    });
  }

  async function removeSection(i) {
    const count = sections[i].items.length;
    const yes = !count || (await dialog({
      title: t('섹션을 지울까요?', 'Remove this section?'), ok: t('지우기', 'Remove'), cancel: t('취소', 'Cancel'), danger: true,
      body: h('p', {}, t(`"${heading(sections[i], i)}"에 담긴 항목 ${count}개가 문서에서 빠집니다. 항목 자체는 지워지지 않습니다.`, `"${heading(sections[i], i)}" takes its ${count} item(s) out of the document. The items themselves are not deleted.`)),
    }));
    if (!yes) return;
    sections.splice(i, 1);
    change('add-section');
  }

  // ----- drawing -----

  const card = (entry) => {
    const item = items.get(entry);
    const row = app.row(item);
    row.classList.add('doc-card');
    row.draggable = false;
    // One line of detail: the first key point says more than the channel and the date.
    const line = point(item);
    if (line) fill(row.querySelector('small'), h('span', { class: 'doc-point' }, line));
    return row;
  };

  /** The same place in both modes for what acts on the whole document. */
  const bar = (...children) => h('div', { class: 'doc-bar' }, children);

  const read = () => [
    bar(
      h('button', { type: 'button', class: 'quiet', onclick: async () => (await import('./share.js')).openShare([id]) }, icon('share'), t('공유', 'Share')),
      h('button', { type: 'button', 'data-key': 'edit', onclick: () => { editing = true; draw(); node.querySelector('[data-key="title"]').focus(); } }, t('편집', 'Edit'))),
    h('h1', {}, title || t('(제목 없는 문서)', '(Untitled document)')),
    description && h('p', { class: 'muted doc-text' }, description),
    h('div', { class: 'doc-body' },
      sections.length > 1 && h('nav', { class: 'toc', 'aria-label': t('목차', 'Contents') },
        h('h2', {}, t('목차', 'Contents')),
        h('ol', {}, sections.map((section, i) => h('li', {},
          // Buttons, not links: the address bar holds the route.
          h('button', { type: 'button', class: 'quiet', onclick: () => { const target = node.querySelectorAll('.doc-section h2')[i]; target.scrollIntoView(); target.focus(); } }, heading(section, i)))))),
      h('div', { class: 'doc-sections' }, sections.map((section, i) => h('section', { class: 'doc-section' },
        h('h2', { tabindex: '-1' }, heading(section, i)),
        section.description && h('p', { class: 'muted doc-text' }, section.description),
        section.items.length
          ? h('ul', { class: 'doc-items' }, section.items.map((entry) => h('li', {}, card(entry))))
          : h('p', { class: 'muted' }, t('아직 담은 항목이 없습니다.', 'Nothing in this section yet.')))))),
  ];

  const edit = () => [
    bar(
      h('small', {}, t('바꾼 내용은 바로 저장됩니다.', 'Changes are saved as you make them.')),
      h('button', { type: 'button', class: 'primary', onclick: () => { editing = false; draw(); node.querySelector('[data-key="edit"]').focus(); } }, t('완료', 'Done'))),
    h('input', { class: 'note-title doc-field', 'data-key': 'title', value: title, placeholder: t('문서 제목', 'Document title'), 'aria-label': t('문서 제목', 'Document title'), oninput: (event) => { title = event.target.value; save(); } }),
    h('textarea', { class: 'doc-field doc-text', rows: '1', placeholder: t('설명 (선택)', 'Description (optional)'), 'aria-label': t('문서 설명', 'Document description'), oninput: (event) => { description = event.target.value; save(); } }, description),
    h('div', { class: 'doc-body' }, h('div', { class: 'doc-sections' },
    sections.map((section, i) => h('section', { class: 'doc-section editing', ondragover: dragOver, ondrop: (event) => drop(event, i) },
      h('div', { class: 'doc-head' },
        // Only the handle drags, so that text in the fields can still be selected.
        h('span', { class: 'handle', draggable: 'true', title: t('끌어서 섹션 옮기기', 'Drag to move the section'), 'aria-hidden': 'true', ondragstart: dragStart({ section: i }, () => node.querySelectorAll('.doc-section')[i]), ondragend: () => (dragged = null) }, '⠿'),
        h('input', { class: 'doc-field', value: section.title, placeholder: t(`섹션 ${i + 1} 제목`, `Section ${i + 1} title`), 'aria-label': t(`섹션 ${i + 1} 제목`, `Section ${i + 1} title`), oninput: (event) => { section.title = event.target.value; save(); } }),
        h('div', { class: 'doc-buttons' },
          iconButton('up', t('섹션 위로', 'Move section up'), () => moveSection(i, i - 1), { disabled: i === 0, 'data-key': `section-up-${i}` }),
          iconButton('down', t('섹션 아래로', 'Move section down'), () => moveSection(i, i + 1), { disabled: i === sections.length - 1, 'data-key': `section-down-${i}` }),
          iconButton('trash', t('섹션 지우기', 'Remove section'), () => removeSection(i)))),
      h('textarea', { class: 'doc-field doc-text', rows: '1', placeholder: t('섹션 설명 (선택)', 'Section description (optional)'), 'aria-label': t(`섹션 ${i + 1} 설명`, `Section ${i + 1} description`), oninput: (event) => { section.description = event.target.value; save(); } }, section.description),
      h('ul', { class: 'doc-items' }, section.items.map((entry) => {
        const name = app.titleOf(items.get(entry));
        const first = section.items[0] === entry;
        const last = section.items.at(-1) === entry;
        return h('li', { draggable: 'true', 'data-id': entry, ondragstart: dragStart({ entry, from: i }), ondragend: () => (dragged = null), ondragover: dragOver, ondrop: (event) => drop(event, i, entry) },
          card(entry),
          h('div', { class: 'doc-buttons' },
            iconButton('up', t(`위로: ${name}`, `Move up: ${name}`), () => step(entry, i, -1), { disabled: first && i === 0, 'data-key': `up-${i}-${entry}` }),
            iconButton('down', t(`아래로: ${name}`, `Move down: ${name}`), () => step(entry, i, 1), { disabled: last && i === sections.length - 1, 'data-key': `down-${i}-${entry}` }),
            iconButton('trash', t(`빼기: ${name}`, `Take out: ${name}`), () => { section.items.splice(section.items.indexOf(entry), 1); change(`add-${i}`); })));
      })),
      h('button', { type: 'button', class: 'quiet', 'data-key': `add-${i}`, onclick: () => add(i) }, icon('plus'), t('항목 담기', 'Add an item')))),
    h('button', { type: 'button', 'data-key': 'add-section', onclick: () => { sections.push(blankSection()); save(); draw(); node.querySelectorAll('.doc-head input')[sections.length - 1].focus(); } }, icon('plus'), t('섹션 추가', 'Add a section')))),
  ];

  function draw() {
    // Both modes are as wide as each other, so that nothing jumps.
    node.classList.toggle('with-toc', sections.length > 1);
    fill(node, editing ? edit() : read());
  }
  draw();
  // A new document starts at its title. The node is on the page by the next task.
  if (editing) setTimeout(() => node.querySelector('[data-key="title"]').focus());
  return node;
}
