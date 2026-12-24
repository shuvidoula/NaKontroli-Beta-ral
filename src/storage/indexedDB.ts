import type { Session, Task, Workspace } from '../core/model.ts';
import {
  StorageError, fail, isObject, isTimestamp, safeJsonParse,
  validateSettings, validateWorkspace,
} from '../core/domain.ts';
import { prepareWorkspaceChange } from '../core/workspaceChange.ts';
import type { OpenWorkspace, WorkspaceRepository } from './repository.ts';
import { deploymentScope } from '../platform/deployment.ts';
import { DEFAULT_SPACE_NAME } from '../core/spaceName.ts';

// Keep the on-disk schema and authenticated metadata encoding for in-place upgrades.
const DATABASE_NAME = deploymentScope(location.href).database;
const DATABASE_VERSION = 1;
const DATA_STORE = 'workspace';
const KEY_STORE = 'keystore';
const RECORD_ID = 'primary';

const FORMAT = 'na-kontroli-local';
const STORAGE_VERSION = 1;
const MAX_WORKSPACE_BYTES = 16 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil((MAX_WORKSPACE_BYTES + 64) / 3) * 4;

interface Metadata {
  id: typeof RECORD_ID;
  revision: number;
  version: typeof STORAGE_VERSION;
  createdAt: string;
}

interface EncryptedRecord extends Metadata {
  format: typeof FORMAT;
  encrypted: { algorithm: 'AES-GCM'; iv: string; ciphertext: string };
}

interface SessionState {
  createdAt: string;
  revision: number;
  workspace: Workspace;
  transactions: Set<IDBTransaction>;
  pending: Promise<unknown>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const sessions = new WeakMap<Session, SessionState>();
let databasePromise: Promise<IDBDatabase> | undefined;

function mapStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  if (error && typeof error === 'object' && 'name' in error && error.name === 'QuotaExceededError') {
    return new StorageError('STORAGE_FULL', 'Недостатньо місця на пристрої. Звільніть пам’ять і повторіть спробу.', { cause: error });
  }
  return new StorageError('STORAGE_UNAVAILABLE', 'Браузер не дозволяє зберегти дані у локальному сховищі.', { cause: error });
}

function getCrypto() {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    fail('CRYPTO_UNAVAILABLE', 'Для захищеного сховища відкрийте застосунок через HTTPS або localhost.');
  }
  return globalThis.crypto;
}

function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function decodeBase64(value: unknown, exactLength?: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length > MAX_BASE64_LENGTH ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) {
    fail('INVALID_RECORD', 'Пошкоджені дані локального сховища.');
  }
  let bytes;
  try {
    bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    fail('INVALID_RECORD', 'Пошкоджені дані локального сховища.');
  }
  if ((exactLength !== undefined && bytes.length !== exactLength) || encodeBase64(bytes) !== value) {
    fail('INVALID_RECORD', 'Пошкоджені дані локального сховища.');
  }
  return bytes;
}

function associatedData(meta: Metadata) {
  return encoder.encode(JSON.stringify({
    format: FORMAT,
    version: meta.version,
    id: meta.id,
    revision: meta.revision,
    createdAt: meta.createdAt,
  }));
}

async function generateDeviceKey(): Promise<CryptoKey> {
  return getCrypto().subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptWorkspace(
  meta: Metadata, workspace: Workspace, key: CryptoKey,
): Promise<EncryptedRecord['encrypted']> {
  const crypto = getCrypto();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({
    version: STORAGE_VERSION,
    tasks: workspace.tasks,
    routines: workspace.routines,
    notes: workspace.notes,
    folders: workspace.folders,
    contacts: workspace.contacts,
    settings: workspace.settings,
  }));
  try {
    if (plaintext.byteLength > MAX_WORKSPACE_BYTES) {
      fail('WORKSPACE_TOO_LARGE', 'Сховище перевищує 16 МБ. Скоротіть кількість або довжину записів.');
    }
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: associatedData(meta), tagLength: 128 },
      key,
      plaintext,
    );
    return {
      algorithm: 'AES-GCM',
      iv: encodeBase64(iv),
      ciphertext: encodeBase64(new Uint8Array(ciphertext)),
    };
  } finally {
    plaintext.fill(0);
  }
}

