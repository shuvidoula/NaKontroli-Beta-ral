import {
  addDays, localToday, materializeRoutines, occurrenceDates, parseDate,
  reconcileRoutine, safeAddDays, sanitizeText, transitionCompletion,
} from './domain.ts';
import type { Assignee, Contact, Routine, Step, Task, Workspace } from './model.ts';

export const WEEKDAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'] as const;
export const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
export const STEP_LIMIT = 100;
// A colon cannot occur in a stored contact id.
export const ARCHIVED_ASSIGNEE = ':archived';

export interface TaskDraft {
  fresh: boolean;
  initialDate: string;
  createdAt: string;
  title: string;
  date: string;
  time: string | null;
  delegated: boolean;
  assigneeId: string;
  archivedLabel: string;
  archivedSub: string;
  steps: Step[];
  pending: Step | null;
  repeat: 'off' | 'weekly' | 'monthly';
  weekdays: number[];
  weekdaysTouched: boolean;
}

// A save can turn an individual task into a series (or back again).
// Advance this cursor only after the repository acknowledges the write.
export interface TaskCursor {
  taskId: string;
  routineId: string;
  saved: boolean;
  recurring: boolean;
}

export function formatRuleSummary(rule?: Routine | null): string {
  if (!rule) return 'Повтор';
  if (rule.frequency === 'daily') return 'Повтор · Щодня';
  if (rule.frequency === 'monthly') return `Повтор · ${Number(rule.startDate.slice(8))}-го щомісяця`;
  if (rule.weekdays.join('') === '12345') return 'Повтор · Будні';
  return `Повтор · ${rule.weekdays.map(d => WEEKDAY_NAMES[d - 1]).join(', ')}`;
}

export function routineStartDate(
  previous: Routine | null | undefined,
  frequency: Routine['frequency'],
  date: string,
  { fresh, initialDate }: Pick<TaskDraft, 'fresh' | 'initialDate'>,
): string {
  if (!previous || fresh || date !== initialDate || date < previous.startDate) return date;
  // A February occurrence of a monthly series can still refer to the 31st.
  if (frequency === 'monthly' && previous.frequency !== 'monthly') return date;
  return previous.startDate;
}

export function nextRoutineWindow(rule: Routine, date: string, feedEnd: string) {
  const from = date > rule.startDate ? date : rule.startDate;
  for (let days = 31; ; days *= 2) {
    const end = safeAddDays(from, days) ?? '9999-12-31';
    const [first] = occurrenceDates(rule, from, end);
    if (first) return { first, through: first > feedEnd ? first : feedEnd };
    if (end === '9999-12-31') throw new Error('Для вибраних днів повтору немає доступної дати.');
  }
}

export function startTaskDraft(
  task: Task | null, delegated: boolean, routines: Routine[], now = new Date(),
) {
  const series = routines.find(r => r.id === task?.routineId);
  const date = task?.date ?? localToday(now);
  const draft: TaskDraft = {
    fresh: !task,
    initialDate: date,
    createdAt: task?.createdAt ?? now.toISOString(),
    title: task?.title ?? '',
    date,
    time: task?.time ?? null,
    delegated: task?.delegated ?? delegated,
    assigneeId: task?.contactId ?? (task?.contactLabel ? ARCHIVED_ASSIGNEE : ''),
    archivedLabel: task?.contactId ? '' : task?.contactLabel ?? '',
    archivedSub: task?.contactId ? '' : task?.contactSub ?? '',
    steps: task?.steps ?? [],
    pending: null,
    repeat: !series ? 'off' : series.frequency === 'monthly' ? 'monthly' : 'weekly',
    weekdays: series?.frequency === 'daily' ? [1,2,3,4,5,6,7] : series?.weekdays ?? [],
    weekdaysTouched: Boolean(series),
  };
  const cursor: TaskCursor = {
    taskId: task?.id ?? crypto.randomUUID(),
    routineId: series?.id ?? crypto.randomUUID(),
    saved: Boolean(task),
    recurring: Boolean(series),
  };
  return { draft, cursor };
}

export function isoWeekday(date: string) {
  const day = parseDate(date)?.getDay();
  return day === 0 ? 7 : day ?? 1;
}

