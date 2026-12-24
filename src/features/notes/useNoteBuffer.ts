import { useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, MouseEvent } from 'react';
import { localTime } from '../../core/domain.ts';
import { insertText, noteContinue, noteFormat, toggleCheck } from '../../core/noteTools.ts';
import type { ListKind, NoteSelection } from '../../core/noteTools.ts';

export type NoteTool = 'undo' | 'redo' | 'time' | ListKind;

function selection(element: HTMLTextAreaElement): NoteSelection {
  return { value: element.value, start: element.selectionStart, end: element.selectionEnd };
}

/** A single history for typing, list edits, checklist toggles and inserted timestamps. */
export function useNoteBuffer(value: string, setValue: (value: string) => void, onLimit: () => void) {
  const input = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<{ start: number; end: number; scrollTop: number } | null>(null);
  const before = useRef<NoteSelection | null>(null);
  const after = useRef({ value, start: value.length, end: value.length });
  const past = useRef<NoteSelection[]>([]);
  const future = useRef<NoteSelection[]>([]);
  const typedAt = useRef(0);
  const lastEnter = useRef(-Infinity);
  const [history, setHistory] = useState({ undo: false, redo: false });

  function remember(snapshot: NoteSelection, typing = false) {
    const now = performance.now();
    if (!typing || !typedAt.current || now - typedAt.current > 900 || snapshot.start !== after.current.end) {
      past.current.push(snapshot);
      if (past.current.length > 40) past.current.shift();
    }
    typedAt.current = typing ? now : 0;
    future.current.length = 0;
  }

  function update(next: NoteSelection) {
    before.current = null;
    after.current = next;
    setHistory({ undo: !!past.current.length, redo: !!future.current.length });
    setValue(next.value);
  }

  function apply(next: NoteSelection | null, record = true) {
    const element = input.current;
    if (!element || !next) return;
    if (next.value.length > element.maxLength) {
      onLimit();
      return;
    }
    if (record) remember(selection(element));
    if (!element.hidden) {
      pendingSelection.current = { start: next.start, end: next.end, scrollTop: element.scrollTop };
      if (document.activeElement !== element) element.focus({ preventScroll: true });
    }
    update(next);
  }

  useLayoutEffect(() => {
    const caret = pendingSelection.current;
    const element = input.current;
    if (!element || !caret) return;
    pendingSelection.current = null;
    element.setSelectionRange(caret.start, caret.end);
    element.scrollTop = caret.end === element.value.length ? element.scrollHeight : caret.scrollTop;
  });

  function tool(action: NoteTool) {
    const element = input.current;
    if (!element || element.hidden) return;
    const current = selection(element);
    if (action === 'undo' || action === 'redo') {
      const next = (action === 'undo' ? past : future).current.pop();
      if (!next) return;
      (action === 'undo' ? future : past).current.push(current);
      typedAt.current = 0;
      apply(next, false);
      return;
    }
    apply(action === 'time' ? insertText(current, `${localTime()} — `) : noteFormat(current, action));
  }

  function continueList() {
    if (!input.current) return false;
    const next = noteContinue(selection(input.current));
    if (!next) return false;
    apply(next);
    return true;
  }

  // Software keyboards can send beforeinput with no corresponding keydown.
  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    function beforeInput(event: InputEvent) {
      if (event.isComposing) return;
      if (event.cancelable && ['insertLineBreak', 'insertParagraph'].includes(event.inputType)) {
        if (performance.now() - lastEnter.current < 50 || continueList()) {
          event.preventDefault();
          return;
        }
      }
      if (event.cancelable && ['historyUndo', 'historyRedo'].includes(event.inputType)) {
        event.preventDefault();
        tool(event.inputType === 'historyUndo' ? 'undo' : 'redo');
        return;
      }
      if (input.current) before.current = selection(input.current);
    }
    element.addEventListener('beforeinput', beforeInput);
    return () => element.removeEventListener('beforeinput', beforeInput);
  });

  function onChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const native = event.nativeEvent;
    const typing = native instanceof InputEvent &&
      ['insertText', 'deleteContentBackward', 'deleteContentForward'].includes(native.inputType);
    remember(before.current ?? after.current, typing);
    update(selection(event.currentTarget));
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.metaKey) {
      if (!event.altKey && ['KeyZ', 'KeyY'].includes(event.code)) {
        event.preventDefault();
        tool(event.code === 'KeyZ' && !event.shiftKey ? 'undo' : 'redo');
      }
      return;
    }
    if (event.key !== 'Enter') return;
    if (event.shiftKey) apply(insertText(selection(event.currentTarget), '\n'));
    else if (!continueList()) return;
    lastEnter.current = performance.now();
    event.preventDefault();
  }

  function toggle(offset: number) {
    if (input.current) apply(toggleCheck(selection(input.current), offset));
  }

  function onClick(event: MouseEvent<HTMLTextAreaElement>) {
    const { value: text, start, end } = selection(event.currentTarget);
    if (event.detail !== 1 || start !== end) return;
    const from = text.slice(0, start).lastIndexOf('\n') + 1;
    const match = /^([ \t]*)[☐☑]/u.exec(text.slice(from, start + 2));
    if (match) {
      const offset = from + match[1].length;
      if (start === offset || start === offset + 1) toggle(offset);
    }
  }

  return { input, history, tool, toggle, onChange, onClick, onKeyDown };
}
