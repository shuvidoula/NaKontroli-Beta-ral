import { normalizeSpaceName } from './spaceName.ts';
import type {
  Assignee, Completion, Contact, Folder, Note, Routine, Settings, Step, Task, Workspace,
} from './model.ts';

// Calendar rules, validation and optimistic merging are independent of browser storage.
const MAX_TASKS = 20000;
const MAX_STEPS = 100;
const MAX_COMPLETION_HISTORY = 10000;
const MAX_ROUTINES = 500;
const MAX_EXCLUDED_DATES = 10000;
const MAX_NOTES = 5000;
const MAX_FOLDERS = 100;
const MAX_CONTACTS = 200;

const UNSAFE_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;

export class StorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'StorageError';
    this.code = code;
  }
}

export function fail(code: string, message: string): never {
  throw new StorageError(code, message);
}

export function sanitizeText(value: unknown, { singleLine = false } = {}) {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFC').replace(/\r\n?/gu, '\n').replace(UNSAFE_CHARS_RE, '');
  return singleLine ? cleaned.replace(/[\n\t]+/gu, ' ') : cleaned;
}

export function localToday(now = new Date()) {
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function localTime(now = new Date()) {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || year > 9999) return null;
  const date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(year, month - 1, day);
  return localToday(date) === value ? date : null;
}

export function addDays(value: string, count = 1) {
  const date = parseDate(value);
  if (!date || !Number.isInteger(count)) throw new Error('Вибери коректну дату.');
  date.setDate(date.getDate() + count);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() < 1 || date.getFullYear() > 9999) {
    throw new Error('Це остання доступна дата.');
  }
  return localToday(date);
}

export function addMinutes(date: string, time: string, minutes = 30) {
  if (!time || typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time)) {
    throw new Error('Вибери коректний час.');
  }
  if (!parseDate(date)) throw new Error('Вибери коректну дату.');
  if (!Number.isSafeInteger(minutes)) throw new Error('Вкажи коректну кількість хвилин.');
  const [hours, minute] = time.split(':').map(Number);
  const total = hours * 60 + minute + minutes;
  const days = Math.floor(total / 1440);
  const clockMinutes = ((total % 1440) + 1440) % 1440;
  return {
    date: addDays(date, days),
    time: `${String(Math.floor(clockMinutes / 60)).padStart(2, '0')}:${String(clockMinutes % 60).padStart(2, '0')}`,
  };
}

export function nextHalfHour(date: string, time: string) {
  addMinutes(date, time, 0);
  return addMinutes(date, time, 30 - (Number(time.slice(3)) % 30));
}

export function formatDate(value: string, options: Intl.DateTimeFormatOptions = {}) {
  const date = parseDate(value);
  if (!date) return 'Без дати';
  return new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', ...options }).format(date);
}

export function safeAddDays(value: string, count = 1) {
  try {
    return addDays(value, count);
  } catch {
    return null;
  }
}

export function relativeDate(value: string, today = localToday()) {
  if (value === today) return 'Сьогодні';
  if (value === safeAddDays(today, 1)) return 'Завтра';
  if (value === safeAddDays(today, -1)) return 'Вчора';
  return formatDate(value, { year: 'numeric' });
}

export function normalizeFolderName(name: unknown) {
  if (typeof name !== 'string') fail('INVALID_FOLDERS', 'Введіть назву папки.');
  const normalized = sanitizeText(name, { singleLine: true }).trim().replace(/\s+/gu, ' ');
  if (!normalized || normalized.length > 40) {
    fail('INVALID_FOLDERS', 'Назва папки має містити від 1 до 40 символів.');
  }
  return normalized;
}