export function changeDate(draft: TaskDraft, date: string): TaskDraft {
  if (draft.fresh && draft.repeat === 'weekly' && !draft.weekdaysTouched && parseDate(date)) {
    return { ...draft, date, weekdays: [isoWeekday(date)] };
  }
  return { ...draft, date };
}

export function repeatLabel(draft: TaskDraft, previous?: Routine) {
  if (draft.repeat === 'off') return 'Без повтору';
  if (draft.repeat === 'monthly') {
    const d = parseDate(routineStartDate(previous, 'monthly', draft.date, draft));
    return d ? `Щомісяця · ${d.getDate()}-го` : 'Щомісяця';
  }
  if (!draft.weekdays.length) return 'Обери дні тижня';
  if (draft.weekdays.length === 7) return 'Щодня';
  if (draft.weekdays.join('') === '12345') return 'Будні · Пн–Пт';
  return draft.weekdays.map(d => WEEKDAY_NAMES[d - 1]).join(', ');
}

export function stepTitle(value: string) {
  return sanitizeText(value, { singleLine: true }).trim();
}

export function collectSteps({steps, pending}: TaskDraft): Step[] {
  return (pending ? [...steps, pending] : steps)
    .map(step => ({ ...step, title: stepTitle(step.title) }))
    .filter(step => step.title.length > 0);
}

export function parameterError(draft: TaskDraft) {
  if (draft.time !== null && !TIME_RE.test(draft.time)) return 'Вкажи коректний час або натисни ✕ для режиму «Протягом дня».';
  if (draft.repeat === 'weekly' && !draft.weekdays.length) return 'Обери хоча б один день або вимкни повторення.';
  if (collectSteps(draft).length > STEP_LIMIT) return `У задачі може бути не більше ${STEP_LIMIT} етапів.`;
  return '';
}

function getAssignee(draft: TaskDraft, contacts: Contact[]): Assignee {
  const { delegated, assigneeId, archivedLabel, archivedSub } = draft;
  if (delegated && assigneeId === ARCHIVED_ASSIGNEE) {
    return { delegated, contactId: null, contactLabel: archivedLabel, contactSub: archivedSub };
  }
  const contact = delegated ? contacts.find(c => c.id === assigneeId) : undefined;
  return { delegated, contactId: contact?.id ?? null, contactLabel: contact?.line1 ?? '', contactSub: contact?.line2 ?? '' };
}

function refreshSteps(previous: Step[], rule: Routine): Step[] {
  const byId = new Map(previous.map(step => [step.id, step]));
  return rule.steps.map(step => {
    const old = byId.get(step.id);
    return old ? { ...old, title: step.title } : { ...step, done: false, completedAt: null, completionHistory: [] };
  });
}

function reopenIfNeeded(task: Task, at: string) {
  return task.done && task.steps.some(step => !step.done) ? transitionCompletion(task, false, at) : task;
}

type TaskChange = Pick<Workspace, 'tasks'> & Partial<Pick<Workspace, 'routines'>>;

export function deleteTaskChange(
  workspace: Workspace, cursor: TaskCursor, scope: 'one' | 'series', at = new Date().toISOString(),
): TaskChange {
  const { tasks, routines } = workspace;
  if (scope === 'series' && cursor.recurring) {
    return {
      tasks: tasks.filter(task => task.routineId !== cursor.routineId || task.done),
      routines: routines.filter(rule => rule.id !== cursor.routineId),
    };
  }
  const target = tasks.find(task => task.id === cursor.taskId);
  const remaining = tasks.filter(task => task.id !== cursor.taskId);
  const date = target?.occurrenceDate;
  if (!target?.routineId || !date || !routines.some(rule => rule.id === target.routineId)) return { tasks: remaining };
  return {
    tasks: remaining,
    routines: routines.map(rule => rule.id !== target.routineId ? rule : {
      ...rule, excludedDates: [...new Set([...rule.excludedDates, date])].sort(), updatedAt: at,
    }),
  };
}

interface TaskCommit {
  changes: TaskChange | null;
  cursor: TaskCursor;
  revealDate?: string;
}

