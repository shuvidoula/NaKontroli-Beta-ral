// Offsets are UTF-16 indices, the same units as an HTML textarea selection.
export interface NoteSelection {
  value: string;
  start: number;
  end: number;
}

export type ListKind = 'number' | 'check' | 'bullet';

interface ParsedLine {
  indent: string;
  mark: string;
  text: string;
  kind: ListKind | '';
}

export function noteLine(line: string): ParsedLine {
  const match = /^([ \t]*)(?:(?:(\d{1,6}[.)]|-)(?:[ \t]+|$))|(?:([•☐☑])[ \t]*))?(.*)$/su.exec(line);
  if (!match) return { indent: '', mark: '', text: line, kind: '' };
  const [, indent, numberOrDash, symbol, text] = match;
  const mark = numberOrDash || symbol || '';
  const kind = !mark ? '' : mark === '☐' || mark === '☑' ? 'check' : /\d/u.test(mark) ? 'number' : 'bullet';
  return { indent, mark, text, kind };
}

function prefix(kind: ListKind, number: number) {
  if (kind === 'number') return `${number}. `;
  return kind === 'check' ? '☐ ' : '• ';
}

export function noteFormat({ value, start, end }: NoteSelection, kind: ListKind): NoteSelection {
  const from = value.slice(0, start).lastIndexOf('\n') + 1;
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const next = value.indexOf('\n', last);
  const to = next === -1 ? value.length : next;
  const lines = value.slice(from, to).split('\n').map(noteLine);
  const remove = lines.every((line) => line.kind === kind);
  const previous = from ? noteLine(value.slice(value.lastIndexOf('\n', from - 2) + 1, from - 1)) : null;
  const first = previous?.kind === 'number' ? parseInt(previous.mark, 10) + 1 : 1;
  const replacement = lines.map((line, index) => {
    const mark = remove ? '' : kind === 'check' && line.mark === '☑' ? '☑ ' : prefix(kind, first + index);
    return line.indent + mark + line.text;
  }).join('\n');
  const caret = Math.max(from, start + replacement.length - (to - from));
  return {
    value: value.slice(0, from) + replacement + value.slice(to),
    start: start === end ? caret : from,
    end: start === end ? caret : from + replacement.length,
  };
}

export function noteContinue({ value, start, end }: NoteSelection): NoteSelection | null {
  const left = value.slice(0, start);
  const from = left.lastIndexOf('\n') + 1;
  const line = noteLine(left.slice(from));
  if (!line.kind) return null;
  const right = value.slice(end);
  if (!line.text.trim() && !right.split('\n', 1)[0].trim()) {
    return { value: value.slice(0, from) + right, start: from, end: from };
  }
  const nextNumber = line.kind === 'number' ? parseInt(line.mark, 10) + 1 : 1;
  const insertion = `\n${line.indent}${prefix(line.kind, nextNumber)}`;
  let tail = right;
  if (line.kind === 'number' && right.includes('\n')) {
    const rows = right.split('\n');
    for (let i = 1; i < rows.length; i += 1) {
      const row = noteLine(rows[i]);
      if (row.kind !== 'number' || row.indent !== line.indent) break;
      rows[i] = row.indent + prefix('number', nextNumber + i) + row.text;
    }
    tail = rows.join('\n');
  }
  const caret = start + insertion.length;
  return { value: left + insertion + tail, start: caret, end: caret };
}

export function insertText({ value, start, end }: NoteSelection, text: string): NoteSelection {
  const caret = start + text.length;
  return { value: value.slice(0, start) + text + value.slice(end), start: caret, end: caret };
}

export function toggleCheck(selection: NoteSelection, offset: number): NoteSelection | null {
  const { value } = selection;
  const mark = value[offset];
  if (mark !== '☐' && mark !== '☑') return null;
  return { ...selection, value: value.slice(0, offset) + (mark === '☐' ? '☑' : '☐') + value.slice(offset + 1) };
}

export function checklistProgress(body: string) {
  return {
    done: body.match(/^[ \t]*☑/gm)?.length ?? 0,
    total: body.match(/^[ \t]*[☐☑]/gm)?.length ?? 0,
  };
}

type ReviewBlock =
  | { offset: number; text: string; kind: 'text' }
  | { offset: number; text: string; kind: 'check'; done: boolean };

export function reviewBlocks(body: string): ReviewBlock[] {
  const result: ReviewBlock[] = [];
  let offset = 0;
  let plainStart = 0;
  function flushPlain() {
    if (plainStart < offset) {
      result.push({ kind: 'text', offset: plainStart, text: body.slice(plainStart, offset - 1) });
    }
  }
  for (const line of body.split('\n')) {
    const row = noteLine(line);
    if (row.kind === 'check') {
      flushPlain();
      result.push({
        kind: 'check',
        offset: offset + row.indent.length,
        done: row.mark === '☑',
        text: row.text || 'Пункт',
      });
      plainStart = offset + line.length + 1;
    }
    offset += line.length + 1;
  }
  flushPlain();
  return result;
}
