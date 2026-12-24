import { useLayoutEffect, useRef, useState } from 'react';
import type { Contact } from '../core/model.ts';
import { putContact, removeContact } from '../core/contacts.ts';
import { Icon, Modal, useWorkspace } from '../ui/kit.tsx';
import { useReorder } from '../ui/useReorder.ts';

function ContactDialog({ contact, onClose }: { contact: Contact | null; onClose: () => void }) {
  const { session, confirm, toast, save } = useWorkspace();
  const [line1, setLine1] = useState(contact?.line1 ?? '');
  const [line2, setLine2] = useState(contact?.line2 ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(deleting = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (contact && !session.contacts.some((c) => c.id === contact.id && c.updatedAt === contact.updatedAt)) {
        throw new Error('Контакт змінився. Закрий це вікно й перевір список.');
      }
      if (deleting && contact) {
        const decision = await confirm({
          title: `Видалити «${contact.line1}» зі списку?`,
          text: 'Задачі залишаться. Можна прибрати нікнейм і примітку з пов’язаних задач та повторів або залишити їх там. Текст самих задач і нотаток не зміниться.',
          submitLabel: 'Видалити й прибрати дані з задач',
          secondaryLabel: 'Видалити лише з книги',
        });
        if (decision === 'cancel') return;
        await save(removeContact(session, contact.id, decision === 'submit'));
        toast('Контакт видалено');
      } else {
        const contacts = putContact(session.contacts, contact?.id ?? crypto.randomUUID(), line1, line2, new Date().toISOString());
        await save({ contacts });
        toast(contact ? 'Контакт оновлено' : 'Особу додано до книги підлеглих');
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти зміни.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal id="contact-dialog" labelledBy="contact-dialog-title" initialFocus="#contact-line1"
      onClose={() => { if (!busy) onClose(); }}>
      <form id="contact-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="sheet-handle" />
        <div className="eyebrow">КОНТАКТИ · ОСОБА</div>
        <h2 id="contact-dialog-title">{contact ? 'Редагувати особу' : 'Нова особа'}</h2>
        <label className="form-label" htmlFor="contact-line1">Рядок 1 — Нікнейм</label>
        <input id="contact-line1" className="form-control" type="text" maxLength={80} required readOnly={busy}
          placeholder="Позивний або нікнейм…" spellCheck={false} autoComplete="off" autoCorrect="off"
          data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false"
          value={line1} onChange={(event) => setLine1(event.currentTarget.value)} />
        <label className="form-label" htmlFor="contact-line2">Рядок 2 — Додаткова інформація</label>
        <input id="contact-line2" className="form-control" type="text" maxLength={120} readOnly={busy}
          placeholder="Напрямок, роль або примітка (необов’язково)…" spellCheck={false} autoComplete="off" autoCorrect="off"
          data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false"
          value={line2} onChange={(event) => setLine2(event.currentTarget.value)} />
        <p className="form-error" role="alert">{error}</p>
        <button className="btn btn-primary primary-wide" type="submit" disabled={busy}>Готово<Icon name="check" /></button>
        <button id="delete-contact-button" className="btn btn-quiet danger-text" type="button" hidden={!contact}
          disabled={busy} onClick={() => void submit(true)}>Видалити особу зі списку</button>
        <button className="btn btn-quiet" type="button" data-close="" disabled={busy} onClick={onClose}>Скасувати</button>
      </form>
    </Modal>
  );
}

export function Contacts({ active, createToken }: { active: boolean; createToken: number }) {
  const { session, save, toast } = useWorkspace();
  const [editor, setEditor] = useState<Contact | null>();
  const [ordering, setOrdering] = useState(false);
  const lastCreate = useRef(createToken);
  const list = useRef<HTMLOListElement>(null);

  useLayoutEffect(() => {
    if (lastCreate.current === createToken) return;
    lastCreate.current = createToken;
    if (active) setEditor(null);
  }, [active, createToken]);

  async function move(id: string, index: number) {
    if (ordering) return;
    const contacts = session.contacts.slice();
    const from = contacts.findIndex((item) => item.id === id);
    if (from < 0 || index < 0 || index >= contacts.length) return;
    contacts.splice(index, 0, ...contacts.splice(from, 1));
    setOrdering(true);
    try {
      await save({ contacts });
      toast('Послідовність контактів збережено');
      requestAnimationFrame(() => {
        const handle = list.current?.children[index]?.querySelector<HTMLElement>('.contact-drag-handle');
        if (handle && !document.querySelector('dialog[open]')) {
          handle.focus({ preventScroll: true });
          handle.scrollIntoView({ block: 'nearest' });
        }
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не вдалося зберегти порядок.', true);
    } finally {
      setOrdering(false);
    }
  }

  const { contacts } = session;
  const reorder = useReorder(contacts.map((item) => item.id), move);
  return (
    <section id="contacts-view" className="space-view-clean" hidden={!active} aria-label="Книга підлеглих">
      <p id="contacts-hint" className="helper-note contacts-hint" hidden={contacts.length < 2}>
        Затисни картку пальцем або мишкою (чи за ручку зліва) й перетягни, щоб змінити послідовність.
      </p>
      <div className="contacts-panel">
        <ol id="contacts-list" className="contacts-list" ref={list} aria-busy={ordering}>
          {active && contacts.map((contact, index) => (
            <li key={contact.id} data-contact-id={contact.id} data-sort-id={contact.id}
              className={reorder.dragging === contact.id ? 'contact-row is-dragging' : 'contact-row'}>
              <button type="button" className="contact-drag-handle" aria-describedby="contact-drag-help"
                aria-label={`Перемістити контакт ${index + 1} — ${contact.line1}`} disabled={ordering}
                {...reorder.handleProps(contact.id)}><Icon name="grip" /></button>
              <div className="contact-copy" {...reorder.holdProps(contact.id)}
                onClick={() => { if (!ordering) setEditor(contact); }}>
                <strong className="contact-line1">{contact.line1}</strong>
                {contact.line2 && <span className="contact-line2">{contact.line2}</span>}
              </div>
              <button type="button" className="contact-edit-btn" title="Редагувати"
                aria-label={`Редагувати ${contact.line1}`} onClick={() => setEditor(contact)}><Icon name="edit" /></button>
            </li>
          ))}
        </ol>
      </div>
      <div id="contacts-empty" className="empty-state compact-empty" hidden={contacts.length > 0}>
        <div className="empty-icon"><Icon name="user" /></div>
        <h2>Книга підлеглих порожня</h2>
        <p>Натисни великий «+» внизу, щоб додати першу особу (нікнейм і примітку).</p>
      </div>
      <span id="contact-reorder-status" className="visually-hidden" role="status" aria-live="polite">{reorder.status}</span>
      <span id="contact-drag-help" className="visually-hidden">Затисни контакт або скористайся стрілками вгору й вниз для зміни порядку.</span>
      {editor !== undefined && <ContactDialog contact={editor} onClose={() => setEditor(undefined)} />}
    </section>
  );
}
