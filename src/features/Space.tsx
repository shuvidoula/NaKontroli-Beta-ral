import { useEffect, useState } from 'react';
import { StorageError } from '../core/domain.ts';
import type { Settings } from '../core/model.ts';
import { DEFAULT_SPACE_NAME, normalizeSpaceName, SPACE_NAME_LIMIT } from '../core/spaceName.ts';
import type { usePwa } from '../platform/usePwa.ts';
import { Icon, Modal, useWorkspace } from '../ui/kit.tsx';

export { Contacts } from './Contacts.tsx';

declare const __APP_VERSION__: string;

type Pwa = ReturnType<typeof usePwa>;

interface SpaceProps {
  active: boolean;
  pwa: Pwa;
  onContacts: () => void;
  onDone: () => void;
  onDelete: () => Promise<void>;
  requestPersistence: () => Promise<boolean>;
}

export function InstallDialog({ pwa, onClose }: { pwa: Pwa; onClose: () => void }) {
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const lines = standalone
    ? ['Додаток уже встановлено. Стан офлайн-режиму можна перевірити в розділі «Простір».']
    : ios
      ? [
          'Відкрий цю адресу в Safari.',
          'Натисни «Поширити» (значок квадрата зі стрілкою).',
          'Обери «На початковий екран» → «Додати».',
          'Відкрий додаток із головного екрана з підключенням до інтернету та дочекайся завантаження.',
        ]
      : [
          'У Chrome на телефоні відкрий меню ⋮ та вибери «Встановити додаток» або «Додати на головний екран».',
          'На комп’ютері скористайся значком встановлення в адресному рядку Chrome чи Edge або меню «Файл → Додати в Dock» у Safari на Mac.',
        ];

  return (
    <Modal id="install-dialog" labelledBy="install-title" onClose={onClose}>
      <div className="sheet-handle" />
      <div className="eyebrow">ЗАВЖДИ ПІД РУКОЮ</div>
      <h2 id="install-title">Встановити додаток</h2>
      <div id="install-instructions">
        <ol className="install-steps">{lines.map((line) => <li key={line}>{line}</li>)}</ol>
      </div>
      <p className="helper-note">
        Відкрий додаток за новою іконкою з інтернетом. У розділі «Простір» перевір стан офлайн-режиму.
        Потім спробуй відкрити додаток без мережі. Записи не синхронізуються між браузерами чи пристроями.
      </p>
      <button id="native-install-button" className="btn btn-primary primary-wide" type="button"
        hidden={standalone || !pwa.canInstall} onClick={() => void pwa.install()}>Встановити додаток</button>
      <button className="btn btn-quiet" type="button" data-close="" onClick={onClose}>Готово</button>
    </Modal>
  );
}

function PersistenceStatus({ request }: { request: () => Promise<boolean> }) {
  const [granted, setGranted] = useState<boolean>();
  useEffect(() => {
    let current = true;
    request().catch(() => false).then((result) => { if (current) setGranted(result); });
    return () => { current = false; };
  }, [request]);
  return (
    <p id="persistence-status" className="helper-note" role="status">
      {granted === undefined ? 'Перевіряємо, чи браузер дозволяє постійне зберігання…'
        : granted
          ? 'Браузер дозволив постійне зберігання. Очищення даних сайту видалить записи. Резервних копій немає.'
          : 'Постійне зберігання не підтверджено. За браку місця браузер може видалити записи. Резервних копій немає.'}
    </p>
  );
}