export function planTaskSave(
  workspace: Workspace, draft: TaskDraft, cursor: TaskCursor, feedEnd: string, now = new Date(),
): TaskCommit {
  const { tasks, routines, contacts } = workspace;
  const { taskId, routineId } = cursor;
  const title = sanitizeText(draft.title).trim();
  const { date, time } = draft;
  const today = localToday(now);
  const at = now.toISOString();
  if (!title) {
    if (!draft.fresh) throw new Error('Введи назву задачі або видали її кнопкою нижче.');
    return {
      changes: cursor.saved ? deleteTaskChange(workspace, cursor, 'series', at) : null,
      cursor: { ...cursor, saved: false, recurring: false },
    };
  }
  if (!parseDate(date)) throw new Error('Вибери коректну дату задачі.');
  const error = parameterError(draft);
  if (error) throw new Error(error);
  const assignee = getAssignee(draft, contacts);
  const steps = collectSteps(draft);
  const existing = tasks.find(task => task.id === taskId);
  const oldRule = routines.find(rule => rule.id === routineId);
  const base = { title, time, ...assignee, updatedAt: at };
  if (draft.repeat === 'off') {
    const cleanFrom = draft.fresh && oldRule ? oldRule.startDate : [draft.initialDate, today].sort()[0];
    const remaining = tasks.filter(task => task.id !== taskId && (
      !oldRule || task.routineId !== oldRule.id || task.done || (task.occurrenceDate ?? '') < cleanFrom
    ));
    const standalone: Task = {
      ...(existing ?? { id: taskId, done: false, completedAt: null, completionHistory: [], createdAt: draft.createdAt }),
      ...base, date, steps, routineId: null, occurrenceDate: null,
    };
    return {
      changes: {
        tasks: [...remaining, reopenIfNeeded(standalone, at)],
        ...(oldRule && { routines: routines.filter(r => r.id !== oldRule.id) }),
      },
      cursor: { ...cursor, saved: true, recurring: false },
      revealDate: date,
    };
  }

  const frequency = draft.repeat === 'monthly' ? 'monthly' : draft.weekdays.length === 7 ? 'daily' : 'weekly';
  const rule: Routine = {
    ...base,
    id: routineId, frequency,
    startDate: routineStartDate(oldRule, frequency, date, draft),
    weekdays: frequency === 'weekly' ? draft.weekdays : [],
    createdAt: oldRule?.createdAt ?? draft.createdAt,
    steps: steps.map(({id, title}) => ({id, title})),
    excludedDates: (oldRule?.excludedDates ?? []).filter(d => d !== date),
  };
  // Do not backfill dates that the old schedule skipped before today.
  if (rule.startDate < today && date >= today) {
    const known = new Set(tasks.filter(t => t.routineId === rule.id).map(t => t.occurrenceDate));
    const skipped = occurrenceDates(rule, rule.startDate, addDays(today, -1)).filter(d => !known.has(d));
    rule.excludedDates = [...new Set([...rule.excludedDates, ...skipped])].sort();
  }

  const effectiveFrom = draft.fresh && oldRule ? oldRule.startDate : [today, date, draft.initialDate].sort()[0];
  const original = tasks.filter(task => !(task.id === taskId && !task.routineId));
  const kept = oldRule ? reconcileRoutine(original, oldRule, rule, effectiveFrom) : original;
  const updated = kept.flatMap((task): Task[] => {
    if (task.routineId !== rule.id || !task.occurrenceDate) return [task];
    if (task.done || task.occurrenceDate < effectiveFrom) {
      return [task.id === taskId ? reopenIfNeeded({ ...task, ...base, steps }, at) : task];
    }
    if (!occurrenceDates(rule, task.occurrenceDate, task.occurrenceDate).length) return [];
    return [{ ...task, ...base, steps: refreshSteps(task.steps, rule) }];
  });
  const { first, through } = nextRoutineWindow(rule, date, feedEnd);
  let result = materializeRoutines(updated, [rule], through, { now: at });
  if (existing && !existing.routineId) {
    result = result.map(task => {
      if (task.routineId !== rule.id || task.occurrenceDate !== first) return task;
      const { done, completedAt, completionHistory } = existing;
      return reopenIfNeeded({ ...task, done, completedAt, completionHistory, steps, updatedAt: at }, at);
    });
  }
  const occurrence = result.find(task => task.routineId === rule.id && task.occurrenceDate === first);
  return {
    changes: { tasks: result, routines: [...routines.filter(r => r.id !== rule.id), rule] },
    cursor: { ...cursor, taskId: occurrence?.id ?? taskId, saved: true, recurring: true },
    revealDate: occurrence?.date ?? date,
  };
}
