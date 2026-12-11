import type { BlockType, Note, NoteBlock } from './types';

const MAX_INDENT = 3;

function blockId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function newBlock(type: BlockType = 'p', text = '', indent = 0): NoteBlock {
  return { id: blockId(), type, text, indent, checked: false, itemId: null };
}

export const isList = (t: BlockType) => t === 'bullet' || t === 'number' || t === 'check';

/**
 * Reads the markdown-style start of a line: "- " or "* " for a bullet, "1. " for a number,
 * "[] " or "[x] " for a checkbox, "# " for a heading. Two leading spaces are one level of indent.
 */
export function parseLine(line: string): Pick<NoteBlock, 'type' | 'text' | 'indent' | 'checked'> {
  const lead = line.match(/^(\s*)/)![1].replace(/\t/g, '  ').length;
  const indent = Math.min(MAX_INDENT, Math.floor(lead / 2));
  const rest = line.trimStart();
  let m: RegExpMatchArray | null;
  if ((m = rest.match(/^#{1,3}\s+(.*)$/))) return { type: 'h', text: m[1], indent: 0, checked: false };
  if ((m = rest.match(/^(?:[-*+]\s+)?\[( |x|X)?\]\s+(.*)$/)))
    return { type: 'check', text: m[2], indent, checked: (m[1] ?? '').toLowerCase() === 'x' };
  if ((m = rest.match(/^[-*+•]\s+(.*)$/))) return { type: 'bullet', text: m[1], indent, checked: false };
  if ((m = rest.match(/^\d+[.)]\s+(.*)$/))) return { type: 'number', text: m[1], indent, checked: false };
  return { type: 'p', text: line.trim(), indent: 0, checked: false };
}

/**
 * When a plain line is typed so it starts with a list or heading marker, it becomes that kind
 * of line. Returns null when nothing should change.
 */
export function shortcut(block: NoteBlock, text: string): Partial<NoteBlock> | null {
  if (block.type !== 'p' || !/^(#{1,3}|[-*+•]|\d+[.)]|\[[ xX]?\])\s/.test(text)) return null;
  const parsed = parseLine(text);
  if (parsed.type === 'p') return null;
  return { type: parsed.type, text: parsed.text, checked: parsed.checked };
}

export interface Edit {
  blocks: NoteBlock[];
  /** Where the cursor goes next. */
  focus: { id: string; caret: number };
}

/**
 * Enter: the text after the cursor moves to a new line of the same kind. Enter on an empty list
 * line steps out of the list instead (one level of indent first), like most note apps.
 */
export function splitBlock(blocks: NoteBlock[], index: number, caret: number): Edit {
  const cur = blocks[index];
  if (isList(cur.type) && cur.text === '') {
    const changed = cur.indent > 0 ? { ...cur, indent: cur.indent - 1 } : { ...cur, type: 'p' as const, indent: 0 };
    return { blocks: replace(blocks, index, [changed]), focus: { id: cur.id, caret: 0 } };
  }
  const before = cur.text.slice(0, caret);
  const after = cur.text.slice(caret);
  // At the very start of a line, a new empty line opens above and the line keeps its link.
  if (caret === 0 && cur.text !== '') {
    const above = newBlock(cur.type === 'h' ? 'p' : cur.type, '', cur.indent);
    return { blocks: replace(blocks, index, [above, cur]), focus: { id: cur.id, caret: 0 } };
  }
  const next = newBlock(cur.type === 'h' ? 'p' : cur.type, after, cur.type === 'h' ? 0 : cur.indent);
  return { blocks: replace(blocks, index, [{ ...cur, text: before }, next]), focus: { id: next.id, caret: 0 } };
}

/**
 * Backspace at the start of a line: a list line steps out first (indent, then to plain text);
 * a plain line joins the line above. A link to the pyramid survives the join.
 */
export function backspaceAtStart(blocks: NoteBlock[], index: number): Edit | null {
  const cur = blocks[index];
  if (cur.indent > 0) return { blocks: replace(blocks, index, [{ ...cur, indent: cur.indent - 1 }]), focus: { id: cur.id, caret: 0 } };
  if (cur.type !== 'p') return { blocks: replace(blocks, index, [{ ...cur, type: 'p' }]), focus: { id: cur.id, caret: 0 } };
  if (index === 0) return null;
  const prev = blocks[index - 1];
  const merged = { ...prev, text: prev.text + cur.text, itemId: prev.itemId ?? cur.itemId };
  const out = [...blocks];
  out.splice(index - 1, 2, merged);
  return { blocks: out, focus: { id: prev.id, caret: prev.text.length } };
}

/** Pasting several lines turns each into its own line, keeping list markers it recognises. */
export function pasteLines(blocks: NoteBlock[], index: number, start: number, end: number, text: string): Edit | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length < 2) return null;
  const cur = blocks[index];
  const before = cur.text.slice(0, start);
  const after = cur.text.slice(end);
  const parsed = lines.map(parseLine);
  const first = { ...cur, text: before + parsed[0].text };
  const rest = parsed.slice(1).map((p) => ({ ...newBlock(p.type, p.text, p.indent), checked: p.checked }));
  const last = rest[rest.length - 1];
  const caret = last.text.length;
  last.text += after;
  return { blocks: replace(blocks, index, [first, ...rest]), focus: { id: last.id, caret } };
}

export function indentBlock(blocks: NoteBlock[], index: number, dir: 1 | -1): NoteBlock[] {
  const cur = blocks[index];
  if (!isList(cur.type)) return blocks;
  const indent = Math.max(0, Math.min(MAX_INDENT, cur.indent + dir));
  return indent === cur.indent ? blocks : replace(blocks, index, [{ ...cur, indent }]);
}

/** A place in a note: a line and a character in it. */
export interface NotePoint {
  index: number;
  offset: number;
}

/** A selection that runs over several lines, from its first point to its last. */
export function orderPoints(a: NotePoint, b: NotePoint): [NotePoint, NotePoint] {
  return a.index < b.index || (a.index === b.index && a.offset <= b.offset) ? [a, b] : [b, a];
}

const clampPoint = (blocks: NoteBlock[], p: NotePoint): NotePoint => {
  const index = Math.max(0, Math.min(blocks.length - 1, p.index));
  return { index, offset: Math.max(0, Math.min(blocks[index].text.length, p.offset)) };
};

/**
 * The selected part of a note as plain text, for copying. Whole lines keep their list markers,
 * as in noteToText; a line the selection starts inside is copied without its marker.
 */
export function rangeText(blocks: NoteBlock[], a: NotePoint, b: NotePoint): string {
  const [from, to] = orderPoints(clampPoint(blocks, a), clampPoint(blocks, b));
  if (from.index === to.index) return blocks[from.index].text.slice(from.offset, to.offset);
  const numbers = numbering(blocks);
  const lines: string[] = [];
  for (let i = from.index; i <= to.index; i++) {
    const blk = blocks[i];
    const text = blk.text.slice(i === from.index ? from.offset : 0, i === to.index ? to.offset : undefined);
    if (i === from.index && from.offset > 0) {
      lines.push(text);
      continue;
    }
    const pad = '  '.repeat(blk.indent);
    if (blk.type === 'bullet') lines.push(`${pad}• ${text}`);
    else if (blk.type === 'number') lines.push(`${pad}${numbers[i]}. ${text}`);
    else if (blk.type === 'check') lines.push(`${pad}[${blk.checked ? 'x' : ' '}] ${text}`);
    else lines.push(text);
  }
  return lines.join('\n');
}

/**
 * Replaces a selection that may run over several lines with text, as typing, deleting, cutting
 * or pasting over it does in any editor. The line the selection starts in keeps its kind and
 * gets what is left of the last line; the lines in between go. Pasted lines become lines.
 */
export function replaceRange(blocks: NoteBlock[], a: NotePoint, b: NotePoint, text: string): Edit {
  const [from, to] = orderPoints(clampPoint(blocks, a), clampPoint(blocks, b));
  const first = blocks[from.index];
  const last = blocks[to.index];
  const before = first.text.slice(0, from.offset);
  const merged: NoteBlock = { ...first, text: before + last.text.slice(to.offset), itemId: first.itemId ?? last.itemId };
  const out = [...blocks];
  out.splice(from.index, to.index - from.index + 1, merged);
  const lines = text.replace(/\r\n?/g, '\n');
  if (lines.includes('\n')) {
    const pasted = pasteLines(out, from.index, before.length, before.length, lines);
    if (pasted) return pasted;
  }
  if (!lines) return { blocks: out, focus: { id: merged.id, caret: before.length } };
  out[from.index] = { ...merged, text: before + lines + merged.text.slice(before.length) };
  return { blocks: out, focus: { id: merged.id, caret: before.length + lines.length } };
}

/** Gives every line from one index to another a kind; if they all have it already, they become text. */
export function setTypeRange(blocks: NoteBlock[], fromIndex: number, toIndex: number, type: BlockType): NoteBlock[] {
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);
  const all = blocks.slice(lo, hi + 1).every((b) => b.type === type);
  const next = all && type !== 'p' ? 'p' : type;
  return blocks.map((b, i) => (i < lo || i > hi ? b : { ...b, type: next, indent: isList(next) ? b.indent : 0 }));
}

/** Indents every list line from one index to another one step in or out. */
export function indentRange(blocks: NoteBlock[], fromIndex: number, toIndex: number, dir: 1 | -1): NoteBlock[] {
  let out = blocks;
  for (let i = Math.min(fromIndex, toIndex); i <= Math.max(fromIndex, toIndex); i++) out = indentBlock(out, i, dir);
  return out;
}

/** The number shown in front of each numbered line; it restarts after anything else. */
export function numbering(blocks: NoteBlock[]): number[] {
  const counters: number[] = [];
  return blocks.map((b) => {
    if (b.type !== 'number') {
      if (!isList(b.type)) counters.length = 0;
      else counters.length = Math.min(counters.length, b.indent + 1);
      return 0;
    }
    counters.length = Math.min(counters.length, b.indent + 1);
    counters[b.indent] = (counters[b.indent] ?? 0) + 1;
    return counters[b.indent];
  });
}

/**
 * A note as plain text, for copying: one line per line, with the list markers and indents that
 * read well in an email and that paste back into a note as the same kind of line.
 */
export function noteToText(blocks: NoteBlock[], title = ''): string {
  const numbers = numbering(blocks);
  const lines = blocks.map((b, i) => {
    const pad = '  '.repeat(b.indent);
    if (b.type === 'bullet') return `${pad}• ${b.text}`;
    if (b.type === 'number') return `${pad}${numbers[i]}. ${b.text}`;
    if (b.type === 'check') return `${pad}[${b.checked ? 'x' : ' '}] ${b.text}`;
    return b.text;
  });
  // Empty lines at the end are left out; the ones in between are kept as spacing.
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const body = lines.join('\n');
  return title.trim() ? (body ? `${title.trim()}\n\n${body}` : title.trim()) : body;
}

export function noteTitle(note: Note): string {
  return note.title.trim() || note.blocks.find((b) => b.text.trim())?.text.trim() || 'Untitled note';
}

export function notePreview(note: Note): string {
  const lines = note.blocks.map((b) => b.text.trim()).filter(Boolean);
  if (!note.title.trim()) lines.shift();
  return lines.join('  ');
}

export function noteMatches(note: Note, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return note.title.toLowerCase().includes(q) || note.blocks.some((b) => b.text.toLowerCase().includes(q));
}

function replace(blocks: NoteBlock[], index: number, withBlocks: NoteBlock[]): NoteBlock[] {
  const out = [...blocks];
  out.splice(index, 1, ...withBlocks);
  return out;
}