export function normalizeContactFields(line1Raw: unknown, line2Raw: unknown = '') {
  if (typeof line1Raw !== 'string') fail('INVALID_CONTACTS', 'Вкажи нікнейм у рядку 1.');
  const line1 = sanitizeText(line1Raw, { singleLine: true }).trim().replace(/\s+/gu, ' ');
  if (!line1 || line1.length > 80) {
    fail('INVALID_CONTACTS', 'Рядок 1 (нікнейм) має містити від 1 до 80 символів.');
  }
  if (line2Raw !== undefined && line2Raw !== null && typeof line2Raw !== 'string') {
    fail('INVALID_CONTACTS', 'Некоректний рядок 2 контакту.');
  }
  const line2 = sanitizeText(line2Raw ?? '', { singleLine: true }).trim().replace(/\s+/gu, ' ');
  if (line2.length > 120) {
    fail('INVALID_CONTACTS', 'Рядок 2 (додаткова інформація) має містити до 120 символів.');
  }
  return { line1, line2 };
}

function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function safeJsonParse(text: string): unknown {
  return JSON.parse(text, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      fail('INVALID_RECORD', 'Виявлено заборонений ключ у даних сховища.');
    }
    return value;
  });
}

export function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function isCalendarDate(value: unknown): value is string {
  return Boolean(parseDate(value));
}

function isTimeOrNull(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value));
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}

function validateCompletion(entity: Record<string, unknown>): Omit<Completion, 'done'> {
  const completedAt = entity.completedAt ?? null;
  const history = entity.completionHistory ?? [];
  if ((completedAt !== null && !isTimestamp(completedAt)) ||
      !isList(history) || history.length > MAX_COMPLETION_HISTORY) {
    fail('INVALID_TASKS', 'Некоректна дата або історія виконання.');
  }
  const completionHistory = history.map((event) => {
    if (!isObject(event) || !isTimestamp(event.at) || typeof event.done !== 'boolean') {
      fail('INVALID_TASKS', 'Історія виконання містить некоректний запис.');
    }
    return { at: event.at, done: event.done };
  });
  const latest = completionHistory[completionHistory.length - 1];
  if ((latest && latest.done !== entity.done) ||
      completedAt !== (entity.done && latest ? latest.at : null)) {
    fail('INVALID_TASKS', 'Статус виконання не відповідає історії виконання.');
  }
  return { completedAt, completionHistory };
}

function checkCompletedSteps(task: { done: boolean; steps?: unknown }) {
  if (task.done && Array.isArray(task.steps) && task.steps.some((step) => !step.done)) {
    fail('INCOMPLETE_STEPS', 'Спочатку виконай усі кроки задачі.');
  }
}

export function transitionCompletion<T extends { done: boolean }>(
  entity: T, done: boolean, at = new Date().toISOString(),
): Omit<T, keyof Completion> & Completion {
  if (!isObject(entity) || typeof entity.done !== 'boolean' || typeof done !== 'boolean') {
    fail('INVALID_TASKS', 'Некоректний статус виконання.');
  }
  const completion = validateCompletion(entity);
  if (entity.done === done) return { ...entity, ...completion };
  if (!isTimestamp(at)) fail('INVALID_TASKS', 'Некоректна дата виконання.');
  if (completion.completionHistory.length >= MAX_COMPLETION_HISTORY) {
    fail('INVALID_TASKS', 'Історія виконання вже містить 10 000 записів.');
  }
  const updated = {
    ...entity,
    done,
    completedAt: done ? at : null,
    completionHistory: [...completion.completionHistory, { at, done }],
  };
  checkCompletedSteps(updated);
  return updated;
}

function validateSteps(steps: unknown): Step[] {
  if (!isList(steps) || steps.length > MAX_STEPS) {
    fail('INVALID_TASKS', `Задача може містити до ${MAX_STEPS} кроків.`);
  }
  const ids = new Set<string>();
  return steps.map((step) => {
    if (!isObject(step) || !isId(step.id) || ids.has(step.id) || typeof step.done !== 'boolean') {
      fail('INVALID_TASKS', 'Некоректний етап задачі.');
    }
    const title = sanitizeText(step.title, { singleLine: true }).trim();
    if (!title || title.length > 500) {
      fail('INVALID_TASKS', 'Крок задачі має містити текст до 500 символів.');
    }
    ids.add(step.id);
    return { id: step.id, title, done: step.done, ...validateCompletion(step) };
  });
}

