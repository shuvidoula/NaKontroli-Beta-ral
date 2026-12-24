import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatDate } from '../../core/domain.ts';
import type { Task } from '../../core/model.ts';
import { formatRuleSummary } from '../../core/taskDraft.ts';
import { taskHistory } from '../../core/timeline.ts';
import { Icon, Modal, useWorkspace } from '../../ui/kit.tsx';
import { CompletedAt, CompletionTime, contactInfo, useCompletion } from './TaskRows.tsx';

function History({ task }: { task: Task }) {
  const [limit, setLimit] = useState(100);
  const events = useMemo(() => taskHistory(task), [task]);
  return (
    <details id="detail-history" className="completion-history" hidden={!events.length}>
      <summary>Історія виконання <span id="detail-history-count">{events.length}</span></summary>
      <ol id="detail-history-list">
        {events.slice(0, limit).map(({ title, at }, index) => (
          <li key={index}>
            <span className="completion-event-title">{title}</span>
            <CompletionTime at={at} />
          </li>
        ))}
      </ol>
      <button id="detail-history-more" className="btn btn-quiet" type="button" hidden={events.length <= limit}
        onClick={() => setLimit(limit + 100)}>Показати попередні події</button>
    </details>
  );
}

export function TaskDetail({ task: opened, onEdit, onClose, focusSteps = false }: {
  task: Task; onEdit: () => void; onClose: () => void; focusSteps?: boolean;
}) {
  const { session } = useWorkspace();
  const task = session.tasks.find(t => t.id === opened.id) ?? opened;
  const rule = session.routines.find(r => r.id === task.routineId);
  const info = contactInfo(task, session.contacts.find(c => c.id === task.contactId));
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const { busy, toggle } = useCompletion(setError);
  const list = useRef<HTMLOListElement>(null);
  const complete = task.steps.filter(s => s.done).length;
  const blocked = !task.done && complete < task.steps.length;

  function showNextStep() {
    const next = list.current?.querySelector<HTMLButtonElement>('button[aria-pressed="false"]');
    if (!next) return;
    setFeedback('Спочатку заверши всі етапи.');
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }

  useLayoutEffect(() => { if (focusSteps) showNextStep(); }, [focusSteps]);

  function change(stepId?: string) {
    if (busy) return;
    setFeedback('');
    setError('');
    if (!stepId && blocked) {
      showNextStep();
      return;
    }
    void toggle(task, stepId, updated => {
      if (!stepId) onClose();
      else if (task.done && !updated.done) setFeedback('Задачу повернуто в активні. Є невиконаний етап.');
    });
  }

  return (
    <Modal id="task-detail-dialog" className="creator-dialog" labelledBy="detail-heading"
      initialFocus="#detail-heading" onClose={() => { if (!busy) onClose(); }}>
      <div id="task-detail-content" className="detail-page" aria-busy={busy}>
        <header className="creator-head detail-head">
          <h2 id="detail-heading" tabIndex={-1}>{task.delegated ? 'Задача підлеглому' : 'Моя задача'}</h2>
          <span id="detail-state" className="subtle-tag">{task.done ? 'Виконана' : 'Активна'}</span>
        </header>
        <div id="detail-scroll-body" className="creator-scroll-body">
          <div className="detail-inner">
            <div id="detail-date">
              <Icon name="calendar" />{formatDate(task.date, { year: 'numeric' })} · {task.time || 'Протягом дня'}
              {task.routineId && ' · ' + formatRuleSummary(rule)}
            </div>
            <h3 id="detail-title">{task.title}</h3>
            <p id="detail-assignee" className={`detail-assignee${info?.unassigned ? ' unassigned' : ''}`} hidden={!info}>
              {info && <><Icon name="user" /><span>{info.name}{info.sub && <small> · {info.sub}</small>}</span></>}
            </p>
            <p id="detail-completed-at" className="detail-completed-at" hidden={!task.done}>
              {task.done && <CompletedAt at={task.completedAt} />}
            </p>
            <section id="detail-workflow" aria-labelledby="detail-steps-heading" hidden={!task.steps.length}>
              <div className="steps-heading">
                <h3 id="detail-steps-heading">Послідовність дій</h3>
                <span id="detail-progress-label">{complete} з {task.steps.length} виконано</span>
              </div>
              <progress id="detail-progress" className="step-progress" max={task.steps.length || 1} value={complete}
                aria-label="Виконання етапів" />
              <ol id="detail-steps" ref={list} className="detail-steps">
                {task.steps.map((step, index) => (
                  <li key={step.id}>
                    <button type="button" className={`detail-step${step.done ? ' done' : ''}`}
                      data-step-id={step.id} data-step-action="toggle" aria-pressed={step.done} aria-disabled={busy}
                      aria-label={`${step.done ? 'Повернути в активні' : 'Виконати'} етап ${index + 1}: ${step.title}`}
                      onClick={() => change(step.id)}>
                      <span className="detail-step-check"><Icon name="check" /></span>
                      <span className="detail-step-copy">
                        <span className="detail-step-title">{step.title}</span>
                        {step.done && <span className="detail-step-completed-at"><CompletedAt at={step.completedAt} /></span>}
                      </span>
                      <span className="detail-step-number">{String(index + 1).padStart(2, '0')}</span>
                    </button>
                  </li>
                ))}
              </ol>
              <p className="helper-note">Торкнися етапу, щоб змінити його стан. Зміни зберігаються одразу.</p>
            </section>
            <History task={task} />
          </div>
        </div>
        <div className="detail-notices">
          <p id="detail-feedback" role="status" aria-live="polite">{feedback}</p>
          <p className="form-error" role="alert">{error}</p>
        </div>
        <footer className="detail-actions">
          <button id="detail-finish" className="btn" type="button" aria-disabled={blocked || busy}
            title={task.done ? 'Повернути в активні' : blocked ? 'Спочатку заверши всі етапи' : 'Завершити задачу'}
            onClick={() => change()}>
            <Icon name={task.done ? 'undo' : 'archive'} />{task.done ? 'Повернути' : 'Завершити'}
          </button>
          <button id="detail-edit" className="btn" type="button" disabled={busy} onClick={onEdit}>
            <Icon name="edit" />Редагувати
          </button>
          <button id="detail-done" className="btn btn-primary" type="button" data-close="" disabled={busy} onClick={onClose}>
            <Icon name="chevron" />Готово
          </button>
        </footer>
      </div>
    </Modal>
  );
}
