import { normalizeContactFields } from './domain.ts';
import type { Assignee, Contact, Workspace } from './model.ts';

export function putContact(contacts: Contact[], id: string, line1Raw: string, line2Raw: string, now: string): Contact[] {
  const { line1, line2 } = normalizeContactFields(line1Raw, line2Raw);
  if (contacts.some((c) => c.id !== id && c.line1.toLocaleLowerCase('uk') === line1.toLocaleLowerCase('uk'))) {
    throw new Error('Особа з таким нікнеймом уже є у списку.');
  }
  if (contacts.some((c) => c.id === id)) {
    return contacts.map((c) => c.id === id ? { ...c, line1, line2, updatedAt: now } : c);
  }
  return [...contacts, { id, line1, line2, createdAt: now, updatedAt: now }];
}

export function removeContact(workspace: Workspace, id: string, clearAssignee: boolean): Partial<Workspace> {
  const contacts = workspace.contacts.filter((c) => c.id !== id);
  if (!clearAssignee) return { contacts };
  function unlink<T extends Assignee>(row: T) {
    return row.contactId === id ? { ...row, contactId: null, contactLabel: '', contactSub: '' } : row;
  }
  return { contacts, tasks: workspace.tasks.map(unlink), routines: workspace.routines.map(unlink) };
}
