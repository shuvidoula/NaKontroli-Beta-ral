import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { Folder, Note } from '../../core/model.ts';
import { localTime } from '../../core/domain.ts';
import { notePreview, notesForFolder } from '../../core/notes.ts';
import { checklistProgress } from '../../core/noteTools.ts';
import { Dropdown, Icon, useWorkspace } from '../../ui/kit.tsx';
import { FolderDialog } from './FolderDialog.tsx';
import { NoteEditor } from './NoteEditor.tsx';

const dateFormatter = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
const pageSize = 60;

function NoteCard({ note, folder, onOpen }: { note: Note; folder?: Folder; onOpen: () => void }) {
  const { title, preview } = notePreview(note);
  const date = new Date(note.updatedAt);
  const checks = checklistProgress(note.body);
  return (
    <button type="button" className="note-card" data-note-id={note.id} onClick={onOpen}>
      <span className="note-card-meta">
        {note.pinned && <Icon name="pin" className="icon note-pin-icon" />}
        {dateFormatter.format(date)} · {localTime(date)}
        {folder && <span className="note-folder-badge">{folder.name}</span>}
        {checks.total > 0 && <span className="note-check-badge">✓ {checks.done}/{checks.total}</span>}
      </span>
      <strong>{title}</strong>
      {preview && <span className="note-card-preview">{preview}</span>}
    </button>
  );
}

export function Notes({ active, createToken }: { active: boolean; createToken: number }) {
  const { session } = useWorkspace();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [limit, setLimit] = useState(pageSize);
  // undefined closes a dialog, null opens a new record.
  const [editor, setEditor] = useState<Note | null>();
  const [folderDialog, setFolderDialog] = useState<Folder | null>();
  const lastCreate = useRef(createToken);

  useLayoutEffect(() => {
    if (lastCreate.current === createToken) return;
    lastCreate.current = createToken;
    if (active) setEditor(null);
  }, [active, createToken]);

  if (!active && editor === undefined && folderDialog === undefined) {
    return <section id="notes-view" hidden aria-label="Нотатки" />;
  }

  const folders = new Map(session.folders.map((folder) => [folder.id, folder]));
  const selected = folderId ? folders.get(folderId) : undefined;
  const counts = new Map<string, number>();
  for (const { folderId: id } of session.notes) {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const options = [
    { value: 'all', title: 'Усі нотатки', badge: String(session.notes.length) },
    ...session.folders.map(({ id, name }) => ({ value: id, title: name, badge: String(counts.get(id) ?? 0) })),
  ];
  const notes = notesForFolder(session.notes, selected?.id ?? null);

  function select(id: string | null) {
    setFolderId(id === 'all' ? null : id);
    setLimit(pageSize);
  }

  return (
    <section id="notes-view" hidden={!active} aria-label="Нотатки">
      <div className="folder-bar-wrap">
        <Dropdown id="notes-filter" icon="folder" label="Вибір папки нотаток" className="folder-dropdown"
          compact value={selected?.id ?? 'all'} options={options} onChange={select} />
        <div className="folder-bar-actions">
          <button id="edit-folder-button" className="folder-action-btn" type="button" hidden={!selected}
            aria-label="Редагувати поточну папку" title="Перейменувати або видалити папку"
            onClick={() => setFolderDialog(selected)}><Icon name="edit" /></button>
          <button id="add-folder-button" className="folder-add-chip" type="button" aria-label="Нова папка"
            title="Створити папку" onClick={() => setFolderDialog(null)}><Icon name="plus" /><span>Папка</span></button>
        </div>
      </div>
      <div id="note-list" className="note-list">
        {notes.slice(0, limit).map((note, index) => (
          <Fragment key={note.id}>
            {note.pinned !== notes[index - 1]?.pinned && (
              <h2 className="note-group-heading">{note.pinned ? 'Закріплені' : 'Записи'}</h2>
            )}
            <NoteCard note={note} folder={!selected && note.folderId ? folders.get(note.folderId) : undefined}
              onOpen={() => setEditor(note)} />
          </Fragment>
        ))}
        {notes.length > limit && (
          <button className="btn btn-quiet note-more-btn" type="button" onClick={() => setLimit(limit + pageSize)}>
            Показати ще нотатки
          </button>
        )}
      </div>
      <div id="notes-empty" className="empty-state" hidden={notes.length > 0}>
        <div className="empty-icon"><Icon name="note" /></div>
        <h2 id="notes-empty-title">{selected ? `У папці «${selected.name}» порожньо` : 'Польовий нотатник'}</h2>
        <p id="notes-empty-text">Натисни великий «+» внизу — записи зберігаються автоматично.</p>
      </div>
      {editor !== undefined && (
        <NoteEditor original={editor} folderId={selected?.id ?? null}
          onClose={(copied) => { setEditor(undefined); if (copied) select(null); }} />
      )}
      {folderDialog !== undefined && (
        <FolderDialog existing={folderDialog ?? undefined} onClose={() => setFolderDialog(undefined)}
          onChange={(id) => { setFolderDialog(undefined); select(id); }} />
      )}
    </section>
  );
}
