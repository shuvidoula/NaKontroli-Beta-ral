import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateWorkspace } from '../src/core/domain.ts'
import { calendarPatch } from '../src/core/calendar.ts'
import { prepareWorkspaceChange } from '../src/core/workspaceChange.ts'
import { putContact, removeContact } from '../src/core/contacts.ts'

const at = '2026-01-10T08:00:00.000Z'
const stamp = { createdAt: at, updatedAt: at }
const note = (id, body = id) => ({ ...stamp, id, body, title: '', pinned: false, folderId: null })
const snapshot = (revision, data) => ({ revision, workspace: validateWorkspace(data) })

test('a prepared write keeps the initial patch and merges an independent concurrent edit', () => {
  const base = snapshot(1, { notes: [note('first')] })
  const changes = { notes: [note('second'), note('first')] }
  const apply = prepareWorkspaceChange(base, changes)
  changes.notes[0].body = 'later'
  assert.equal(apply(base).notes[0].body, 'second')
  const next = snapshot(2, { notes: [note('first', 'updated')] })
  assert.deepEqual(apply(next).notes, [note('second'), note('first', 'updated')])
  assert.equal(base.workspace.notes.length, 1)
})

test('a retry refuses competing writes and malformed changes before persistence', () => {
  const base = snapshot(1, { notes: [note('first')] })
  const apply = prepareWorkspaceChange(base, { notes: [note('first', 'a')] })
  const concurrent = snapshot(2, { notes: [note('first', 'b')] })
  assert.throws(() => apply(concurrent), { code: 'CONFLICT' })
  assert.throws(() => prepareWorkspaceChange(base, { notes: false }))
  assert.throws(() => prepareWorkspaceChange(base, {}))
})

test('removing a contact clears all links when requested and leaves other contacts untouched', () => {
  const contacts = putContact([], 'c', '  Перша  ', 'А', at)
  assert.throws(() => putContact(contacts, 'c2', 'перша', '', at))
  const task = { ...stamp, id: 't', title: 'Список', date: '2026-01-10', done: false, delegated: true, contactId: 'c' }
  const rule = { ...task, id: 'r', frequency: 'daily', startDate: task.date, weekdays: [], excludedDates: [], steps: [] }
  const base = snapshot(1, { contacts: putContact(contacts, 'd', 'Друга', '', at), tasks: [task], routines: [rule] })
  const apply = prepareWorkspaceChange(base, removeContact(base.workspace, 'c', true))
  const result = apply(base)
  assert.equal(result.contacts[0].id, 'd')
  for (const row of [...result.tasks, ...result.routines]) {
    assert.equal(row.contactId, null)
    assert.equal(row.contactLabel, '')
    assert.equal(row.contactSub, '')
  }
  assert.equal(base.workspace.tasks[0].contactLabel, 'Перша')
})

test('calendar boot repairs unfinished steps once and does not duplicate recurring tasks', () => {
  const task = { ...stamp, id: 't', title: 'Список', date: '2026-01-10', done: true, completedAt: at, completionHistory: [{ done: true, at }],
    steps: [{ id: 's', title: 'Запис', done: false }] }
  const routine = { ...stamp, id: 'r', title: 'Перевірка', startDate: task.date, frequency: 'daily',
    weekdays: [], excludedDates: [], steps: [] }
  const base = snapshot(1, { tasks: [task], routines: [routine] })
  const patch = calendarPatch(base.workspace, '2026-01-11', at)
  const updated = prepareWorkspaceChange(base, patch)(base)
  assert.equal(updated.tasks.length, 3)
  assert.equal(updated.tasks[0].done, false)
  assert.equal(calendarPatch(updated, '2026-01-11', at), null)
})
