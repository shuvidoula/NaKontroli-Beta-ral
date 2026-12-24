import { useEffect, useRef, useState } from 'react';
import { addDays, localToday, parseDate, relativeDate, sanitizeText } from '../../core/domain.ts';
import type { Task } from '../../core/model.ts';
import {
  ARCHIVED_ASSIGNEE, changeDate, collectSteps, deleteTaskChange, parameterError, planTaskSave, repeatLabel,
  startTaskDraft, type TaskDraft,
} from '../../core/taskDraft.ts';
import { Dropdown, Icon, Modal, useWorkspace } from '../../ui/kit.tsx';
import { useAutosave } from '../../ui/useAutosave.ts';
import { saveShortcut, showPicker, TaskParameters } from './TaskParameters.tsx';
import { textInputProps } from './TaskSteps.tsx';

interface TaskEditorProps {
  task: Task | null;
  delegated: boolean;
  through: string;
  onClose: () => void;
  onReveal: (date: string) => void;
}

function AssigneePicker({ draft, onSelect }: { draft: TaskDraft; onSelect: (value: string) => void }) {
  const { session } = useWorkspace();
  const options = [
    { value: '', title: 'Без виконавця', sub: '', danger: true },
    ...(draft.archivedLabel
      ? [{ value: ARCHIVED_ASSIGNEE, title: draft.archivedLabel, sub: draft.archivedSub }]
      : []),
    ...session.contacts.map(c => ({ value: c.id, title: c.line1, sub: c.line2 })),
  ];
  const selected = options.find(o => o.value === draft.assigneeId);
  return (
    <div id="task-assignee-section">
      <div className="field-header-row">
        <span className="form-label">Виконавець</span>
        <span id="assignee-status" className={`field-status-hint ${selected?.value ? 'active-hint' : 'warn-hint'}`}>
          {selected?.value ? selected.sub || 'Виконавця призначено' : 'Без виконавця'}
        </span>
      </div>
      <Dropdown id="task-contact" icon="user" label="Вибір виконавця" options={options}
        value={draft.assigneeId} onChange={onSelect} className="assignee-dropdown"
        emptyHint={session.contacts.length ? '' : 'Книга підлеглих порожня — додай осіб у Просторі.'} />
    </div>
  );
}

