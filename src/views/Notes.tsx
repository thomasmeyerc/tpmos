import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Empty, Icon, KindIcon } from '../components/bits';
import { Popover } from '../components/Menus';
import { NewItemDialog } from '../components/NewItemDialog';
import { relativeDate, toDay } from '../lib/dates';
import {
  backspaceAtStart,
  indentBlock,
  indentRange,
  isList,
  newBlock,
  noteMatches,
  notePreview,
  noteTitle,
  noteToText,
  numbering,
  orderPoints,
  pasteLines,
  rangeText,
  replaceRange,
  setTypeRange,
  shortcut,
  splitBlock,
  type NotePoint,
} from '../lib/notes';
import { parentOf } from '../lib/tree';
import { KIND_LABEL, type BlockType, type Note, type NoteBlock } from '../lib/types';
import { openItem, openNote, setNoteSort, store, useData, useUi } from '../state';
import { ViewHead } from '../components/ViewHead';

const EMOJI = [
  '🙂', '😀', '😅', '😍', '🤔', '😴', '😬', '😢',
  '👍', '👎', '👏', '🙌', '💪', '🙏', '👀', '🤝',
  '✅', '❌', '⚠️', '❗', '❓', '💡', '📌', '🔥',
  '⭐', '🎯', '🚀', '🏆', '📈', '📉', '💰', '💶',
  '📅', '⏰', '📞', '✉️', '📝', '📎', '🔗', '🔒',
  '🏃', '🧘', '🍎', '☕', '🏠', '✈️', '🎉', '❤️',
];

const TYPES: { type: BlockType; label: string; icon: string }[] = [
  { type: 'p', label: 'Text', icon: 'text' },
  { type: 'h', label: 'Heading', icon: 'heading' },
  { type: 'bullet', label: 'Bulleted list', icon: 'bullet' },
  { type: 'number', label: 'Numbered list', icon: 'numbered' },
  { type: 'check', label: 'Checklist', icon: 'checklist' },
];

function when(iso: string) {
  const d = new Date(iso);
  return relativeDate(toDay(d));
}

/** Extra height for each text box, taken back by its margin (see .nb textarea and .noteed-title). */
const SPARE = 1;

/**
 * Grows or shrinks a text box to fit what is typed in it.
 *
 * To measure, the box is made one row tall for a moment. The box around it is held at its
 * height meanwhile, so the page never gets shorter: a shorter page pulls a page scrolled near its
 * end up, and putting it back after can land a pixel off. The box also gets a pixel more than its
 * text needs: scrollHeight is rounded to whole pixels, and where it is rounded down (Safari) the
 * box was a fraction too short, so each click moved the text a little to show the cursor.
 */
