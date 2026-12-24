import assert from 'node:assert/strict';
import test from 'node:test';
import {
  materializeRoutines, mergeWorkspaceChanges, nextHalfHour, transitionCompletion, validateWorkspace,
} from '../src/core/domain.ts';
import {
  changeDate, deleteTaskChange, planTaskSave, repeatLabel, startTaskDraft,
} from '../src/core/taskDraft.ts';
import { activeTimeline, completedTimeline, taskHistory, toggleCompletion } from '../src/core/timeline.ts';

const now = new Date(2027, 0, 31, 12);
const at = now.toISOString();
const until = '2027-04-30';
const contact = { id: 'test', line1: 'Іван', line2: 'Група', createdAt: at, updatedAt: at };
const blank = () => validateWorkspace({ contacts: [contact] });
const step = title => ({ id: crypto.randomUUID(), title, done: false, completedAt: null, completionHistory: [] });

function editor(initial = blank(), task = null) {
  let workspace = initial;
  let { draft, cursor } = startTaskDraft(task, true, initial.routines, now);
  return {
    get workspace() { return workspace; },
    get draft() { return draft; },
    save(fields) {
      draft = { ...draft, ...fields };
      const result = planTaskSave(workspace, draft, cursor, until, now);
      workspace = validateWorkspace({ ...workspace, ...result.changes }, true);
      cursor = result.cursor;
      return result;
    },
    remove(scope) {
      const changes = deleteTaskChange(workspace, cursor, scope, at);
      workspace = validateWorkspace({ ...workspace, ...changes }, true);
      return changes;
    },
  };
}

test('autosave includes pending step and assignee without duplicate tasks or step ids', () => {
  const e = editor();
  assert.equal(e.save({ time: '14:30' }).changes, null);
  const pending = step(' Етап 1 ');
  e.save({ title: '  задача ', assigneeId: contact.id, pending });
  const task = e.workspace.tasks[0];
  assert.equal(task.title, 'задача');
  assert.equal(task.steps[0].title, 'Етап 1');
  assert.equal(task.contactLabel, 'Іван');
  assert.equal(editor(e.workspace, task).draft.archivedLabel, '');
  e.save({ steps: [pending], pending: null });
  assert.deepEqual(e.workspace.tasks, [task]);
});

test('editing February keeps the 31st anchor, skipping one day survives rematerialization', () => {
  const e = editor();
  e.save({ title: 'Тест', repeat: 'monthly' });
  assert.deepEqual(e.workspace.tasks.map(t => t.date), ['2027-01-31','2027-02-28','2027-03-31','2027-04-30']);
  const feb = editor(e.workspace, e.workspace.tasks[1]);
  assert.equal(repeatLabel(feb.draft, e.workspace.routines[0]), 'Щомісяця · 31-го');
  assert.equal(feb.save({ title: 'Назва 2' }).revealDate, '2027-02-28');
  assert.equal(feb.workspace.routines[0].startDate, '2027-01-31');
  const { tasks, routines } = feb.remove('one');
  assert.deepEqual(routines[0].excludedDates, ['2027-02-28']);
  assert.deepEqual(materializeRoutines(tasks, routines, until).map(t => t.date), ['2027-01-31','2027-03-31','2027-04-30']);
});

test('deleting a series keeps completed history, adding a new step reopens the task', () => {
  const e = editor();
  e.save({ title: 'Тест', repeat: 'monthly', steps: [step('Початок')] });
  const first = e.workspace.tasks[0];
  const done = transitionCompletion({ ...first, steps: [transitionCompletion(first.steps[0], true, at)] }, true, at);
  const workspace = { ...e.workspace, tasks: [done, ...e.workspace.tasks.slice(1)] };
  const feb = editor(workspace, workspace.tasks[1]);
  feb.remove('series');
  assert.equal(feb.workspace.routines.length, 0);
  assert.deepEqual(feb.workspace.tasks, [done]);
  const opened = editor(feb.workspace, done);
  assert.throws(() => opened.save({ title: '' }), /Введи назву/u);
  opened.save({ title: 'Тест', pending: step('Етап 2') });
  const task = opened.workspace.tasks[0];
  assert.equal(task.done, false);
  assert.equal(task.completionHistory.length, 2);
  assert.ok(task.steps[0].done);
});