export function TaskEditor({ task, delegated, through, onClose, onReveal }: TaskEditorProps) {
  const { session, save, reload, confirm, toast } = useWorkspace();
  const [initial] = useState(() => startTaskDraft(task, delegated, session.routines));
  const [draft, setDraft] = useState(initial.draft);
  const [cursor, setCursor] = useState(initial.cursor);
  // Keep the latest values available to pagehide and queued saves before React paints.
  const draftRef = useRef(draft);
  const cursorRef = useRef(cursor);
  const [params, setParams] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const panelError = useRef<HTMLParagraphElement>(null);

  const autosave = useAutosave(async () => {
    const result = planTaskSave(session, draftRef.current, cursorRef.current, through);
    if (result.changes) await save(result.changes);
    cursorRef.current = result.cursor;
    setCursor(result.cursor);
    if (result.revealDate) onReveal(result.revealDate);
  }, task?.updatedAt);

  function update(changes: Partial<TaskDraft>) {
    draftRef.current = { ...draftRef.current, ...changes };
    setDraft(draftRef.current);
    setError('');
    autosave.markDirty();
  }

  function changeDay(date: string) {
    update(changeDate(draftRef.current, date));
  }

  function advanceDay() {
    try { changeDay(addDays(draft.date || localToday())); }
    catch (ex) { setError(ex instanceof Error ? ex.message : 'Перевір дату.'); }
  }

  const title = sanitizeText(draft.title).trim();
  const extraIssue = parameterError(draft);
  const validDate = Boolean(parseDate(draft.date));
  const valid = Boolean(title && validDate && !extraIssue);
  const saveFailure = autosave.state === 'error' && (valid || (!title && draft.fresh));
  const message = error || (saveFailure ? autosave.error?.message : '');
  useEffect(() => {
    if (message && !params) panelError.current?.scrollIntoView({ block: 'nearest' });
  }, [message, params]);

  async function finish() {
    if (busy || params) return;
    if (!title && !draft.fresh) {
      setError('Введи назву задачі або видали її кнопкою нижче.');
      titleInput.current?.focus({ preventScroll: true });
      return;
    }
    if (title && !validDate) {
      setError('Вибери коректну дату задачі.');
      dateInput.current?.focus();
      return;
    }
    if (title && extraIssue) {
      setParams(true);
      return;
    }
    setBusy(true);
    try {
      await autosave.flush();
      onClose();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Не вдалося зберегти задачу.');
      setBusy(false);
    }
  }

  async function discard() {
    if (busy) return;
    setBusy(true);
    try {
      const choice = await confirm({
        title: 'Відкинути незбережені зміни?',
        text: 'Редактор закриється. Остання збережена версія залишиться в сховищі.',
        submitLabel: 'Відкинути зміни',
      });
      if (choice !== 'submit') return;
      await autosave.cancel();
      await reload();
      onClose();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Не вдалося оновити задачі.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      if (valid) await autosave.flush();
      const current = cursorRef.current;
      if (!current.saved) return;
      const canSkip = !draft.fresh && current.recurring &&
        session.tasks.some(t => t.id === current.taskId && t.routineId === current.routineId);
      const choice = await confirm(current.recurring ? {
        title: 'Видалити повторювану задачу?',
        text: canSkip
          ? 'Можеш прибрати задачу лише на цей день або видалити весь повтор. Виконані задачі залишаться в історії.'
          : 'Майбутні повторення зникнуть, а вже виконані задачі залишаться в історії.',
        submitLabel: 'Видалити весь повтор',
        secondaryLabel: canSkip ? 'Лише на цей день' : undefined,
      } : {
        title: 'Видалити задачу?', text: 'Цю дію неможливо скасувати.', submitLabel: 'Видалити',
      });
      if (choice === 'cancel') return;
      await autosave.cancel();
      const entire = current.recurring && choice === 'submit';
      await save(deleteTaskChange(session, current, entire ? 'series' : 'one'));
      onClose();
      toast(entire ? 'Повтор видалено' : canSkip ? 'Прибрано лише на цей день' : 'Задачу видалено');
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Не вдалося видалити задачу.');
    } finally {
      setBusy(false);
    }
  }

  const previous = session.routines.find(rule => rule.id === cursor.routineId);
  const repeatText = repeatLabel(draft, previous);
  const stepCount = collectSteps(draft).length;
  const summary = [
    draft.time === null ? null : draft.time || 'Час не вказано',
    stepCount ? `Етапи: ${stepCount}` : null,
    draft.repeat !== 'off' ? repeatText : null,
  ].filter(Boolean).join(' · ');
  const heading = draft.fresh
    ? draft.delegated ? 'Задача підлеглому' : 'Моя задача'
    : draft.delegated ? 'Редагувати доручення' : 'Редагувати задачу';
  const status = autosave.state === 'error' && !saveFailure
    ? !title ? 'Введи назву задачі' : !validDate ? 'Перевір дату' : 'Перевір параметри'
    : !cursor.saved && autosave.state === 'saved' ? 'Автозбереження' : autosave.status;

  return (
    <>
      <Modal id="task-dialog" className="creator-dialog" labelledBy="task-dialog-heading"
        onClose={finish} initialFocus="#task-title">
        <div className="creator-card" onKeyDown={event => saveShortcut(event, finish)} inert={busy}>
          <div className="creator-head">
            <div className="creator-title-stack">
              <h2 id="task-dialog-heading">{heading}</h2>
              <span id="task-save-status" className={`creator-save-status ${autosave.state}`}
                role="status" aria-live="polite">{status}</span>
            </div>
          </div>
          <div id="task-scroll-body" className="creator-scroll-body">
            {draft.delegated && <AssigneePicker draft={draft} onSelect={assigneeId => update({ assigneeId })} />}
            <label className="form-label" htmlFor="task-title">Що потрібно зробити?</label>
            <textarea id="task-title" className="form-control task-textarea" ref={titleInput} rows={5}
              maxLength={500} placeholder="Коротко про головне…" {...textInputProps} value={draft.title}
              onChange={event => update({ title: event.currentTarget.value })} />
            <div className="field-header-row">
              <label className="form-label" htmlFor="task-date">Дата</label>
              <span id="date-relative" className="field-status-hint">{validDate ? relativeDate(draft.date) : ''}</span>
            </div>
            <div className="date-control">
              <div className="date-input-wrap">
                <Icon name="calendar" />
                <input id="task-date" className="form-control" ref={dateInput} type="date" min="0001-01-01"
                  max="9999-12-31" aria-label="Дата задачі" value={draft.date}
                  onChange={event => changeDay(event.currentTarget.value)}
                  onClick={event => showPicker(event.currentTarget)} />
              </div>
              <button id="next-day-button" className="btn day-button" type="button" aria-label="Додати один день"
                onClick={advanceDay}>+1 <span>день</span></button>
            </div>
            <button id="open-task-params-btn" className="params-trigger-btn" type="button" aria-haspopup="dialog"
              onClick={() => setParams(true)}>
              <Icon name="sliders" className="icon params-settings" />
              <span className="params-trigger-copy">
                <span className="params-trigger-lead">Додаткові параметри</span>
                <span id="task-params-hint" className={`params-trigger-hint${extraIssue ? ' warn-hint' : ''}`}>
                  {summary || 'Час · Етапи · Повтор'}
                </span>
              </span>
              <Icon name="chevron" className="icon params-arrow" />
            </button>
            <p ref={panelError} id="task-panel-error" className="form-error" role="alert">{message}</p>
            <button id="discard-task" className="btn btn-quiet danger-text" type="button"
              hidden={!saveFailure} onClick={discard}>Відкинути незбережені зміни</button>
          </div>
          <div className="creator-footer">
            <button id="delete-task-button" type="button" className="btn-note-delete danger-text"
              aria-label="Видалити задачу" title="Видалити задачу" disabled={!cursor.saved} onClick={remove}>
              <Icon name="trash" />
            </button>
            <button id="task-done-button" className="btn btn-primary primary-wide creator-done-large"
              type="button" onClick={finish}>Готово<Icon name="check" /></button>
          </div>
        </div>
      </Modal>
      {params && <TaskParameters draft={draft} update={update} onClose={() => setParams(false)}
        repeatText={repeatText} status={status} state={autosave.state} saveError={message || ''} />}
    </>
  );
}
