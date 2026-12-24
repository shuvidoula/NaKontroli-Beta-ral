import { useRef, useState } from 'react';
import type { Note } from '../../core/model.ts';
import { checkNoteVersion, prepareNote } from '../../core/notes.ts';
import { useWorkspace } from '../../ui/kit.tsx';
import { useAutosave } from '../../ui/useAutosave.ts';

export interface NoteEditorProps {
  original: Note | null;
  folderId: string | null;
  onClose: (copied?: boolean) => void;
}

function blankNote(folderId: string | null): Note {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now, folderId, title: '', body: '', pinned: false };
}

export function useNoteDraft({ original, folderId, onClose }: NoteEditorProps) {
  const { session, save, reload, toast, confirm } = useWorkspace();
  const [draft, setDraft] = useState(() => original ?? blankNote(folderId));
  const current = useRef(draft);
  const baseline = useRef(original ?? undefined);
  const [saved, setSaved] = useState(!!original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const autosave = useAutosave(async () => {
    const note = prepareNote(current.current, new Date().toISOString());
    checkNoteVersion(session.notes, note.id, baseline.current);
    const others = session.notes.filter((item) => item.id !== note.id);

    // Erasing a fresh draft also clears its autosaved copy. Previously opened notes are retained.
    if (!original && !note.title.trim() && !note.body.trim()) {
      if (baseline.current) await save({ notes: others });
      baseline.current = undefined;
      setSaved(false);
      return;
    }
    await save({ notes: [note, ...others] });
    baseline.current = session.notes.find((item) => item.id === note.id);
    setSaved(true);
  }, original?.updatedAt);

  function update(changes: Partial<Pick<Note, 'title' | 'body' | 'folderId' | 'pinned'>>) {
    if (busy) return;
    current.current = { ...current.current, ...changes };
    setDraft(current.current);
    setError('');
    autosave.markDirty();
  }

  async function finish(action: 'done' | 'delete' | 'copy' | 'discard') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'discard') {
        const decision = await confirm({
          title: 'Відкинути незбережені зміни?',
          text: 'Редактор закриється. Остання збережена версія залишиться в сховищі.',
          submitLabel: 'Відкинути зміни',
        });
        if (decision !== 'submit') return;
        await autosave.cancel();
        try {
          await reload();
        } catch {
          toast('Зміни відкинуто. Не вдалося оновити список нотаток.', true);
        }
      } else if (action === 'copy') {
        // Keep the failed edit dirty until the copy has actually committed.
        const now = new Date().toISOString();
        const copy = prepareNote({ ...current.current, id: crypto.randomUUID(), createdAt: now }, now);
        await save({ notes: [copy, ...session.notes] });
        await autosave.cancel();
        toast('Твою версію збережено окремою нотаткою');
      } else if (action === 'delete') {
        const decision = await confirm({
          title: 'Видалити нотатку?',
          text: 'Відновити текст після видалення неможливо.',
          submitLabel: 'Видалити',
        });
        if (decision !== 'submit') return;
        await autosave.flush();
        checkNoteVersion(session.notes, draft.id, baseline.current);
        await save({ notes: session.notes.filter((item) => item.id !== draft.id) });
        toast('Нотатку видалено');
      } else {
        await autosave.flush();
      }
      onClose(action === 'copy');
    } catch (cause) {
      if (action !== 'done') setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти зміни.');
    } finally {
      setBusy(false);
    }
  }

  const conflict = autosave.error && 'code' in autosave.error && autosave.error.code === 'CONFLICT';
  const message = error || (conflict
    ? 'Записи змінилися в іншій вкладці. Твій текст залишився в редакторі. Можеш зберегти його окремо.'
    : autosave.error?.message);
  const status = !saved && autosave.state === 'saved' ? 'Автозбереження' : autosave.status;
  return { draft, saved, busy, update, finish, setError, autosave, status, conflict, message };
}
