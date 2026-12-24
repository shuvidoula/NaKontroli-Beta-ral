import { useState } from 'react';
import type { Folder } from '../../core/model.ts';
import { putFolder, removeFolder } from '../../core/notes.ts';
import { Icon, Modal, useWorkspace } from '../../ui/kit.tsx';

interface FolderDialogProps {
  existing?: Folder;
  onClose: () => void;
  onChange: (id: string | null) => void;
}

export function FolderDialog({ existing, onClose, onChange }: FolderDialogProps) {
  const { session, save, confirm, toast } = useWorkspace();
  const [name, setName] = useState(existing?.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(deleting = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (deleting && existing) {
        const decision = await confirm({
          title: `Видалити папку «${existing.name}»?`,
          text: 'Самі нотатки не видаляться — вони залишаться доступними у вкладці «Усі».',
          submitLabel: 'Видалити',
        });
        if (decision !== 'submit') return;
        await save(removeFolder(session, existing.id));
        onChange(null);
        toast('Папку видалено, нотатки збережено');
      } else {
        const id = existing?.id ?? crypto.randomUUID();
        const folders = putFolder(session.folders, existing, id, name, new Date().toISOString());
        await save({ folders });
        onChange(id);
        toast(existing ? 'Папку перейменовано' : 'Папку створено');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти зміни.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal id="folder-dialog" labelledBy="folder-dialog-title" initialFocus="#folder-name-input"
      onClose={() => { if (!busy) onClose(); }}>
      <form id="folder-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="sheet-handle" />
        <div className="eyebrow">ОРГАНІЗАЦІЯ НОТАТОК</div>
        <h2 id="folder-dialog-title">{existing ? 'Редагувати папку' : 'Нова папка'}</h2>
        <label className="form-label" htmlFor="folder-name-input">Назва папки</label>
        <input id="folder-name-input" className="form-control" type="text" maxLength={40}
          placeholder="Наприклад, Робота, Плани, Ідеї" spellCheck={false} autoComplete="off"
          autoCorrect="off" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false"
          value={name} readOnly={busy} required onChange={(event) => setName(event.currentTarget.value)} />
        <p className="form-error" role="alert">{error}</p>
        <button className="btn btn-primary primary-wide" type="submit" disabled={busy}>
          Готово<Icon name="check" />
        </button>
        <button id="delete-folder-button" className="btn btn-quiet danger-text" type="button" hidden={!existing}
          disabled={busy} onClick={() => void submit(true)}>Видалити папку (нотатки залишаться в «Усіх»)</button>
        <button className="btn btn-quiet" type="button" disabled={busy} data-close="" onClick={onClose}>Скасувати</button>
      </form>
    </Modal>
  );
}