async function decryptWorkspace(record: EncryptedRecord, key: CryptoKey): Promise<Workspace> {
  let plaintext;
  try {
    plaintext = await getCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: decodeBase64(record.encrypted.iv, 12),
        additionalData: associatedData(record),
        tagLength: 128,
      },
      key,
      decodeBase64(record.encrypted.ciphertext),
    );
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError('INVALID_RECORD', 'Не вдалося перевірити цілісність локального сховища.', { cause: error });
  }
  let data;
  try {
    data = safeJsonParse(decoder.decode(plaintext));
  } catch (error) {
    if (error instanceof StorageError) throw error;
    fail('INVALID_RECORD', 'Дані локального сховища пошкоджено.');
  } finally {
    new Uint8Array(plaintext).fill(0);
  }
  if (!isObject(data) || data.version !== record.version) {
    fail('INVALID_RECORD', 'Формат даних сховища не підтримано.');
  }
  return validateWorkspace(data);
}

function validateRecord(record: unknown): EncryptedRecord {
  if (!isObject(record) || record.id !== RECORD_ID ||
      typeof record.revision !== 'number' || !Number.isSafeInteger(record.revision) || record.revision < 1 ||
      record.format !== FORMAT || record.version !== STORAGE_VERSION ||
      !isTimestamp(record.createdAt) || !isObject(record.encrypted) ||
      record.encrypted.algorithm !== 'AES-GCM' ||
      typeof record.encrypted.iv !== 'string' || typeof record.encrypted.ciphertext !== 'string') {
    fail('INVALID_RECORD', 'Локальне сховище пошкоджено.');
  }
  decodeBase64(record.encrypted.iv, 12);
  const ciphertext = decodeBase64(record.encrypted.ciphertext);
  if (ciphertext.length < 16) fail('INVALID_RECORD', 'Дані сховища неповні.');
  return {
    id: record.id,
    format: record.format,
    version: record.version,
    createdAt: record.createdAt,
    revision: record.revision,
    encrypted: { algorithm: record.encrypted.algorithm, iv: record.encrypted.iv, ciphertext: record.encrypted.ciphertext },
  };
}

function isCryptoKey(value: unknown): value is CryptoKey {
  if (!value || typeof value !== 'object' ||
      !('type' in value) || value.type !== 'secret' ||
      !('extractable' in value) || value.extractable !== false ||
      !('algorithm' in value) || !('usages' in value)) return false;
  const { algorithm, usages } = value;
  return algorithm !== null && typeof algorithm === 'object' &&
    'name' in algorithm && algorithm.name === 'AES-GCM' &&
    'length' in algorithm && algorithm.length === 256 &&
    Array.isArray(usages) && usages.includes('encrypt') && usages.includes('decrypt');
}

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      if (!globalThis.indexedDB) throw new Error('IndexedDB unavailable');
      request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) { reject(mapStorageError(error)); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DATA_STORE)) {
        db.createObjectStore(DATA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE, { keyPath: 'id' });
      }
    };
    let rejected = false;
    request.onblocked = () => {
      rejected = true;
      reject(new StorageError('STORAGE_BLOCKED', 'Закрийте інші вкладки додатка й повторіть спробу.'));
    };
    request.onerror = () => reject(mapStorageError(request.error));
    request.onsuccess = () => {
      const database = request.result;
      if (rejected) { database.close(); return; }
      database.onversionchange = () => { database.close(); databasePromise = undefined; };
      database.onclose = () => { databasePromise = undefined; };
      resolve(database);
    };
  }).catch((error) => { databasePromise = undefined; throw error; });
  return databasePromise;
}

// All requests are issued synchronously in this callback or in their
// success handlers. Awaiting unrelated work would close an IDB transaction.
async function transaction(
  stores: (typeof KEY_STORE | typeof DATA_STORE)[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, abort: (error: unknown) => void) => void,
  session?: Session,
): Promise<void> {
  const database = await openDatabase();
  const state = session ? getSession(session) : null;
  return new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = database.transaction(stores, mode);
    } catch (error) {
      reject(mapStorageError(error));
      return;
    }
    state?.transactions.add(tx);
    let failure: StorageError | undefined;
    const abort = (error: unknown) => {
      failure = mapStorageError(error);
      try { tx.abort(); } catch { reject(failure); }
    };
    tx.oncomplete = () => {
      state?.transactions.delete(tx);
      resolve();
    };
    tx.onabort = () => {
      state?.transactions.delete(tx);
      const revoked = session && !sessions.has(session);
      reject(failure ?? (revoked ? new StorageError('INVALID_SESSION', 'Сесію сховища завершено.') : mapStorageError(tx.error)));
    };
    tx.onerror = (event) => {
      const target = event.target;
      failure ??= mapStorageError(target && 'error' in target ? target.error : tx.error);
    };
    try { run(tx, abort); } catch (error) { abort(error); }
  });
}

