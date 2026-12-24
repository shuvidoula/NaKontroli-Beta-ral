import { useRef, useState } from 'react';
import { formatDate, localToday } from '../../core/domain.ts';
import type { Contact, Routine, Task } from '../../core/model.ts';
import { formatRuleSummary } from '../../core/taskDraft.ts';
import { toggleCompletion } from '../../core/timeline.ts';
import { Icon, useWorkspace } from '../../ui/kit.tsx';

const completionFormatter = new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function CompletionTime({ at }: { at: string }) {
  return <time dateTime={at}>{completionFormatter.format(new Date(at))}</time>;
}

export function CompletedAt({ at }: { at: string | null }) {
  return at ? <>Виконано <CompletionTime at={at} /></> : <>Час виконання не зафіксовано</>;
}

export function contactInfo(task: Task, contact?: Contact) {
  if (!task.delegated) return null;
  const name = contact?.line1 ?? task.contactLabel;
  return { name: name || 'Без виконавця', sub: contact?.line2 ?? task.contactSub, unassigned: !name };
}

export function useCompletion(onError: (reason: string) => void) {
  const { session, save, toast } = useWorkspace();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);

  async function toggle(task: Task, stepId?: string, onUpdated?: (updated: Task) => void) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const current = session.tasks.find(t => t.id === task.id);
      if (!current || current.updatedAt !== task.updatedAt) throw new Error('Задача змінилася. Відкрий її ще раз.');
      const updated = toggleCompletion(current, stepId);
      await save({ tasks: session.tasks.map(t => t.id === task.id ? updated : t) });
      if (!stepId) toast(updated.done ? 'Задачу виконано. Перенесено в Простір → Виконані.' : 'Задачу повернуто в активні');
      onUpdated?.(updated);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Не вдалося зберегти зміну.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { busy, toggle };
}

export type OpenTask = (task: Task, focusSteps?: boolean) => void;

export function useTaskRows(onOpen: OpenTask, onError?: (reason: string) => void) {
  const { session, toast } = useWorkspace();
  const { busy, toggle } = useCompletion(onError ?? (reason => toast(reason, true)));
  const contacts = new Map(session.contacts.map(c => [c.id, c]));
  const rules = new Map(session.routines.map(r => [r.id, r]));
  const today = localToday();

  return (task: Task) => (
    <TaskRow key={task.id} task={task} busy={busy} today={today}
      contact={contacts.get(task.contactId ?? '')} rule={rules.get(task.routineId ?? '')}
      onOpen={onOpen} toggle={() => { onError?.(''); void toggle(task); }} />
  );
}

function TaskRow({ task, today, contact, rule, busy, onOpen, toggle }: {
  task: Task; today: string; contact?: Contact; rule?: Routine;
  busy: boolean; onOpen: OpenTask; toggle: () => void;
}) {
  const info = contactInfo(task, contact);
  const complete = task.steps.filter(s => s.done).length;
  const blocked = !task.done && complete < task.steps.length;
  const action = blocked ? 'Перейти до етапів' : task.done ? 'Повернути в активні' : 'Виконати';
  return (
    <article className={`task-row${task.done ? ' done' : ''}`} data-task-id={task.id}
      data-routine-id={task.routineId ?? undefined} data-occurrence-date={task.occurrenceDate ?? undefined}>
      <button type="button" className="task-content" data-action="view" disabled={busy}
        aria-label={`Відкрити задачу: ${task.title}`} onClick={() => onOpen(task)}>
        {info && (
          <span className={`task-assignee-badge${info.unassigned ? ' unassigned' : ''}`}>
            <Icon name="user" />
            <span className="task-assignee-name">{info.name}</span>
            {info.sub && <span className="task-assignee-sub">· {info.sub}</span>}
          </span>
        )}
        <span className="task-title">{task.title}</span>
        <span className="task-meta">
          <span className={`task-date-item${task.date < today && !task.done ? ' overdue-text' : ''}`}>
            <Icon name="calendar" />{formatDate(task.date, { year: 'numeric' })}
          </span>
          <span className="task-time"><Icon name="clock" />{task.time || 'Протягом дня'}</span>
          {task.routineId && <span className="task-repeat-badge"><Icon name="repeat" />{formatRuleSummary(rule)}</span>}
          {task.steps.length > 0 && <span className="task-step-summary"><Icon name="list" />Етапи {complete}/{task.steps.length}</span>}
        </span>
        {task.done && <span className="task-completed-at"><CompletedAt at={task.completedAt} /></span>}
      </button>
      <div className="task-actions">
        <button type="button" className={`task-action task-toggle${blocked ? ' completion-blocked' : ''}`}
          data-action="toggle" aria-pressed={task.done} aria-label={`${action}: ${task.title}`} disabled={busy}
          title={blocked ? 'Спочатку виконай усі етапи' : task.done ? action : 'Виконати задачу'}
          onClick={blocked ? () => onOpen(task, true) : toggle}>
          <Icon name={blocked ? 'list' : 'check'} />
        </button>
      </div>
    </article>
  );
}
