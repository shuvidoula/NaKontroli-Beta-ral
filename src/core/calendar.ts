import { materializeRoutines, transitionCompletion } from './domain.ts'
import type { Workspace } from './model.ts'

/** A no-op must not create a revision or a notification in other tabs. */
export function calendarPatch({ tasks, routines }: Workspace, through: string, now = new Date().toISOString()) {
  let repaired = false
  const normalized = tasks.map(task => {
    if (!task.done || task.steps.every(step => step.done)) return task
    repaired = true
    return { ...transitionCompletion(task, false, now), updatedAt: now }
  })
  const next = routines.length ? materializeRoutines(normalized, routines, through, { now }) : normalized
  if (!repaired && next.length === tasks.length) return null
  return { tasks: next, routines }
}
