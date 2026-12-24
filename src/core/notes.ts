import { normalizeFolderName, sanitizeText } from './domain.ts';
import type { Folder, Note, Workspace } from './model.ts';

function conflict(message: string): never {
  throw Object.assign(new Error(message), { code: 'CONFLICT' });
}

/** Compare to the opened version. A folder write can refresh the session mid-edit. */
export function checkNoteVersion(notes: Note[], id: string, original: Note | undefined) {
  const latest = notes.find((item) => item.id === id);
  if (latest !== original && JSON.stringify(latest) !== JSON.stringify(original)) {
    conflict('Нотатку вже змінено. Збережи свій варіант окремо або відкинь незбережені зміни.');
  }
}

export function prepareNote(draft: Note, updatedAt: string): Note {
  return {
    ...draft,
    title: sanitizeText(draft.title, { singleLine: true }),
    body: sanitizeText(draft.body),
    updatedAt,
  };
}

export function notePreview(note: Note) {
  const lines = note.body.trim().slice(0, 350).split('\n');
  const title = note.title.trim() || lines.shift() || 'Без назви';
  return { title, preview: lines.map((line) => line.trim()).filter(Boolean).join(' · ') };
}

export function notesForFolder(notes: Note[], folderId: string | null) {
  return notes
    .filter((note) => !folderId || note.folderId === folderId)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

export function putFolder(folders: Folder[], existing: Folder | undefined, id: string, raw: string, now: string): Folder[] {
  const name = normalizeFolderName(raw);
  if (folders.some((folder) => folder.id !== id && folder.name.toLocaleLowerCase('uk') === name.toLocaleLowerCase('uk'))) {
    throw new Error('Папка з такою назвою вже існує.');
  }
  if (!existing) return [...folders, { id, name, createdAt: now, updatedAt: now }];
  if (!folders.some((folder) => folder.id === id && folder.updatedAt === existing.updatedAt)) {
    conflict('Папку вже змінено. Закрий діалог й перевір актуальну назву.');
  }
  return folders.map((folder) => folder.id === id ? { ...folder, name, updatedAt: now } : folder);
}

export function removeFolder({ folders, notes }: Pick<Workspace, 'folders' | 'notes'>, id: string) {
  return {
    folders: folders.filter((folder) => folder.id !== id),
    notes: notes.map((note) => note.folderId === id ? { ...note, folderId: null } : note),
  };
}
