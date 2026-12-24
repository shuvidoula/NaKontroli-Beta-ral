import { localToday, parseDate, safeAddDays, transitionCompletion } from './domain.ts';
import type { Task } from './model.ts';
import { TIME_RE } from './taskDraft.ts';

export const ALERT_MILESTONES = [60, 30, 10] as const;

export function upcomingAlerts(tasks: Task[], now = Date.now()) {
  if (!Number.isFinite(now)) throw new Error('Некоректний поточний час.');
  return tasks.flatMap(task => {
    if (task.done || !task.time || !TIME_RE.test(task.time)) return [];
    const date = parseDate(task.date);
    if (!date) return [];
    const [hour, minute] = task.time.split(':').map(Number);
    const dueAt = date.setHours(hour, minute, 0, 0);
    const remaining = (dueAt - now) / 60000;
    if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 60) return [];
    const milestone = remaining <= 10 ? 10 : remaining <= 30 ? 30 : 60;
    return [{ task, dueAt, milestone, minutes: Math.ceil(remaining), schedule: `${task.id}|${task.date}|${task.time}` }];
  }).sort((a, b) => a.dueAt - b.dueAt || a.task.id.localeCompare(b.task.id));
}

function groupTasks(tasks: Task[], key: (task: Task) => string) {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const date = key(task);
    const items = groups.get(date);
    if (items) items.push(task);
    else groups.set(date, [task]);
  }
  return groups;
}

export function activeTimeline(tasks: Task[], delegated: boolean, through: string, reveal?: string, today = localToday()) {
  const rows = tasks.filter(task => !task.done && task.delegated === delegated && (task.date <= through || task.date === reveal));
  rows.sort((a, b) => a.date.localeCompare(b.date) ||
    (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt));
  const groups = groupTasks(rows, task => task.date);
  const overdue = [...groups].filter(([date]) => date < today);
  const future = new Map<string, Task[]>();
  for (let d = safeAddDays(today); d && d <= through; d = safeAddDays(d)) {
    future.set(d, groups.get(d) ?? []);
  }
  const days = future.size + 1;
  // A task years ahead can be revealed without rendering intervening empty days.
  if (reveal && reveal > through && reveal > today && groups.has(reveal)) {
    future.set(reveal, groups.get(reveal)!);
  }
  return { overdue, current: groups.get(today) ?? [], future: [...future], days };
}

export type DoneFilter = 'all' | 'mine' | 'delegated';

export function completedTimeline(tasks: Task[], filter: DoneFilter, limit: number) {
  const rows = tasks.filter(task => task.done && (filter === 'all' || task.delegated === (filter === 'delegated')));
  rows.sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '') || b.date.localeCompare(a.date));
  const groups = groupTasks(rows.slice(0, limit), task => task.completedAt ? localToday(new Date(task.completedAt)) : 'unknown');
  return { total: rows.length, groups: [...groups] };
}

export function taskHistory(task: Task) {
  const events = task.completionHistory.map(event => ({
    ...event, title: event.done ? 'Задачу виконано' : 'Задачу повернуто в активні',
  }));
  for (const step of task.steps) {
    for (const event of step.completionHistory) {
      events.push({ ...event, title: `Етап «${step.title}» ${event.done ? 'виконано' : 'повернуто в активні'}` });
    }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export function toggleCompletion(task: Task, stepId?: string, at = new Date().toISOString()): Task {
  if (!stepId) return { ...transitionCompletion(task, !task.done, at), updatedAt: at };
  const steps = task.steps.map(step => step.id === stepId ? transitionCompletion(step, !step.done, at) : step);
  const updated = { ...task, steps, updatedAt: at };
  return task.done && steps.some(step => !step.done) ? transitionCompletion(updated, false, at) : updated;
}
