import assert from 'node:assert/strict';
import test from 'node:test';
import {
  noteLine, noteFormat, noteContinue, insertText, toggleCheck, reviewBlocks, checklistProgress,
} from '../src/core/noteTools.ts';
import {
  prepareNote, checkNoteVersion, notePreview, notesForFolder, putFolder, removeFolder,
} from '../src/core/notes.ts';

const time = '2026-01-05T12:00:00.000Z';
const selection = (value, start = value.length, end = start) => ({ value, start, end });
const note = {
  id: 'item', title: '', pinned: false, folderId: 'list', createdAt: time, updatedAt: time,
  body: 'Список\n☑ Один\n☐ Два',
};

test('numbered list Enter increments adjacent rows while preserving indentation', () => {
  const first = '  9) Рядок';
  const value = first + '\n  10. Далі\n11. Інший блок';
  const next = noteContinue(selection(value, first.length));
  const enter = first + '\n  10. ';
  assert.deepEqual(next, selection(enter + '\n  11. Далі\n11. Інший блок', enter.length));
  assert.deepEqual(noteContinue(selection('• Текст\n• ')), selection('• Текст\n'));
  assert.deepEqual(noteContinue(selection('☑ Так')), selection('☑ Так\n☐ '));
  assert.equal(noteContinue(selection('Поза списком')), null);
});

test('formatting skips a trailing unselected row and toggles back to plain text', () => {
  const text = '1. Перший\nДругий\nТретій\nЧетвертий';
  const start = text.indexOf('Другий');
  const end = text.indexOf('Четвертий');
  const result = noteFormat(selection(text, start, end), 'number');
  assert.equal(result.value, '1. Перший\n2. Другий\n3. Третій\nЧетвертий');
  assert.equal(noteFormat(result, 'number').value, text);
  assert.equal(noteFormat(selection('☑ Один\nДва', 0, 10), 'check').value, '☑ Один\n☐ Два');
  assert.deepEqual(noteLine('  - план'), { kind: 'bullet', indent: '  ', mark: '-', text: 'план' });
  assert.deepEqual(insertText(selection('План А', 5, 6), 'Б'), selection('План Б'));
});

test('reading mode checkbox offsets use textarea indices even after emoji and blank lines', () => {
  const text = '😀\n\nОпис\n   ☐ Перший\n☑Другий\n\nКінець';
  const blocks = reviewBlocks(text);
  assert.deepEqual(blocks.map((block) => block.text), ['😀\n\nОпис', 'Перший', 'Другий', '\nКінець']);
  const edited = toggleCheck(selection(text), blocks[1].offset);
  assert.deepEqual(checklistProgress(edited.value), { total: 2, done: 2 });
  assert.deepEqual(toggleCheck(edited, blocks[1].offset), selection(text));
  assert.equal(toggleCheck(edited, blocks[0].offset), null);
});

test('a folder rename keeps its identifier, deleting the folder preserves its notes', () => {
  const original = putFolder([], undefined, 'list', '  Моя   папка ', time);
  assert.equal(original[0].name, 'Моя папка');
  assert.throws(() => putFolder(original, undefined, 'another', 'МОЯ ПАПКА', time));
  const folders = putFolder(original, original[0], 'list', 'Інша', time);
  assert.equal(folders[0].id, note.folderId);
  const result = removeFolder({ folders, notes: [note] }, 'list');
  assert.deepEqual(result, { folders: [], notes: [{ ...note, folderId: null }] });
  assert.equal(note.folderId, 'list');
});

test('newer pinned entries sort first, filtered previews are short', () => {
  const older = { ...note, id: 'older', updatedAt: '2026-01-01T08:00:00.000Z', pinned: true };
  const newer = { ...note, id: 'newer', pinned: true, folderId: null };
  const notes = [note, older, newer];
  assert.deepEqual(notesForFolder(notes, null), [newer, older, note]);
  assert.deepEqual(notesForFolder(notes, 'list'), [older, note]);
  assert.deepEqual(notePreview(note), { title: 'Список', preview: '☑ Один · ☐ Два' });
  assert.equal(notePreview({ ...note, body: 'А'.repeat(100000) }).title.length, 350);
});

test('saving after a refresh detects a conflicting edit or deletion', () => {
  const edited = prepareNote({ ...note, title: 'Назва\nнотатки', body: 'Один\r\nДва\u202e' }, time);
  assert.equal(edited.title, 'Назва нотатки');
  assert.equal(edited.body, 'Один\nДва');
  checkNoteVersion([{ ...note }], note.id, note);
  assert.throws(() => checkNoteVersion([edited], note.id, note), { code: 'CONFLICT' });
  assert.throws(() => checkNoteVersion([], note.id, note), { code: 'CONFLICT' });
});