type ContactLookup = ReadonlyMap<string, Contact> | null;
interface ValidationOptions { contactsById?: ContactLookup; enforceCompletion?: boolean }

function resolveAssignee(
  entity: Record<string, unknown>, contactsById: ContactLookup, errorCode: string,
): Assignee {
  const delegated = Boolean(entity.delegated);
  if (!delegated) {
    return { delegated: false, contactId: null, contactLabel: '', contactSub: '' };
  }
  const rawId = entity.contactId ?? null;
  if (rawId !== null && !isId(rawId)) {
    fail(errorCode, 'Некоректний ідентифікатор контакту.');
  }
  const contact = rawId ? contactsById?.get(rawId) : undefined;
  return {
    delegated: true,
    contactId: contactsById && !contact ? null : rawId,
    contactLabel: contact?.line1 ?? sanitizeText(entity.contactLabel, { singleLine: true }).trim().slice(0, 80),
    contactSub: contact?.line2 ?? sanitizeText(entity.contactSub, { singleLine: true }).trim().slice(0, 120),
  };
}

export function validateContacts(contacts: unknown = []): Contact[] {
  if (!isList(contacts) || contacts.length > MAX_CONTACTS) {
    fail('INVALID_CONTACTS', `Сховище може містити до ${MAX_CONTACTS} контактів.`);
  }
  const ids = new Set<string>();
  return contacts.map((contact) => {
    if (!isObject(contact) || !isId(contact.id) || ids.has(contact.id) ||
        !isTimestamp(contact.createdAt) || !isTimestamp(contact.updatedAt)) {
      fail('INVALID_CONTACTS', 'Некоректні дані контакту.');
    }
    const { line1, line2 } = normalizeContactFields(contact.line1, contact.line2 ?? '');
    ids.add(contact.id);
    return { id: contact.id, line1, line2, createdAt: contact.createdAt, updatedAt: contact.updatedAt };
  });
}