async function readStoredBundle() {
  let record: unknown;
  let key: unknown = null;
  await transaction([DATA_STORE, KEY_STORE], 'readonly', (tx) => {
    const dataRequest = tx.objectStore(DATA_STORE).get(RECORD_ID);
    const keyRequest = tx.objectStore(KEY_STORE).get(RECORD_ID);
    dataRequest.onsuccess = () => { record = dataRequest.result; };
    keyRequest.onsuccess = () => {
      const entry: unknown = keyRequest.result;
      if (isObject(entry)) key = entry.key ?? null;
    };
  });
  return { record, key };
}

// Never share array references between the UI and the base revision used
// for optimistic merging. Device keys stay inside individual operations.
function createSession(record: Metadata, workspace: Workspace): Session {
  const { id, createdAt, revision } = record;
  const session = { id, createdAt, revision, ...workspace };
  sessions.set(session, {
    createdAt,
    revision,
    workspace: validateWorkspace(workspace),
    transactions: new Set(),
    pending: Promise.resolve(),
  });
  return session;
}

function getSession(session: Session): SessionState {
  const state = sessions.get(session);
  if (!state) fail('INVALID_SESSION', 'Сховище недоступне.');
  return state;
}

function publish(session: Session, revision: number, workspace: Workspace): Session {
  const state = getSession(session);
  state.workspace = validateWorkspace(workspace);
  state.revision = revision;
  Object.assign(session, workspace, { createdAt: state.createdAt, revision });
  return session;
}

function enqueue<T>(session: Session, operation: (state: SessionState) => Promise<T>): Promise<T> {
  const state = getSession(session);
  const result = state.pending.then(() => operation(getSession(session)));
  state.pending = result.catch(() => {});
  return result;
}

export function revokeSession(session: Session | null): void {
  if (!session) return;
  const state = sessions.get(session);
  sessions.delete(session);
  if (state) {
    for (const tx of state.transactions) {
      try { tx.abort(); } catch { /* Already committed or aborted. */ }
    }
    state.transactions.clear();
    state.workspace = validateWorkspace({});
  }
  session.tasks = [];
  session.routines = [];
  session.notes = [];
  session.folders = [];
  session.contacts = [];
  session.settings = validateSettings();
}

export async function openExistingSpace(): Promise<OpenWorkspace> {
  const { record, key } = await readStoredBundle();
  if (!record && !key) return { status: 'empty', session: null };
  if (!record || !isCryptoKey(key)) return { status: 'damaged', session: null };
  try {
    const validated = validateRecord(record);
    const workspace = await decryptWorkspace(validated, key);
    return { status: 'ready', session: createSession(validated, workspace) };
  } catch (error) {
    if (!(error instanceof StorageError)) throw mapStorageError(error);
    return { status: 'damaged', session: null };
  }
}

export async function createSpace(name?: string): Promise<Session> {
  const key = await generateDeviceKey();
  const empty = validateWorkspace({ settings: { spaceName: name ?? DEFAULT_SPACE_NAME } });
  const meta: Metadata = {
    id: RECORD_ID, revision: 1, version: STORAGE_VERSION, createdAt: new Date().toISOString(),
  };
  const record: EncryptedRecord = {
    ...meta,
    format: FORMAT,
    encrypted: await encryptWorkspace(meta, empty, key),
  };
  await transaction([DATA_STORE, KEY_STORE], 'readwrite', (tx, abort) => {
    const data = tx.objectStore(DATA_STORE);
    const keys = tx.objectStore(KEY_STORE);
    const profiles = data.count();
    const storedKeys = keys.count();
    storedKeys.onsuccess = () => {
      if (profiles.result || storedKeys.result) {
        abort(new StorageError('SPACE_EXISTS', 'Сховище вже створено.'));
        return;
      }
      try {
        data.add(record);
        keys.add({ id: RECORD_ID, key });
      } catch (error) { abort(error); }
    };
  });
  return createSession(record, empty);
}

