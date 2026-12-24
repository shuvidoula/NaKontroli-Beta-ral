import { useLayoutEffect, useRef, useState } from 'react';
import { checklistProgress, reviewBlocks } from '../../core/noteTools.ts';
import { Dropdown, Icon, Modal, useWorkspace } from '../../ui/kit.tsx';
import { FolderDialog } from './FolderDialog.tsx';
import { useNoteBuffer } from './useNoteBuffer.ts';
import type { NoteTool } from './useNoteBuffer.ts';
import { useNoteDraft } from './useNoteDraft.ts';
import type { NoteEditorProps } from './useNoteDraft.ts';

const tools: [NoteTool, string, string][] = [
  ['undo', 'undo', 'Скасувати дію'],
  ['redo', 'redo', 'Повторити дію'],
  ['number', 'number', 'Нумерований список'],
  ['bullet', 'bullet', 'Маркований список'],
  ['check', 'checklist', 'Чекліст'],
  ['time', 'clock', 'Вставити поточний час'],
];

const inputAttributes = {
  spellCheck: false, autoComplete: 'off', autoCorrect: 'off',
  'data-gramm': 'false', 'data-gramm_editor': 'false', 'data-enable-grammarly': 'false',
};

export function NoteEditor(props: NoteEditorProps) {
  const { session } = useWorkspace();
  const { draft, saved, busy, update, finish, setError, autosave, status, conflict, message } = useNoteDraft(props);
  const [reading, setReading] = useState(() => !!(draft.title.trim() || draft.body.trim()));
  const [addingFolder, setAddingFolder] = useState(false);
  const discard = useRef<HTMLButtonElement>(null);
  const buffer = useNoteBuffer(draft.body, (body) => update({ body }),
    () => setError('Досягнуто ліміту у 100 000 символів.'));
  const { input } = buffer;
  const title = draft.title.trim();
  const progress = checklistProgress(draft.body);
  const pinLabel = draft.pinned ? 'Відкріпити нотатку' : 'Закріпити нотатку';
  const folder = session.folders.find((item) => item.id === draft.folderId);
  const folders = [
    { value: '', title: 'Без папки (в «Усіх»)' },
    ...session.folders.map((item) => ({ value: item.id, title: item.name })),
  ];

  useLayoutEffect(() => {
    if (!reading) input.current?.focus({ preventScroll: true });
  }, [reading, input]);

  useLayoutEffect(() => {
    if (autosave.error) discard.current?.scrollIntoView({ block: 'nearest' });
  }, [autosave.error]);

  return (
    <>
      <Modal id="note-dialog" className="creator-dialog" labelledBy="note-dialog-heading"
        initialFocus={reading ? '#note-mode-edit' : '#note-body'} onClose={() => void finish('done')}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && (event.metaKey || event.ctrlKey) && !event.altKey &&
              (event.code === 'KeyS' || event.key === 'Enter')) {
            event.preventDefault();
            void finish('done');
          }
        }}>
        <div className="creator-card">
          <div className="sheet-handle" />
          <div className="creator-head">
            <div className="creator-title-stack">
              <h2 id="note-dialog-heading">Нотатка</h2>
              <span id="note-save-status" className={'creator-save-status ' + autosave.state}
                role="status" aria-live="polite">{status}</span>
            </div>
            <div className="creator-head-right">
              <div id="note-mode-switch" className="note-mode-switch" role="group" aria-label="Режим нотатки">
                <button id="note-mode-edit" className="note-mode-btn" type="button" aria-pressed={!reading}
                  disabled={busy} onClick={() => setReading(false)}><Icon name="edit" /><span>Писати</span></button>
                <button id="note-mode-read" className="note-mode-btn" type="button" aria-pressed={reading}
                  disabled={busy} onClick={() => setReading(true)}><Icon name="read" /><span>Читати</span></button>
              </div>
              <button id="note-pin-button" className="creator-icon-btn" type="button" aria-pressed={draft.pinned}
                title={pinLabel} aria-label={pinLabel} disabled={busy} onClick={() => update({ pinned: !draft.pinned })}>
                <Icon name="pin" />
              </button>
            </div>
          </div>

          <div id="note-scroll-body" className="creator-scroll-body">
            <div id="note-folder-row" className="note-folder-row" hidden={reading}>
              <Dropdown id="note-folder" icon="folder" label="Папка нотатки" className="folder-dropdown" compact
                disabled={busy} options={folders} value={folder?.id ?? ''}
                onChange={(id) => update({ folderId: id || null })} />
              <button id="note-add-folder-btn" className="btn note-folder-add-btn" type="button"
                title="Створити нову папку" aria-label="Створити нову папку" disabled={busy}
                onClick={() => setAddingFolder(true)}><Icon name="plus" /></button>
            </div>
            <div id="note-toolbar" className="note-tools" role="group" aria-label="Форматування нотатки"
              hidden={reading} onMouseDown={(event) => event.preventDefault()}
              onPointerDown={(event) => { if (document.activeElement === input.current) event.preventDefault(); }}>
              {tools.map(([action, icon, label]) => (
                <button key={action} type="button" data-note-tool={action} aria-label={label} title={label}
                  disabled={busy || ((action === 'undo' || action === 'redo') && !buffer.history[action])}
                  onClick={() => buffer.tool(action)}><Icon name={icon} /></button>
              ))}
            </div>

            <div id="note-paper" className={reading ? 'note-paper is-reading-paper' : 'note-paper'} translate="no">
              <div id="note-reading-meta" className="note-reading-meta" hidden={!reading || !folder}>
                <span id="note-reading-folder" className="note-folder-badge">
                  <Icon name="folder" /><span id="note-reading-folder-name">{folder?.name}</span>
                </span>
              </div>
              <h3 id="note-reading-title" className="note-reading-title" hidden={!reading || !title}>{title}</h3>
              <input {...inputAttributes} id="note-title" type="text" maxLength={160} hidden={reading} readOnly={busy}
                placeholder="Назва (необов’язково)" aria-label="Назва нотатки" value={draft.title}
                onChange={(event) => update({ title: event.currentTarget.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    input.current?.focus({ preventScroll: true });
                  }
                }} />
              <textarea {...inputAttributes} ref={input} id="note-body" maxLength={100000} hidden={reading}
                placeholder="Пиши тут — усе зберігається автоматично…" aria-label="Текст нотатки"
                value={draft.body} readOnly={busy} onChange={buffer.onChange} onKeyDown={buffer.onKeyDown}
                onClick={buffer.onClick} />
              <div id="note-review" className="note-review" hidden={!reading}>
                {reading && (!draft.body.trim() && !title
                  ? <p className="note-empty-reading">Нотатка порожня. Перемкни на «Писати», щоб додати текст.</p>
                  : reviewBlocks(draft.body).map((row) => row.kind === 'text'
                    ? <p key={row.offset}>{row.text}</p>
                    : <button key={row.offset} className="note-step-btn" type="button" data-check-offset={row.offset}
                        role="checkbox" aria-checked={row.done} disabled={busy} onClick={() => buffer.toggle(row.offset)}>
                        <span className="note-step-box"><Icon name="check" /></span>
                        <span className="note-step-text">{row.text}</span>
                      </button>))}
              </div>
            </div>

            <p id="note-panel-error" className="form-error" role="alert">{message}</p>
            <button id="copy-note" className="btn btn-outline-olive primary-wide" type="button" hidden={!conflict}
              disabled={busy} onClick={() => void finish('copy')}>Зберегти окремою нотаткою</button>
            <button ref={discard} id="discard-note" className="btn btn-quiet danger-text" type="button"
              hidden={!autosave.error} disabled={busy} onClick={() => void finish('discard')}>Відкинути незбережені зміни</button>
          </div>

          <div className="creator-footer">
            <div id="note-footer-actions" className="note-footer-actions" hidden={reading && !progress.total}>
              <span id="note-check-progress" className="subtle-tag" hidden={!progress.total}>
                Пункти {progress.done}/{progress.total}
              </span>
              <button id="delete-note-button" type="button" className="btn-note-delete danger-text" hidden={reading}
                disabled={busy || !saved} aria-label="Видалити нотатку" title="Видалити нотатку"
                onClick={() => void finish('delete')}><Icon name="trash" /></button>
            </div>
            <button id="note-done-button" className="btn btn-primary primary-wide creator-done-large" type="button"
              disabled={busy} onClick={() => void finish('done')}>Готово<Icon name="check" /></button>
          </div>
        </div>
      </Modal>
      {addingFolder && (
        <FolderDialog onClose={() => setAddingFolder(false)}
          onChange={(folderId) => { update({ folderId }); setAddingFolder(false); }} />
      )}
    </>
  );
}