export function validateTasks(
  tasks: unknown, { enforceCompletion = false, contactsById = null }: ValidationOptions = {},
): Task[] {
  if (!isList(tasks) || tasks.length > MAX_TASKS) {
    fail('INVALID_TASKS', `Сховище може містити до ${MAX_TASKS.toLocaleString('uk-UA')} задач.`);
  }
  const ids = new Set<string>();
  const occurrenceKeys = new Set<string>();
  return tasks.map((task) => {
    if (!isObject(task) || !isId(task.id) || ids.has(task.id) ||
        !isCalendarDate(task.date) || typeof task.done !== 'boolean' ||
        !isTimestamp(task.createdAt) || !isTimestamp(task.updatedAt)) {
      fail('INVALID_TASKS', 'Перевір назву та дату задачі.');
    }
    const title = sanitizeText(task.title).trim();
    if (!title || title.length > 500) {
      fail('INVALID_TASKS', 'Назва задачі має містити від 1 до 500 символів.');
    }
    const time = task.time ?? null;
    if (!isTimeOrNull(time)) {
      fail('INVALID_TASKS', 'Час задачі має бути у форматі ГГ:ХХ або порожнім («Протягом дня»).');
    }
    const steps = validateSteps(task.steps ?? []);
    const routineId = task.routineId ?? null;
    const occurrenceDate = task.occurrenceDate ?? null;
    if ((routineId !== null && (!isId(routineId) || routineId.length > 114)) ||
        (occurrenceDate !== null && !isCalendarDate(occurrenceDate)) ||
        ((routineId === null) !== (occurrenceDate === null))) {
      fail('INVALID_TASKS', 'Некоректний зв’язок задачі з повторенням.');
    }
    if (routineId !== null) {
      const key = `${routineId}\0${occurrenceDate}`;
      if (occurrenceKeys.has(key)) fail('INVALID_TASKS', 'Сховище містить дубль повторюваної задачі за одну дату.');
      occurrenceKeys.add(key);
    }
    if (enforceCompletion) checkCompletedSteps({ done: task.done, steps });
    const assignee = resolveAssignee(task, contactsById, 'INVALID_TASKS');
    ids.add(task.id);
    return {
      id: task.id,
      title,
      date: task.date,
      time,
      steps,
      routineId,
      occurrenceDate,
      ...assignee,
      done: task.done,
      ...validateCompletion(task),
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  });
}

function isFrequency(value: unknown): value is Routine['frequency'] {
  return value === 'daily' || value === 'weekly' || value === 'monthly';
}

function isWeekday(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;
}

export function validateRoutines(
  routines: unknown, { contactsById = null }: ValidationOptions = {},
): Routine[] {
  if (!isList(routines) || routines.length > MAX_ROUTINES) {
    fail('INVALID_ROUTINES', `Сховище може містити до ${MAX_ROUTINES} правил повторення.`);
  }
  const ids = new Set<string>();
  return routines.map((rule) => {
    if (!isObject(rule)) fail('INVALID_ROUTINES', 'Некоректне правило повторення.');
    const time = rule.time ?? null;
    if (!isId(rule.id) || rule.id.length > 114 || ids.has(rule.id) ||
        !isFrequency(rule.frequency) ||
        !isCalendarDate(rule.startDate) || !isTimeOrNull(time) ||
        !isTimestamp(rule.createdAt) || !isTimestamp(rule.updatedAt) ||
        !isList(rule.steps) || rule.steps.length > MAX_STEPS ||
        !isList(rule.excludedDates) || rule.excludedDates.length > MAX_EXCLUDED_DATES) {
      fail('INVALID_ROUTINES', 'Некоректне правило повторення.');
    }
    const title = sanitizeText(rule.title).trim();
    if (!title || title.length > 500) {
      fail('INVALID_ROUTINES', 'Назва повторюваної задачі має містити до 500 символів.');
    }
    const weekdays = rule.weekdays ?? [];
    if (!isList(weekdays) || weekdays.length > 7 ||
        !weekdays.every(isWeekday) ||
        new Set(weekdays).size !== weekdays.length ||
        (rule.frequency === 'weekly' ? weekdays.length === 0 : weekdays.length !== 0)) {
      fail('INVALID_ROUTINES', 'Вибери дні тижня для щотижневого повторення.');
    }
    ids.add(rule.id);
    const stepIds = new Set<string>();
    const steps = rule.steps.map((step) => {
      if (!isObject(step) || !isId(step.id) || stepIds.has(step.id)) {
        fail('INVALID_ROUTINES', 'Некоректний крок повторюваної задачі.');
      }
      const stepTitle = sanitizeText(step.title, { singleLine: true }).trim();
      if (!stepTitle || stepTitle.length > 500) {
        fail('INVALID_ROUTINES', 'Крок повторюваної задачі має містити текст до 500 символів.');
      }
      stepIds.add(step.id);
      return { id: step.id, title: stepTitle };
    });
    const excluded = new Set<string>();
    for (const date of rule.excludedDates) {
      if (!isCalendarDate(date) || excluded.has(date)) fail('INVALID_ROUTINES', 'Некоректний список пропущених дат.');
      excluded.add(date);
    }
    const assignee = resolveAssignee(rule, contactsById, 'INVALID_ROUTINES');
    return {
      id: rule.id,
      title,
      frequency: rule.frequency,
      startDate: rule.startDate,
      time,
      ...assignee,
      createdAt: rule.createdAt,
      updatedAt: rule.updatedAt,
      steps,
      excludedDates: [...excluded].sort(),
      weekdays: [...weekdays].sort((a, b) => a - b),
    };
  });
}

export function validateFolders(folders: unknown = []): Folder[] {
  if (!isList(folders) || folders.length > MAX_FOLDERS) {
    fail('INVALID_FOLDERS', `Сховище може містити до ${MAX_FOLDERS} папок.`);
  }
  const ids = new Set<string>();
  return folders.map((folder) => {
    if (!isObject(folder) || !isId(folder.id) || ids.has(folder.id) ||
        !isTimestamp(folder.createdAt) || !isTimestamp(folder.updatedAt)) {
      fail('INVALID_FOLDERS', 'Некоректні дані папки нотаток.');
    }
    const name = normalizeFolderName(folder.name);
    ids.add(folder.id);
    return { id: folder.id, name, createdAt: folder.createdAt, updatedAt: folder.updatedAt };
  });
}

export function validateNotes(
  notes: unknown = [], { folderIds = null }: { folderIds?: ReadonlySet<string> | null } = {},
): Note[] {
  if (!isList(notes) || notes.length > MAX_NOTES) {
    fail('INVALID_NOTES', 'Сховище може містити до 5 000 нотаток.');
  }
  const ids = new Set<string>();
  return notes.map((note) => {
    if (!isObject(note) || !isId(note.id) || ids.has(note.id) ||
        typeof note.title !== 'string' || typeof note.body !== 'string' ||
        typeof note.pinned !== 'boolean' ||
        (note.folderId !== undefined && note.folderId !== null && !isId(note.folderId)) ||
        !isTimestamp(note.createdAt) || !isTimestamp(note.updatedAt)) {
      fail('INVALID_NOTES', 'Перевір нотатку.');
    }
    const title = sanitizeText(note.title, { singleLine: true });
    const body = sanitizeText(note.body);
    if (title.length > 160 || body.length > 100000) {
      fail('INVALID_NOTES', 'Ліміт заголовка — 160 символів, тексту — 100 000.');
    }
    ids.add(note.id);
    const rawFolderId = note.folderId ?? null;
    const folderId = rawFolderId && (!folderIds || folderIds.has(rawFolderId)) ? rawFolderId : null;
    return {
      id: note.id,
      title,
      body,
      folderId,
      pinned: note.pinned,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    };
  });
}

export function validateSettings(input: unknown = {}): Settings {
  const settings = isObject(input) ? input : {};
  return {
    alertsEnabled: typeof settings.alertsEnabled === 'boolean' ? settings.alertsEnabled : true,
    hideOnReturn: settings.hideOnReturn === true,
    ...(typeof settings.spaceName === 'string' ? { spaceName: normalizeSpaceName(settings.spaceName) } : {}),
  };
}

function daysInMonth(year: number, month: number) {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function datesForRule(rule: Routine, from: string, to: string): string[] {
  if (from > to || rule.startDate > to) return [];
  const first = from > rule.startDate ? from : rule.startDate;
  const excluded = new Set(rule.excludedDates);
  const dates: string[] = [];
  const include = (date: string) => {
    if (date < first || date > to || excluded.has(date)) return;
    if (dates.length >= MAX_TASKS) fail('TOO_MANY_TASKS', 'Повторення створює понад 20 000 задач.');
    dates.push(date);
  };
  if (rule.frequency === 'daily' || rule.frequency === 'weekly') {
    let date = first;
    let weekday = new Date(`${first}T12:00:00.000Z`).getUTCDay() || 7;
    let remaining = Math.round((Date.parse(`${to}T12:00:00.000Z`) - Date.parse(`${first}T12:00:00.000Z`)) / 86400000);
    if (rule.frequency === 'weekly') {
      const firstOffset = Math.min(...rule.weekdays.map((day) => (day - weekday + 7) % 7));
      if (firstOffset > remaining) return dates;
      date = addDays(date, firstOffset);
      weekday = ((weekday - 1 + firstOffset) % 7) + 1;
      remaining -= firstOffset;
    }
    while (date <= to) {
      include(date);
      const increment = rule.frequency === 'daily' ? 1 : Math.min(...rule.weekdays.map((day) => (day - weekday + 7) % 7 || 7));
      if (increment > remaining) break;
      date = addDays(date, increment);
      weekday = ((weekday - 1 + increment) % 7) + 1;
      remaining -= increment;
    }
  } else {
    const anchorDay = Number(rule.startDate.slice(8));
    let [year, month] = first.slice(0, 7).split('-').map(Number);
    const endMonth = to.slice(0, 7);
    while (`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}` <= endMonth) {
      const lastDay = daysInMonth(year, month);
      include(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(anchorDay, lastDay)).padStart(2, '0')}`);
      if (year === 9999 && month === 12) break;
      if (month === 12) { month = 1; year += 1; } else month += 1;
    }
  }
  return dates;
}

export function occurrenceDates(rule: Routine, from: string, to: string) {
  if (!isCalendarDate(from) || !isCalendarDate(to)) fail('INVALID_RECURRENCE', 'Вибери коректну дату повторення.');
  return datesForRule(validateRoutines([rule])[0], from, to);
}

export function materializeRoutines(
  tasks: Task[], routines: Routine[], throughDate: string, { now = new Date().toISOString() } = {},
): Task[] {
  if (!isCalendarDate(throughDate)) fail('INVALID_RECURRENCE', 'Вибери коректну дату повторення.');
  if (!isTimestamp(now)) fail('INVALID_RECURRENCE', 'Некоректний час створення повторення.');
  const result = validateTasks(tasks);
  const rules = validateRoutines(routines);
  const ids = new Map(result.map((task) => [task.id, task]));
  const occurrences = new Set(
    result.filter((task) => task.routineId !== null).map((task) => `${task.routineId}\0${task.occurrenceDate}`),
  );
  for (const rule of rules) {
    for (const date of datesForRule(rule, rule.startDate, throughDate)) {
      const occurrenceKey = `${rule.id}\0${date}`;
      if (occurrences.has(occurrenceKey)) continue;
      const id = `r_${rule.id}_${date}`;
      if (ids.has(id)) fail('OCCURRENCE_CONFLICT', 'Ідентифікатор повторення вже зайнятий іншою задачею.');
      if (result.length >= MAX_TASKS) fail('TOO_MANY_TASKS', 'Повторення створює понад 20 000 задач.');
      const task: Task = {
        id,
        title: rule.title,
        date,
        time: rule.time,
        routineId: rule.id,
        occurrenceDate: date,
        delegated: rule.delegated,
        contactId: rule.contactId,
        contactLabel: rule.contactLabel,
        contactSub: rule.contactSub,
        steps: rule.steps.map((step) => ({ ...step, done: false, completedAt: null, completionHistory: [] })),
        done: false,
        completedAt: null,
        completionHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      result.push(task);
      ids.set(id, task);
      occurrences.add(occurrenceKey);
    }
  }
  return result;
}

function isPristine(task: Task, rule: Routine) {
  return (
    !task.done &&
    task.completedAt === null &&
    task.completionHistory.length === 0 &&
    task.createdAt === task.updatedAt &&
    task.title === rule.title &&
    task.time === rule.time &&
    task.delegated === rule.delegated &&
    task.contactId === rule.contactId &&
    task.contactLabel === rule.contactLabel &&
    task.contactSub === rule.contactSub &&
    task.date === task.occurrenceDate &&
    task.steps.length === rule.steps.length &&
    task.steps.every(
      (step, index) =>
        !step.done &&
        step.completedAt === null &&
        step.completionHistory.length === 0 &&
        step.id === rule.steps[index].id &&
        step.title === rule.steps[index].title,
    )
  );
}

export function reconcileRoutine(
  tasks: Task[], oldRule: Routine | null, newRule: Routine | null, today: string,
): Task[] {
  if (!isCalendarDate(today)) fail('INVALID_RECURRENCE', 'Некоректна поточна дата.');
  const normalized = validateTasks(tasks);
  const previous = oldRule == null ? null : validateRoutines([oldRule])[0];
  const replacement = newRule == null ? null : validateRoutines([newRule])[0];
  if (previous && replacement && previous.id !== replacement.id) {
    fail('INVALID_RECURRENCE', 'Не можна змінювати ідентифікатор правила повторення.');
  }
  if (!previous) return normalized;
  return normalized.filter(
    (task) => task.routineId !== previous.id || task.occurrenceDate === null || task.occurrenceDate < today || !isPristine(task, previous),
  );
}

function conflict(): never {
  fail('CONFLICT', 'В іншій вкладці є нові зміни. Цю версію не збережено. Перевір обидві версії перед тим, як відкинути свої зміни.');
}

// Only compare normalized data. The private session arrays are replaced, never mutated.
function sameValue(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function mergeRows<T extends { id: string }>(before: T[], local: T[], latest: T[]): T[] {
  const original = new Map(before.map((row) => [row.id, row]));
  const current = new Map(latest.map((row) => [row.id, row]));
  const changed = new Set(original.keys());
  const edits: T[] = [];
  for (const row of local) {
    if (sameValue(original.get(row.id), row)) {
      changed.delete(row.id);
    } else {
      changed.add(row.id);
      edits.push(row);
    }
  }
  // Includes deletions. Never resurrect a remotely deleted row or discard remote edits.
  for (const id of changed) {
    if (!sameValue(original.get(id), current.get(id))) conflict();
  }
  return [...edits, ...latest.filter((row) => !changed.has(row.id))];
}

export function mergeWorkspaceChanges(
  before: Workspace, changes: Partial<Workspace>, latest: Workspace,
): Partial<Workspace> {
  const merged = { ...changes };
  const changed = (name: keyof Workspace) => !sameValue(before[name], latest[name]);
  // Contact order, folder names and recurrence rules have collection-wide constraints.
  for (const name of ['contacts', 'folders', 'settings', 'routines'] as const) {
    if (changes[name] && changed(name)) conflict();
  }
  if (changes.notes) {
    merged.notes = mergeRows(before.notes, changes.notes, latest.notes);
  }
  if ((changes.tasks || changes.routines) && changed('contacts')) conflict();
  if (changes.routines && changed('tasks')) conflict();
  if (changes.tasks) {
    if (changed('routines')) conflict();
    merged.tasks = mergeRows(before.tasks, changes.tasks, latest.tasks);
  }
  return merged;
}


// Use the same checks for decoded local data and future remote snapshots.
// Missing collections in earlier versions default to empty lists.
export function validateWorkspace(data: unknown, enforceCompletion = false): Workspace {
  if (!isObject(data)) fail('INVALID_RECORD', 'Формат даних сховища не підтримано.');
  const contacts = validateContacts(data.contacts ?? []);
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact]));
  const tasks = validateTasks(data.tasks ?? [], { contactsById, enforceCompletion });
  const routines = validateRoutines(data.routines ?? [], { contactsById });
  const folders = validateFolders(data.folders ?? []);
  const folderIds = new Set(folders.map((folder) => folder.id));
  const notes = validateNotes(data.notes ?? [], { folderIds });
  const settings = validateSettings(data.settings ?? {});
  return { tasks, routines, notes, folders, contacts, settings };
}

export function validateChanges(workspace: unknown): Partial<Workspace> {
  if (!isObject(workspace)) fail('INVALID_TASKS', 'Некоректні дані сховища.');
  const changes: Partial<Workspace> = {};
  if (workspace.contacts !== undefined) changes.contacts = validateContacts(workspace.contacts);
  if (workspace.tasks !== undefined) changes.tasks = validateTasks(workspace.tasks, { enforceCompletion: true });
  if (workspace.routines !== undefined) changes.routines = validateRoutines(workspace.routines);
  if (workspace.folders !== undefined) changes.folders = validateFolders(workspace.folders);
  if (workspace.notes !== undefined) changes.notes = validateNotes(workspace.notes);
  if (workspace.settings !== undefined) changes.settings = validateSettings(workspace.settings);
  if (!Object.keys(changes).length) fail('INVALID_TASKS', 'Немає даних для збереження.');

  return changes;
}