export async function reloadSession(session: Session, canApply: () => boolean = () => true): Promise<Session | null> {
  getSession(session);
  return enqueue(session, async (state) => {
    const { record, key } = await readStoredBundle();
    getSession(session);
    if (!canApply()) return null;
    if (!isObject(record) || !isCryptoKey(key) || record.createdAt !== state.createdAt) {
      revokeSession(session);
      fail('PROFILE_NOT_FOUND', 'Сховище було очищено.');
    }
    const validated = validateRecord(record);
    if (validated.revision === state.revision) return session;
    let workspace;
    try {
      workspace = await decryptWorkspace(validated, key);
    } catch {
      revokeSession(session);
      fail('INVALID_SESSION', 'Сховище було перестворено в іншій вкладці.');
    }
    getSession(session);
    if (!canApply()) return null;
    return publish(session, validated.revision, workspace);
  });
}

export async function saveTasks(session: Session, tasks: Task[]) {
  return saveWorkspace(session, { tasks });
}

export async function saveWorkspace(session: Session, workspace: Partial<Workspace>): Promise<Session> {
  // Capture the base before enqueueing so a later save from the same tab
  // cannot silently overwrite a concurrent edit.
  const apply = prepareWorkspaceChange(getSession(session), workspace);
  return enqueue(session, async (state) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { record, key } = await readStoredBundle();
      getSession(session);
      if (!isObject(record) || !isCryptoKey(key) || record.createdAt !== state.createdAt) {
        revokeSession(session);
        fail('PROFILE_NOT_FOUND', 'Сховище було очищено в іншому вікні.');
      }
      const validated = validateRecord(record);
      const base = validated.revision === state.revision ? state.workspace : await decryptWorkspace(validated, key);
      getSession(session);
      const next = apply({ revision: validated.revision, workspace: base });
      const meta: Metadata = {
        id: RECORD_ID,
        revision: validated.revision + 1,
        version: STORAGE_VERSION,
        createdAt: state.createdAt,
      };
      const encrypted = await encryptWorkspace(meta, next, key);
      getSession(session);

      // Compare and write in one transaction. If a second tab won the race
      // while we encrypted the data, read the new revision and merge again.
      let raceDetected = false;
      await transaction([DATA_STORE], 'readwrite', (tx, abort) => {
        const data = tx.objectStore(DATA_STORE);
        const request = data.get(RECORD_ID);
        request.onsuccess = () => {
          try {
            getSession(session);
            const current: unknown = request.result;
            if (!isObject(current) || current.createdAt !== state.createdAt) {
              fail('PROFILE_NOT_FOUND', 'Сховище було очищено.');
            }
            if (current.revision !== validated.revision) {
              raceDetected = true;
              return;
            }
            data.put({ ...meta, format: FORMAT, encrypted });
          } catch (error) { abort(error); }
        };
      }, session);
      if (!raceDetected) return publish(session, meta.revision, next);
    }
    fail('CONFLICT', 'Одночасне оновлення в кількох вкладках. Спробуй ще раз.');
  });
}

export async function deleteSpace(session: Session): Promise<void> {
  const { createdAt, revision } = getSession(session);
  return enqueue(session, async () => {
    await transaction([DATA_STORE, KEY_STORE], 'readwrite', (tx, abort) => {
      const data = tx.objectStore(DATA_STORE);
      const request = data.get(RECORD_ID);
      request.onsuccess = () => {
        const record: unknown = request.result;
        if (!isObject(record) || record.createdAt !== createdAt || record.revision !== revision) {
          abort(new StorageError('CONFLICT', 'Сховище змінилося. Закрий це вікно й перевір записи перед видаленням.'));
          return;
        }
        try {
          data.delete(RECORD_ID);
          tx.objectStore(KEY_STORE).delete(RECORD_ID);
        } catch (error) { abort(error); }
      };
    }, session);
    revokeSession(session);
  });
}
export async function requestPersistence() {
  try {
    if (!globalThis.navigator?.storage?.persist) return false;
    if (await globalThis.navigator.storage.persisted?.()) return true;
    return Boolean(await globalThis.navigator.storage.persist());
  } catch { return false; }
}

export const indexedDBRepository: WorkspaceRepository = {
  openExistingSpace,
  createSpace,
  saveWorkspace,
  reloadSession,
  deleteSpace,
  revokeSession,
  requestPersistence,
};