function fit(el: HTMLTextAreaElement | null) {
  if (!el) return;
  const holder = el.parentElement;
  const held = holder?.style.minHeight ?? '';
  if (holder) holder.style.minHeight = `${holder.getBoundingClientRect().height}px`;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + SPARE}px`;
  el.scrollTop = 0;
  if (holder) holder.style.minHeight = held;
}

function NoteEditor({ note }: { note: Note }) {
  const { ix } = useData();
  const [title, setTitle] = useState(note.title);
  const [blocks, setBlocks] = useState<NoteBlock[]>(note.blocks.length ? note.blocks : [newBlock()]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [converting, setConverting] = useState<NoteBlock | null>(null);
  /** Making an item from the note's title rather than from one of its lines. */
  const [convertingTitle, setConvertingTitle] = useState(false);
  // The title was the last place written in, so Make item takes it rather than a line.
  const [inTitle, setInTitle] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  /**
   * A selection over several lines. Each line is its own field, and a selection cannot leave a
   * field, so while one is made the body shows the lines as plain text that the browser selects
   * across: by dragging with the mouse, with Shift, or with the handles on a phone. The body is
   * editable then, so the keyboard and the phone's Cut, Copy and Paste menu work on it, but the
   * browser never changes it: each change is made to the lines here, and they become fields again.
   */
  const [selecting, setSelecting] = useState(false);
  const [range, setRange] = useState<{ a: NotePoint; b: NotePoint } | null>(null);
  const rangeRef = useRef<{ a: NotePoint; b: NotePoint } | null>(null);
  /** The selection when a composed character or word began (dead keys, Asian keyboards). */
  const composing = useRef<{ a: NotePoint; b: NotePoint } | null>(null);
  /** Changed after a composition, which the browser writes into the text itself. */
  const [bodyKey, setBodyKey] = useState(0);
  /** A selection being dragged out with the mouse, from where the button went down. */
  const drag = useRef<{ anchor: NotePoint; x: number; y: number; once?: boolean } | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const texts = useRef(new Map<string, HTMLDivElement>());
  /** How tall each field was, so the text standing in for it does not move by a fraction. */
  const heights = useRef(new Map<string, number>());
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const pending = useRef<{ id: string; caret: number } | null>(null);
  const lastFocus = useRef<string | null>(null);

  // Saving waits until typing pauses. What was last saved is remembered, so a change arriving
  // from the other device is shown only when nothing typed here is waiting to be saved.
  const latest = useRef({ title, blocks });
  latest.current = { title, blocks };
  const saved = useRef({ title: note.title, blocks: note.blocks, dirty: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = () => {
    clearTimeout(timer.current);
    if (!saved.current.dirty) return;
    const { title: t, blocks: b } = latest.current;
    saved.current = { title: t, blocks: b, dirty: false };
    store.updateNote(note.id, { title: t, blocks: b });
  };
  const schedule = () => {
    saved.current.dirty = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  };

  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = saved.current;
    if (s.dirty || (note.title === s.title && note.blocks === s.blocks)) return;
    saved.current = { title: note.title, blocks: note.blocks, dirty: false };
    setTitle(note.title);
    setBlocks(note.blocks.length ? note.blocks : [newBlock()]);
  }, [note]);

  /** Puts the cursor where the last change asked for it. */
  const applyPending = () => {
    const f = pending.current;
    if (!f) return;
    pending.current = null;
    const el = refs.current.get(f.id);
    if (el) {
      el.focus();
      el.setSelectionRange(f.caret, f.caret);
    }
  };

  const copyNote = async () => {
    try {
      await navigator.clipboard.writeText(noteToText(blocks, title));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Without clipboard access, Cmd+A and copy still work.
    }
  };

  const change = (next: NoteBlock[], focus?: { id: string; caret: number }) => {
    if (focus) pending.current = focus;
    setBlocks(next);
    schedule();
  };

  const patchBlock = (id: string, patch: Partial<NoteBlock>, keepCaret = false) => {
    const el = refs.current.get(id);
    if (keepCaret && el) pending.current = { id, caret: el.selectionStart ?? 0 };
    change(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  // ----- selecting over several lines -----

  const textEl = (i: number) => {
    const b = latest.current.blocks[i];
    return b ? texts.current.get(b.id) : undefined;
  };

  /** The place in the note of a point in the page's selection. */
  const toPoint = (node: Node, offset: number): NotePoint | null => {
    const bs = latest.current.blocks;
    for (let i = 0; i < bs.length; i++) {
      const el = texts.current.get(bs[i].id);
      if (!el) continue;
      const r = document.createRange();
      r.selectNodeContents(el);
      let c: number;
      try {
        c = r.comparePoint(node, offset);
      } catch {
        return null;
      }
      if (c < 0) return { index: i, offset: 0 };
      if (c === 0) {
        const before = document.createRange();
        before.setStart(el, 0);
        before.setEnd(node, offset);
        return { index: i, offset: Math.min(before.toString().length, bs[i].text.length) };
      }
    }
    const last = bs.length - 1;
    return { index: last, offset: bs[last].text.length };
  };

  const toDom = (p: NotePoint): [Node, number] | null => {
    const el = textEl(p.index);
    if (!el) return null;
    const t = el.firstChild;
    return t ? [t, Math.min(p.offset, t.textContent?.length ?? 0)] : [el, 0];
  };

  /** The place in the note under the mouse. */
  const pointAt = (x: number, y: number): NotePoint | null => {
    const bs = latest.current.blocks;
    const first = textEl(0);
    const last = textEl(bs.length - 1);
    if (!first || !last) return null;
    if (y < first.getBoundingClientRect().top) return { index: 0, offset: 0 };
    if (y > last.getBoundingClientRect().bottom) return { index: bs.length - 1, offset: bs[bs.length - 1].text.length };
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    let node: Node | null = null;
    let offset = 0;
    if (doc.caretPositionFromPoint) {
      const c = doc.caretPositionFromPoint(x, y);
      if (c) [node, offset] = [c.offsetNode, c.offset];
    } else if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(x, y);
      if (r) [node, offset] = [r.startContainer, r.startOffset];
    }
    if (node && surface.current?.contains(node)) return toPoint(node, offset);
    // Beside the text: the start or the end of the line there.
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('.nb');
    const i = row ? Number(row.dataset.index) : NaN;
    const el = textEl(i);
    if (!el) return null;
    return { index: i, offset: x < el.getBoundingClientRect().left ? 0 : bs[i].text.length };
  };

  /** Shows the selection kept here in the page. */
  const showRange = () => {
    const r = rangeRef.current;
    const sel = document.getSelection();
    const a = r && toDom(r.a);
    const b = r && toDom(r.b);
    if (sel && a && b) sel.setBaseAndExtent(a[0], a[1], b[0], b[1]);
  };

  const select = (a: NotePoint, b: NotePoint) => {
    if (!selecting) {
      heights.current.clear();
      for (const [id, el] of refs.current) heights.current.set(id, el.offsetHeight - SPARE);
    }
    rangeRef.current = { a, b };
    setRange({ a, b });
    setSelecting(true);
  };

  /** Back to writing in the lines, with the cursor at a place when one is given. */
  const leave = (at?: NotePoint) => {
    const b = at && latest.current.blocks[at.index];
    if (at && b) pending.current = { id: b.id, caret: at.offset };
    rangeRef.current = null;
    setRange(null);
    setSelecting(false);
  };

  /** Reads the page's selection after it changed; a selection of nothing is a cursor again. */
  const readSelection = () => {
    const sel = document.getSelection();
    const body = surface.current;
    if (!sel?.anchorNode || !sel.focusNode || !body?.contains(sel.anchorNode) || !body.contains(sel.focusNode)) return;
    const a = toPoint(sel.anchorNode, sel.anchorOffset);
    const b = toPoint(sel.focusNode, sel.focusOffset);
    if (!a || !b) return;
    if (a.index === b.index && a.offset === b.offset) return leave(b);
    const cur = rangeRef.current;
    rangeRef.current = { a, b };
    if (!cur || JSON.stringify(cur) !== JSON.stringify({ a, b })) setRange({ a, b });
  };

  /** Typing, deleting, cutting or pasting over the selection: the lines change and are fields again. */
  const replaceSelection = (text: string, newLine = false) => {
    const r = rangeRef.current;
    if (!r) return;
    let edit = replaceRange(latest.current.blocks, r.a, r.b, text);
    if (newLine) edit = splitBlock(edit.blocks, edit.blocks.findIndex((x) => x.id === edit.focus.id), edit.focus.caret);
    rangeRef.current = null;
    setRange(null);
    setSelecting(false);
    change(edit.blocks, edit.focus);
  };

  useLayoutEffect(() => {
    if (!selecting) {
      for (const el of refs.current.values()) fit(el);
      applyPending();
      return;
    }
    surface.current?.focus({ preventScroll: true });
    const d = drag.current;
    if (d) {
      const p = pointAt(d.x, d.y);
      if (p) rangeRef.current = { a: d.anchor, b: p };
      if (d.once) drag.current = null;
    }
    showRange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);

  useEffect(() => {
    const body = surface.current;
    if (!selecting || !body) return;
    const onChange = () => {
      if (!drag.current && !composing.current) readSelection();
    };
    // The browser would change the text itself; the lines are changed here instead.
    const onInput = (e: InputEvent) => {
      const t = e.inputType;
      if (composing.current || e.isComposing || t.includes('Composition')) return;
      e.preventDefault();
      if (t === 'insertParagraph' || t === 'insertLineBreak') replaceSelection('', true);
      else if (t.startsWith('delete')) {
        if (t !== 'deleteByCut' && t !== 'deleteByDrag') replaceSelection('');
      } else if (t.startsWith('insert')) replaceSelection(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    };
    // A composed character (a dead key such as ´ then e) or word (Chinese, Japanese, Android
    // keyboards) cannot be stopped, so the browser writes it into the text. When it is done, what
    // it wrote replaces the selection in the lines, and the text the browser changed is rebuilt.
    const onComposeStart = () => {
      composing.current = rangeRef.current;
    };
    const onComposeEnd = (e: CompositionEvent) => {
      const r = composing.current;
      composing.current = null;
      if (!r) return;
      rangeRef.current = r;
      setBodyKey((k) => k + 1);
      replaceSelection(e.data ?? '');
    };
    document.addEventListener('selectionchange', onChange);
    body.addEventListener('beforeinput', onInput);
    body.addEventListener('compositionstart', onComposeStart);
    body.addEventListener('compositionend', onComposeEnd);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      body.removeEventListener('beforeinput', onInput);
      body.removeEventListener('compositionstart', onComposeStart);
      body.removeEventListener('compositionend', onComposeEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);

  /** Mouse down in a line: dragging out of it, up or down, starts a selection over lines. */
  const watchDrag = (e: React.PointerEvent<HTMLTextAreaElement>, index: number) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = e.currentTarget;
    // Shift and a click in another line selects from the cursor to there.
    const from = latest.current.blocks.findIndex((x) => x.id === lastFocus.current);
    const fromEl = refs.current.get(lastFocus.current ?? '');
    if (e.shiftKey && from >= 0 && from !== index && fromEl && document.activeElement === fromEl) {
      e.preventDefault();
      const anchor = { index: from, offset: from < index ? fromEl.selectionStart : fromEl.selectionEnd };
      drag.current = { anchor, x: e.clientX, y: e.clientY, once: true };
      select(anchor, anchor);
      return;
    }
    const move = (ev: PointerEvent) => {
      if (!(ev.buttons & 1)) return end();
      if (drag.current) {
        drag.current.x = ev.clientX;
        drag.current.y = ev.clientY;
        const p = pointAt(ev.clientX, ev.clientY);
        if (p && rangeRef.current) {
          rangeRef.current = { a: drag.current.anchor, b: p };
          showRange();
        }
        return;
      }
      if (!el.isConnected) return end();
      const box = el.getBoundingClientRect();
      if (ev.clientY >= box.top && ev.clientY <= box.bottom) return;
      // Out of the line: the selection starts where the button went down.
      const anchor = { index, offset: ev.clientY < box.top ? el.selectionEnd : el.selectionStart };
      drag.current = { anchor, x: ev.clientX, y: ev.clientY };
      select(anchor, anchor);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      if (!drag.current) return;
      drag.current = null;
      readSelection();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };

  const selectAll = () => {
    const last = blocks.length - 1;
    select({ index: 0, offset: 0 }, { index: last, offset: blocks[last].text.length });
  };

  useLayoutEffect(() => {
    for (const el of refs.current.values()) fit(el);
    // A format given to the selected lines keeps them selected.
    if (selecting) showRange();
    else applyPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks]);

  const activeId = inTitle ? null : (focusId ?? lastFocus.current);
  const active = selecting ? null : (blocks.find((b) => b.id === activeId) ?? null);

  /** The Select button: the line being written (or the whole note), to widen from there. */
  const selectFromButton = () => {
    const i = blocks.findIndex((b) => b.id === activeId);
    if (i >= 0 && blocks[i].text) select({ index: i, offset: 0 }, { index: i, offset: blocks[i].text.length });
    else selectAll();
  };

  const sel = range ? orderPoints(range.a, range.b) : null;
  const selLines = sel ? blocks.slice(sel[0].index, sel[1].index + 1) : [];
  const lastBlock = blocks[blocks.length - 1];
  const allSelected =
    !!sel && sel[0].index === 0 && sel[0].offset === 0 && sel[1].index === blocks.length - 1 && sel[1].offset === lastBlock.text.length;
  const hasText = blocks.some((b) => b.text);

  const setType = (type: BlockType) => {
    if (sel) return change(setTypeRange(blocks, sel[0].index, sel[1].index, type));
    if (!active) return;
    const next = active.type === type && type !== 'p' ? 'p' : type;
    patchBlock(active.id, { type: next, indent: isList(next) ? active.indent : 0 }, true);
  };

  const indent = (dir: 1 | -1) => {
    if (sel) return change(indentRange(blocks, sel[0].index, sel[1].index, dir));
    const i = blocks.findIndex((b) => b.id === activeId);
    if (i < 0) return;
    const el = refs.current.get(blocks[i].id);
    pending.current = { id: blocks[i].id, caret: el?.selectionStart ?? 0 };
    change(indentBlock(blocks, i, dir));
  };

  const insertEmoji = (emoji: string) => {
    if (selecting) return replaceSelection(emoji);
    const target = active ?? blocks[blocks.length - 1];
    const el = refs.current.get(target.id);
    const start = el?.selectionStart ?? target.text.length;
    const end = el?.selectionEnd ?? target.text.length;
    const text = target.text.slice(0, start) + emoji + target.text.slice(end);
    change(
      blocks.map((b) => (b.id === target.id ? { ...b, text } : b)),
      { id: target.id, caret: start + emoji.length },
    );
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    const el = e.currentTarget;
    const b = blocks[index];
    if (e.nativeEvent.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && blocks.length > 1) {
      // Select all takes the whole note, not only this line.
      e.preventDefault();
      selectAll();
    } else if (e.shiftKey && e.key === 'ArrowDown' && el.selectionEnd === el.value.length && index < blocks.length - 1) {
      // Shift and an arrow at the edge of a line carry the selection on into the next one.
      e.preventDefault();
      select({ index, offset: el.selectionStart }, { index: index + 1, offset: blocks[index + 1].text.length });
    } else if (e.shiftKey && e.key === 'ArrowUp' && el.selectionStart === 0 && index > 0) {
      e.preventDefault();
      select({ index, offset: el.selectionEnd }, { index: index - 1, offset: 0 });
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const edit = splitBlock(blocks, index, el.selectionStart);
      change(edit.blocks, edit.focus);
    } else if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0) {
      const edit = backspaceAtStart(blocks, index);
      if (edit) {
        e.preventDefault();
        change(edit.blocks, edit.focus);
      }
    } else if (e.key === 'Tab' && isList(b.type)) {
      e.preventDefault();
      pending.current = { id: b.id, caret: el.selectionStart };
      change(indentBlock(blocks, index, e.shiftKey ? -1 : 1));
    } else if (e.key === 'ArrowUp' && el.selectionStart === 0 && index > 0) {
      e.preventDefault();
      const prev = refs.current.get(blocks[index - 1].id);
      prev?.focus();
      prev?.setSelectionRange(prev.value.length, prev.value.length);
    } else if (e.key === 'ArrowDown' && el.selectionEnd === el.value.length && index < blocks.length - 1) {
      e.preventDefault();
      refs.current.get(blocks[index + 1].id)?.focus();
    }
  };

  const numbers = numbering(blocks);
  const linkFor = (b: NoteBlock) => (b.itemId ? ix.byId.get(b.itemId) : undefined);
  // Make item works on the line you are in; with no usable line (only a title written, or the
  // cursor in the title), it makes the item from the title.
  const lineReady = !!active && !!active.text.trim() && !linkFor(active);
  const titleReady = !!title.trim();
  /** Keeps the cursor in the note when a toolbar button is pressed. */
  const keep = { onPointerDown: (e: React.PointerEvent) => e.preventDefault() };

  return (
    <div className="noteed">
      <div className="noteed-head">
        <button type="button" className="iconbtn noteed-back" aria-label="All notes" onClick={() => openNote(null)}>
          <Icon name="back" />
        </button>
        <span className="hint">Edited {when(note.updatedAt).toLowerCase()}</span>
        <span className="spacer" />
        {confirmDelete ? (
          <>
            <button type="button" className="btn btn-small" onClick={() => setConfirmDelete(false)}>
              Keep
            </button>
            <button
              type="button"
              className="btn btn-small btn-danger"
              onClick={() => {
                saved.current.dirty = false;
                store.deleteNote(note.id);
                openNote(null);
              }}
            >
              Delete note
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`iconbtn${copied ? ' is-on' : ''}`}
              aria-label={copied ? 'Copied' : 'Copy note'}
              title={copied ? 'Copied' : 'Copy the whole note'}
              onClick={() => void copyNote()}
            >
              <Icon name={copied ? 'check' : 'copy'} />
            </button>
            <button type="button" className="iconbtn" aria-label="Delete note" title="Delete note" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" />
            </button>
          </>
        )}
      </div>

      <div className="notebar" data-scroll-x role="toolbar" aria-label="Formatting">
        {TYPES.map((t) => (
          <button
            type="button"
            key={t.type}
            className={`iconbtn${(sel ? selLines.every((b) => b.type === t.type) : active?.type === t.type) ? ' is-on' : ''}`}
            aria-label={t.label}
            aria-pressed={sel ? selLines.every((b) => b.type === t.type) : active?.type === t.type}
            title={t.label}
            disabled={!active && !sel}
            {...keep}
            onClick={() => setType(t.type)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
        <span className="notebar-gap" />
        <button type="button" className="iconbtn" aria-label="Indent less" title="Indent less" disabled={sel ? !selLines.some((b) => isList(b.type)) : !active || !isList(active.type)} {...keep} onClick={() => indent(-1)}>
          <Icon name="outdent" />
        </button>
        <button type="button" className="iconbtn" aria-label="Indent more" title="Indent more" disabled={sel ? !selLines.some((b) => isList(b.type)) : !active || !isList(active.type)} {...keep} onClick={() => indent(1)}>
          <Icon name="indent" />
        </button>
        <span className="notebar-gap" />
        <button
          type="button"
          className="iconbtn"
          aria-label="Insert emoji"
          title="Insert emoji"
          aria-haspopup="menu"
          {...keep}
          onClick={(e) => setEmojiAnchor(emojiAnchor ? null : e.currentTarget)}
        >
          <Icon name="emoji" />
        </button>
        <button
          type="button"
          className={`iconbtn${selecting ? ' is-on' : ''}`}
          aria-label="Select text"
          title="Select text over several lines"
          aria-pressed={selecting}
          disabled={!hasText}
          {...keep}
          onClick={() => (selecting ? selectAll() : selectFromButton())}
        >
          <Icon name="select" />
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small"
          disabled={selecting || (!lineReady && !titleReady)}
          {...keep}
          onClick={() => {
            if (lineReady && active) setConverting(active);
            else if (titleReady) setConvertingTitle(true);
          }}
        >
          <Icon name="pyramid" size={15} /> Make item
        </button>
      </div>

      <textarea
        className="noteed-title"
        rows={1}
        // A new function each render, so React calls it after every change and the box keeps fitting.
        ref={(el) => fit(el)}
        value={title}
        placeholder="Title"
        aria-label="Title"
        autoFocus={!note.title && blocks.length === 1 && !blocks[0].text}
        onFocus={() => {
          // The title counts as the place you are in, so Make item takes it.
          lastFocus.current = null;
          setFocusId(null);
          // State, not only the ref: when no line had focus, the two above change nothing visible.
          setInTitle(true);
        }}
        onChange={(e) => {
          // One line of title, wrapped to the width; a pasted line break becomes a space.
          setTitle(e.target.value.replace(/\n/g, ' '));
          schedule();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault();
            const first = refs.current.get(blocks[0].id);
            first?.focus();
            first?.setSelectionRange(0, 0);
          }
        }}
      />

      <div
        ref={surface}
        key={bodyKey}
        className={`noteed-body${selecting ? ' is-selecting' : ''}${allSelected ? ' is-all' : ''}`}
        contentEditable={selecting || undefined}
        suppressContentEditableWarning
        spellCheck={selecting ? false : undefined}
        autoCorrect={selecting ? 'off' : undefined}
        autoCapitalize={selecting ? 'off' : undefined}
        aria-label={selecting ? 'Selected text in the note' : undefined}
        {...(selecting && {
          onCopy: (e: React.ClipboardEvent) => {
            const r = rangeRef.current;
            if (!r) return;
            e.preventDefault();
            e.clipboardData.setData('text/plain', rangeText(latest.current.blocks, r.a, r.b));
          },
          onCut: (e: React.ClipboardEvent) => {
            const r = rangeRef.current;
            if (!r) return;
            e.preventDefault();
            e.clipboardData.setData('text/plain', rangeText(latest.current.blocks, r.a, r.b));
            replaceSelection('');
          },
          onPaste: (e: React.ClipboardEvent) => {
            e.preventDefault();
            replaceSelection(e.clipboardData.getData('text/plain'));
          },
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              leave(rangeRef.current?.b);
            } else if (e.key === 'Tab') {
              e.preventDefault();
              indent(e.shiftKey ? -1 : 1);
            }
          },
          onDragStart: (e: React.DragEvent) => e.preventDefault(),
          onBlur: (e: React.FocusEvent) => {
            if (!composing.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) leave();
          },
        })}
      >
        {blocks.map((b, i) => {
          const linked = linkFor(b);
          const parent = linked ? parentOf(ix, linked) : null;
          return (
            <div
              key={b.id}
              className={`nb nb-${b.type}${b.checked ? ' is-checked' : ''}${focusId === b.id && !selecting ? ' is-focus' : ''}`}
              style={{ paddingLeft: b.indent * 24 }}
              data-index={i}
            >
              {b.type === 'bullet' && <span className="nb-mark" aria-hidden="true" contentEditable={false}>{['•', '◦', '▪', '•'][b.indent]}</span>}
              {b.type === 'number' && <span className="nb-mark nb-num" aria-hidden="true" contentEditable={false}>{numbers[i]}.</span>}
              {b.type === 'check' && (
                <button
                  type="button"
                  contentEditable={false}
                  className={`check nb-check${b.checked ? ' is-done' : ''}`}
                  role="checkbox"
                  aria-checked={b.checked}
                  aria-label={b.checked ? `Untick ${b.text}` : `Tick ${b.text}`}
                  onClick={() => patchBlock(b.id, { checked: !b.checked })}
                >
                  {b.checked && <Icon name="check" size={14} />}
                </button>
              )}
              {selecting ? (
                <div
                  className="nb-text"
                  style={{ minHeight: heights.current.get(b.id) }}
                  ref={(el) => {
                    if (el) texts.current.set(b.id, el);
                    else texts.current.delete(b.id);
                  }}
                >
                  {b.text}
                </div>
              ) : (
                <textarea
                  ref={(el) => {
                    if (el) refs.current.set(b.id, el);
                    else refs.current.delete(b.id);
                  }}
                  onPointerDown={(e) => watchDrag(e, i)}
                  rows={1}
                  value={b.text}
                  aria-label={`Line ${i + 1}`}
                  placeholder={blocks.length === 1 ? 'Write anything. Start a line with - , 1. or [] for a list.' : undefined}
                  onFocus={() => {
                    setFocusId(b.id);
                    lastFocus.current = b.id;
                    setInTitle(false);
                  }}
                  onBlur={() => setFocusId((f) => (f === b.id ? null : f))}
                  onChange={(e) => {
                    const text = e.target.value;
                    const sc = shortcut(b, text);
                    if (sc) {
                      change(blocks.map((x) => (x.id === b.id ? { ...x, ...sc } : x)), { id: b.id, caret: sc.text?.length ?? 0 });
                    } else {
                      change(blocks.map((x) => (x.id === b.id ? { ...x, text } : x)));
                    }
                  }}
                  onKeyDown={(e) => onKey(e, i)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text/plain');
                    const el = e.currentTarget;
                    const edit = pasteLines(blocks, i, el.selectionStart, el.selectionEnd, text);
                    if (edit) {
                      e.preventDefault();
                      change(edit.blocks, edit.focus);
                    }
                  }}
                />
              )}
              {linked ? (
                <button
                  type="button"
                  contentEditable={false}
                  className={`nb-link${linked.status === 'done' ? ' is-done' : ''}`}
                  title={`Open ${linked.title}`}
                  onClick={() => openItem(linked.id)}
                >
                  <KindIcon kind={linked.kind} size={14} />
                  <span className="nb-link-text">
                    {KIND_LABEL[linked.kind]} in {parent ? parent.title : 'To do'}
                  </span>
                </button>
              ) : (
                b.text.trim() &&
                (selecting ? (
                  // Keeps the button's room, so the text wraps exactly as in the field.
                  <span className="nb-make" aria-hidden="true" contentEditable={false} />
                ) : (
                  <button
                    type="button"
                    className="nb-make"
                    aria-label={`Make an item from “${b.text}”`}
                    title="Make an item in the pyramid"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setConverting(b)}
                  >
                    <Icon name="pyramid" size={15} />
                  </button>
                ))
              )}
            </div>
          );
        })}
        {selecting ? (
          <div className="noteed-tail" contentEditable={false} />
        ) : (
          <button
            type="button"
            className="noteed-tail"
            aria-label="Add a line at the end"
            onClick={() => {
              const last = blocks[blocks.length - 1];
              if (last.text === '') {
                refs.current.get(last.id)?.focus();
                return;
              }
              const b = newBlock(isList(last.type) ? last.type : 'p', '', last.indent);
              change([...blocks, b], { id: b.id, caret: 0 });
            }}
          />
        )}
      </div>

      {emojiAnchor && (
        <Popover anchor={emojiAnchor} label="Emoji" onClose={() => setEmojiAnchor(null)}>
          <div className="emoji-grid">
            {EMOJI.map((em) => (
              <button type="button" key={em} role="menuitem" aria-label={em} {...keep} onClick={() => insertEmoji(em)}>
                {em}
              </button>
            ))}
          </div>
        </Popover>
      )}

      {convertingTitle && (
        <NewItemDialog
          heading="Make an item from this note"
          initialTitle={title.replace(/\s+/g, ' ').trim()}
          initialKind="task"
          confirm="Make item"
          onClose={() => setConvertingTitle(false)}
        />
      )}

      {converting && (
        <NewItemDialog
          heading="Make an item from this line"
          initialTitle={converting.text.replace(/\s+/g, ' ').trim()}
          initialKind="task"
          confirm="Make item"
          onCreated={(item) => {
            const next = latest.current.blocks.map((b) => (b.id === converting.id ? { ...b, itemId: item.id } : b));
            change(next);
          }}
          onClose={() => setConverting(null)}
        />
      )}
    </div>
  );
}

export function Notes() {
  const { notes } = useData();
  const { noteId, noteSort } = useUi();
  const [query, setQuery] = useState('');

  const list = useMemo(() => {
    const live = [...notes.values()].filter((n) => !n.deleted);
    const by: Record<typeof noteSort, (a: Note, b: Note) => number> = {
      edited: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      created: (a, b) => b.createdAt.localeCompare(a.createdAt),
      title: (a, b) => noteTitle(a).localeCompare(noteTitle(b), undefined, { sensitivity: 'base', numeric: true }),
    };
    return live.sort(by[noteSort]);
  }, [notes, noteSort]);
  const shown = list.filter((n) => noteMatches(n, query));
  const current = noteId ? notes.get(noteId) : undefined;
  const open = current && !current.deleted ? current : undefined;

  const create = () => {
    const n = store.createNote();
    setQuery('');
    openNote(n.id);
  };

  return (
    <div className={`view view-wide notesview${open ? ' has-note' : ''}`}>
      <ViewHead title="Notes">
        <button type="button" className="btn btn-primary" onClick={create}>
          <Icon name="plus" size={16} /> New note
        </button>
      </ViewHead>

      {list.length === 0 ? (
        <Empty title="No notes yet">
          Write meeting notes, ideas and lists here. Any line can become a task or goal in the pyramid later.
        </Empty>
      ) : (
        <div className="notes-grid">
          <div className="notes-list">
            {list.length > 1 && (
              <div className="notes-tools">
                <label className="fsearch">
                  <Icon name="search" size={16} />
                  <input placeholder="Search notes" aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <select
                  className="field notes-sort"
                  aria-label="Sort notes"
                  value={noteSort}
                  onChange={(e) => setNoteSort(e.target.value as typeof noteSort)}
                >
                  <option value="edited">Last edited</option>
                  <option value="created">Newest</option>
                  <option value="title">Title, A to Z</option>
                </select>
              </div>
            )}
            <div className="sheet notecards">
              {shown.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  className={`notecard${open?.id === n.id ? ' is-selected' : ''}`}
                  aria-current={open?.id === n.id ? 'true' : undefined}
                  onClick={() => openNote(n.id)}
                >
                  <span className="notecard-top">
                    <strong>{noteTitle(n)}</strong>
                    <small>{when(n.updatedAt)}</small>
                  </span>
                  <span className="notecard-preview">{notePreview(n) || 'No text yet'}</span>
                </button>
              ))}
              {shown.length === 0 && <p className="hint pad">No note contains “{query}”.</p>}
            </div>
          </div>
          {open && (
            <div className="sheet notes-editor">
              <NoteEditor key={open.id} note={open} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
