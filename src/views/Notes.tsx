import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Empty, Icon, KindIcon } from '../components/bits';
import { Popover } from '../components/Menus';
import { NewItemDialog } from '../components/NewItemDialog';
import { relativeDate, toDay } from '../lib/dates';
import {
  backspaceAtStart,
  indentBlock,
  isList,
  newBlock,
  noteMatches,
  notePreview,
  noteTitle,
  noteToText,
  numbering,
  pasteLines,
  shortcut,
  splitBlock,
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

/** Grows a text box to fit what is typed in it. */
function fit(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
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
  /** Every line selected at once (Cmd+A), so the whole note can be copied, cut or replaced. */
  const [allSelected, setAllSelected] = useState(false);
  const [copied, setCopied] = useState(false);
  const allRef = useRef<HTMLTextAreaElement>(null);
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

  useLayoutEffect(() => {
    for (const el of refs.current.values()) fit(el);
    const f = pending.current;
    if (!f) return;
    pending.current = null;
    const el = refs.current.get(f.id);
    if (el) {
      el.focus();
      el.setSelectionRange(f.caret, f.caret);
    }
  }, [blocks]);

  // The lines are separate fields, so selecting all of them uses one hidden field holding the
  // whole note as text: copying from it works with the keyboard and the system menu alike.
  useLayoutEffect(() => {
    if (!allSelected) return;
    allRef.current?.focus();
    allRef.current?.select();
  }, [allSelected]);

  const replaceAll = (text: string) => {
    setAllSelected(false);
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1) {
      const edit = pasteLines([newBlock()], 0, 0, 0, text);
      if (edit) change(edit.blocks, edit.focus);
      return;
    }
    const b = newBlock('p', text);
    change([b], { id: b.id, caret: text.length });
  };

  const leaveAll = (to: 'start' | 'end') => {
    setAllSelected(false);
    const b = to === 'start' ? blocks[0] : blocks[blocks.length - 1];
    pending.current = { id: b.id, caret: to === 'start' ? 0 : b.text.length };
    setBlocks([...blocks]);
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

  const activeId = inTitle ? null : (focusId ?? lastFocus.current);
  const active = blocks.find((b) => b.id === activeId) ?? null;

  const setType = (type: BlockType) => {
    if (!active) return;
    const next = active.type === type && type !== 'p' ? 'p' : type;
    patchBlock(active.id, { type: next, indent: isList(next) ? active.indent : 0 }, true);
  };

  const indent = (dir: 1 | -1) => {
    const i = blocks.findIndex((b) => b.id === activeId);
    if (i < 0) return;
    const el = refs.current.get(blocks[i].id);
    pending.current = { id: blocks[i].id, caret: el?.selectionStart ?? 0 };
    change(indentBlock(blocks, i, dir));
  };

  const insertEmoji = (emoji: string) => {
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
      setAllSelected(true);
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
            className={`iconbtn${active?.type === t.type ? ' is-on' : ''}`}
            aria-label={t.label}
            aria-pressed={active?.type === t.type}
            title={t.label}
            disabled={!active}
            {...keep}
            onClick={() => setType(t.type)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
        <span className="notebar-gap" />
        <button type="button" className="iconbtn" aria-label="Indent less" title="Indent less" disabled={!active || !isList(active.type)} {...keep} onClick={() => indent(-1)}>
          <Icon name="outdent" />
        </button>
        <button type="button" className="iconbtn" aria-label="Indent more" title="Indent more" disabled={!active || !isList(active.type)} {...keep} onClick={() => indent(1)}>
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
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small"
          disabled={!lineReady && !titleReady}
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

      <div className={`noteed-body${allSelected ? ' is-all' : ''}`}>
        {allSelected && (
          <textarea
            ref={allRef}
            className="noteed-all"
            aria-label="The whole note, selected"
            readOnly
            value={noteToText(blocks)}
            onBlur={() => setAllSelected(false)}
            onCut={(e) => {
              e.preventDefault();
              e.clipboardData.setData('text/plain', noteToText(blocks));
              replaceAll('');
            }}
            onPaste={(e) => {
              e.preventDefault();
              replaceAll(e.clipboardData.getData('text/plain'));
            }}
            onKeyDown={(e) => {
              const mod = e.metaKey || e.ctrlKey;
              if (mod && ['c', 'x', 'v'].includes(e.key.toLowerCase())) return; // copy, cut and paste above
              if (mod && e.key.toLowerCase() === 'a') e.preventDefault();
              else if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault();
                replaceAll('');
              } else if (e.key === 'Escape' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                e.preventDefault();
                leaveAll('start');
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                e.preventDefault();
                leaveAll('end');
              } else if (e.key.length === 1 && !mod && !e.altKey) {
                // Typing replaces the selection, as in any editor.
                e.preventDefault();
                replaceAll(e.key);
              }
            }}
          />
        )}
        {blocks.map((b, i) => {
          const linked = linkFor(b);
          const parent = linked ? parentOf(ix, linked) : null;
          return (
            <div
              key={b.id}
              className={`nb nb-${b.type}${b.checked ? ' is-checked' : ''}${focusId === b.id ? ' is-focus' : ''}`}
              style={{ paddingLeft: b.indent * 24 }}
            >
              {b.type === 'bullet' && <span className="nb-mark" aria-hidden="true">{['•', '◦', '▪', '•'][b.indent]}</span>}
              {b.type === 'number' && <span className="nb-mark nb-num" aria-hidden="true">{numbers[i]}.</span>}
              {b.type === 'check' && (
                <button
                  type="button"
                  className={`check nb-check${b.checked ? ' is-done' : ''}`}
                  role="checkbox"
                  aria-checked={b.checked}
                  aria-label={b.checked ? `Untick ${b.text}` : `Tick ${b.text}`}
                  onClick={() => patchBlock(b.id, { checked: !b.checked })}
                >
                  {b.checked && <Icon name="check" size={14} />}
                </button>
              )}
              <textarea
                ref={(el) => {
                  if (el) refs.current.set(b.id, el);
                  else refs.current.delete(b.id);
                }}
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
              {linked ? (
                <button
                  type="button"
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
                b.text.trim() && (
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
                )
              )}
            </div>
          );
        })}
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