test('switching weekly, standalone and daily on a fresh draft leaves no ghost copies', () => {
  const e = editor();
  e.save({ title: 'Тест', repeat: 'weekly', weekdays: [7] });
  assert.deepEqual(changeDate(e.draft, '2027-02-02').weekdays, [2]);
  assert.equal(e.workspace.tasks.length, 13);
  e.save({ repeat: 'off' });
  assert.equal(e.workspace.tasks.length, 1);
  assert.equal(e.workspace.routines.length, 0);
  assert.equal(e.workspace.tasks[0].routineId, null);
  e.save({ repeat: 'weekly', weekdays: [1,2,3,4,5,6,7] });
  assert.equal(e.workspace.routines[0].frequency, 'daily');
  assert.equal(e.workspace.tasks.length, 90);
  e.save({ title: '' });
  assert.equal(e.workspace.tasks.length, 0);
  assert.equal(e.workspace.routines.length, 0);
  e.save({ title: 'Щодня' });
  assert.equal(e.workspace.tasks.length, 90);
  assert.equal(e.workspace.routines.length, 1);
});

test('invalid fields block writes and stale changes cannot overwrite remote edits', () => {
  const e = editor();
  e.save({ title: 'Тест', repeat: 'weekly', weekdays: [1] });
  const before = e.workspace;
  assert.throws(() => e.save({ weekdays: [] }), /Обери хоча б один/u);
  assert.throws(() => e.save({ repeat: 'off', time: '' }), /коректний час/u);
  assert.throws(() => e.save({ date: '' }), /дату/u);
  assert.equal(e.workspace, before);
  assert.deepEqual(nextHalfHour('2027-01-31', '23:45'), { date: '2027-02-01', time: '00:00' });
  const another = { ...before, tasks: before.tasks.slice(1) };
  assert.throws(() => mergeWorkspaceChanges(before, e.remove('series'), another), /вкладці/u);
});

test('active feed groups overdue, sorted daily and distant entries without filling a gap of years', () => {
  const e = editor();
  e.save({ title: 'Тест' });
  const base = e.workspace.tasks[0];
  const rows = [
    { ...base, id: 'old', date: '2027-01-30' }, base,
    { ...base, id: 'morning', time: '09:30' },
    { ...base, id: 'other', delegated: false },
    { ...base, id: 'future', date: '2500-01-01' },
    { ...base, id: 'done', done: true },
  ];
  const result = activeTimeline(rows, true, '2027-02-02', '2500-01-01', '2027-01-31');
  assert.deepEqual(result.overdue, [['2027-01-30', [rows[0]]]]);
  assert.deepEqual(result.current, [rows[2], base]);
  assert.equal(result.days, 3);
  assert.deepEqual(result.future, [['2027-02-01', []], ['2027-02-02', []], ['2500-01-01', [rows[4]]]]);
});

test('checking steps, finishing and undoing a step keeps the full completion history', () => {
  const e = editor();
  const one = step('Початок');
  e.save({ title: 'Тест', steps: [one] });
  const task = e.workspace.tasks[0];
  assert.throws(() => toggleCompletion(task, undefined, at), { code: 'INCOMPLETE_STEPS' });
  const finished = toggleCompletion(toggleCompletion(task, one.id, at), undefined, at);
  assert.ok(finished.done);
  const reopened = toggleCompletion(finished, one.id, at);
  assert.equal(reopened.done, false);
  assert.equal(reopened.steps[0].done, false);
  assert.equal(taskHistory(reopened).length, 4);
  assert.equal(task.steps[0].completionHistory.length, 0);
  const rows = [finished, { ...finished, id: 'mine', delegated: false }, reopened];
  assert.equal(completedTimeline(rows, 'all', 60).total, 2);
  assert.deepEqual(completedTimeline(rows, 'delegated', 60).groups, [['2027-01-31', [finished]]]);
  assert.deepEqual(completedTimeline(rows, 'mine', 60).groups, [['2027-01-31', [rows[1]]]]);
});
