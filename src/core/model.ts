/** Plain data shared by the UI, persistence adapters and future server. */
export interface Stamp {
  id: string
  createdAt: string
  updatedAt: string
}
export interface CompletionEvent { at: string; done: boolean }
export interface Completion {
  done: boolean
  completedAt: string | null
  completionHistory: CompletionEvent[]
}
export interface Assignee {
  delegated: boolean
  contactId: string | null
  contactLabel: string
  contactSub: string
}
export interface Step extends Completion { id: string; title: string }
export interface Task extends Stamp, Completion, Assignee {
  title: string
  date: string
  time: string | null
  steps: Step[]
  routineId: string | null
  occurrenceDate: string | null
}
export interface Routine extends Stamp, Assignee {
  title: string
  frequency: 'daily' | 'weekly' | 'monthly'
  startDate: string
  time: string | null
  steps: Pick<Step, 'id' | 'title'>[]
  excludedDates: string[]
  weekdays: number[]
}
export interface Note extends Stamp {
  title: string
  body: string
  pinned: boolean
  folderId: string | null
}
export interface Folder extends Stamp { name: string }
export interface Contact extends Stamp { line1: string; line2: string }
export interface Settings { alertsEnabled: boolean; hideOnReturn: boolean; spaceName?: string }
export interface Workspace {
  tasks: Task[]
  routines: Routine[]
  notes: Note[]
  folders: Folder[]
  contacts: Contact[]
  settings: Settings
}
export interface Session extends Workspace {
  id: string
  createdAt: string
  revision: number
}