function RenameSpaceDialog({ onClose }: { onClose: () => void }) {
  const { session, save, reload, toast } = useWorkspace();
  const [name, setName] = useState(() => normalizeSpaceName(session.settings.spaceName));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function rename() {
    if (busy) return;
    const spaceName = normalizeSpaceName(name);
    if (spaceName === normalizeSpaceName(session.settings.spaceName)) return onClose();
    setBusy(true);
    setError('');
    try {
      await save({ settings: { ...session.settings, spaceName } });
      onClose();
      toast('Назву сховища змінено');
    } catch (cause) {
      if (cause instanceof StorageError && cause.code === 'CONFLICT') {
        try {
          await reload();
          setError('В іншій вкладці змінили налаштування. Поточна назва — «' +
            normalizeSpaceName(session.settings.spaceName) + '». Щоб зберегти свою, натисни «Зберегти» ще раз.');
        } catch {
          setError('Не вдалося оновити налаштування. Закрий це вікно й повтори спробу.');
        }
      } else {
        setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти назву.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal id="rename-space-dialog" labelledBy="rename-space-title" initialFocus="#rename-space-input"
      onClose={() => { if (!busy) onClose(); }}>
      <div className="sheet-handle" />
      <h2 id="rename-space-title">Назва сховища</h2>
      <form autoComplete="off" onSubmit={event => { event.preventDefault(); void rename(); }}>
        <input id="rename-space-input" className="form-control" type="text" aria-labelledby="rename-space-title"
          aria-describedby="rename-space-hint" value={name} maxLength={SPACE_NAME_LIMIT} placeholder={DEFAULT_SPACE_NAME}
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" readOnly={busy}
          onChange={event => setName(event.currentTarget.value)} />
        <p id="rename-space-hint" className="helper-note">
          Назва шифрується разом із записами. Залиши поле порожнім, щоб повернути назву «{DEFAULT_SPACE_NAME}».
        </p>
        <p className="form-error" role="alert">{error}</p>
        <button id="rename-space-save" type="submit" className="btn btn-primary primary-wide" disabled={busy}>
          {busy ? 'Зберігаємо…' : 'Зберегти'}
        </button>
        <button id="rename-space-cancel" type="button" className="btn btn-quiet" disabled={busy} onClick={onClose}>Скасувати</button>
      </form>
    </Modal>
  );
}

export function Space({ active, pwa, onContacts, onDone, onDelete, requestPersistence }: SpaceProps) {
  const { session, confirm, save, toast } = useWorkspace();
  const [installing, setInstalling] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [pending, setPending] = useState<Settings | null>(null);
  const [deleting, setDeleting] = useState(false);
  const settings = pending ?? session.settings;
  const busy = deleting || !!pending;
  const verify = pwa.verify;
  useEffect(() => { if (active) verify(); }, [active, verify]);

  async function toggle(key: 'alertsEnabled' | 'hideOnReturn', enabled: boolean) {
    if (busy) return;
    const next = { ...session.settings, [key]: enabled };
    setPending(next);
    try {
      await save({ settings: next });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не вдалося зберегти налаштування.', true);
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (busy) return;
    setDeleting(true);
    try {
      const decision = await confirm({
        title: 'Очистити сховище назавжди?',
        text: `Сховище «${normalizeSpaceName(session.settings.spaceName)}» втратить усі задачі, правила повторення, контакти, папки, нотатки та ключ у цьому браузері. Резервної копії немає.`,
        submitLabel: 'Очистити назавжди',
        requireAck: true,
      });
      if (decision === 'submit') await onDelete();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Не вдалося очистити сховище.', true);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section id="space-view" className="space-view-clean" hidden={!active} aria-label="Простір">
      <div className="action-list space-identity">
        <button id="rename-space-button" type="button" className="action-row" disabled={busy} aria-haspopup="dialog"
          onClick={() => setRenaming(true)}>
          <Icon name="shield" />
          <span><strong id="space-name-current" dir="auto">{normalizeSpaceName(settings.spaceName)}</strong>
            <small>Перейменувати сховище</small></span>
          <Icon name="edit" className="icon row-arrow" />
        </button>
      </div>
      <div className="section-label">ПІДЛЕГЛІ ТА АРХІВ</div>
      <div className="action-list">
        <button id="open-contacts-button" type="button" className="action-row" onClick={onContacts}>
          <Icon name="user" />
          <span><strong>Книга підлеглих</strong><small>Список осіб, додаткова інформація та порядок відображення</small></span>
          <span id="contacts-count-badge" className="subtle-tag row-badge">{session.contacts.length}</span>
          <Icon name="arrow" className="icon row-arrow" />
        </button>
        <button id="open-done-button" type="button" className="action-row" onClick={onDone}>
          <Icon name="check" />
          <span><strong>Виконані задачі</strong><small>Перегляд історії завершених особистих і делегованих задач</small></span>
          <span id="done-count-badge" className="subtle-tag row-badge">{session.tasks.filter((task) => task.done).length}</span>
          <Icon name="arrow" className="icon row-arrow" />
        </button>
      </div>

      <div className="section-label">ЗАВЧАСНІ НАГАДУВАННЯ</div>
      <div className="alert-settings">
        <label className="alert-setting-label" htmlFor="alerts-enabled">
          <span>За 60, 30 і 10 хвилин</span>
          <input id="alerts-enabled" className="form-check-input" type="checkbox" role="switch" disabled={busy}
            checked={settings.alertsEnabled} onChange={(event) => void toggle('alertsEnabled', event.currentTarget.checked)} />
        </label>
        <p className="helper-note">Нагадування з’являються для задач із вибраним часом у відкритому додатку.</p>
      </div>

      <div className="section-label">ДОДАТОК ТА ОНОВЛЕННЯ</div>
      <div className="action-list">
        <button type="button" className="action-row install-button" onClick={() => setInstalling(true)}>
          <Icon name="download" />
          <span><strong>Встановити додаток</strong><small>Додати іконку на пристрій і перевірити роботу без мережі</small></span>
          <Icon name="arrow" className="icon row-arrow" />
        </button>
        <button id="check-update-button" type="button" className="action-row" disabled={busy}
          onClick={pwa.waiting ? pwa.apply : pwa.check}>
          <Icon name="refresh" />
          <span><strong id="update-row-title">{pwa.title}</strong><small id="offline-detail">{pwa.detail}</small></span>
          <Icon name="arrow" className="icon row-arrow" />
        </button>
      </div>

      <div className="section-label">ЛОКАЛЬНЕ СХОВИЩЕ</div>
      <div className="alert-settings privacy-settings">
        <label className="alert-setting-label" htmlFor="hide-on-return">
          <span>Приховувати записи після згортання</span>
          <input id="hide-on-return" className="form-check-input" type="checkbox" role="switch" disabled={busy}
            checked={settings.hideOnReturn} onChange={(event) => void toggle('hideOnReturn', event.currentTarget.checked)} />
        </label>
        <p className="helper-note">
          Після повернення торкнися «Показати записи». Це захищає від випадкового погляду.
          Відкрити записи зможе кожен, хто має доступ до цього браузера.
        </p>
        <PersistenceStatus key={session.createdAt} request={requestPersistence} />
      </div>
      <div className="action-list">
        <button id="delete-space-button" type="button" className="action-row danger-text" disabled={busy}
          onClick={() => void remove()}>
          <Icon name="trash" />
          <span><strong>Очистити сховище назавжди</strong><small>Видалити записи та ключ цього сховища з браузера</small></span>
        </button>
      </div>
      <div className="space-footnote"><span>НА КОНТРОЛІ · Shuvi</span><span>Beta v{__APP_VERSION__}</span></div>
      {renaming && <RenameSpaceDialog onClose={() => setRenaming(false)} />}
      {installing && <InstallDialog pwa={pwa} onClose={() => setInstalling(false)} />}
    </section>
  );
}
