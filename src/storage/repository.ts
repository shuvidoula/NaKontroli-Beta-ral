import type { Session, Workspace } from '../core/model.ts';

export type OpenWorkspace =
  | { status: 'empty' | 'damaged'; session: null }
  | { status: 'ready'; session: Session };

/**
 * Adapters own credentials and private revision state. A session is the
 * mutable public snapshot. Save/reload replace its collections only after
 * a successful commit. A missing collection in a patch means "unchanged".
 */
export interface WorkspaceRepository {
  openExistingSpace(): Promise<OpenWorkspace>;
  createSpace(name?: string): Promise<Session>;
  saveWorkspace(session: Session, changes: Partial<Workspace>): Promise<Session>;
  reloadSession(session: Session, canApply?: () => boolean): Promise<Session | null>;
  deleteSpace(session: Session): Promise<void>;
  revokeSession(session: Session | null): void;
  requestPersistence(): Promise<boolean>;
}
