import { mergeWorkspaceChanges, validateChanges, validateWorkspace } from './domain.ts'
import type { Workspace } from './model.ts'

interface Snapshot {
  revision: number
  workspace: Workspace
}

/**
 * Capture the caller's base revision before any asynchronous I/O. For a
 * retry, pass the latest validated snapshot, never a client-supplied base.
 * The adapter must still check the revision atomically when writing.
 */
export function prepareWorkspaceChange(base: Snapshot, input: unknown) {
  const { revision, workspace: before } = base
  const changes = validateChanges(input)
  return function apply(latest: Snapshot): Workspace {
    const patch = latest.revision === revision
      ? changes
      : mergeWorkspaceChanges(before, changes, latest.workspace)
    return validateWorkspace({ ...latest.workspace, ...patch }, patch.tasks !== undefined)
  }
}
