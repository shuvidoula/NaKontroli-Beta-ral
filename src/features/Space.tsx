import { useEffect, useState } from 'react';
import type { Settings } from '../core/model.ts';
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

export function Space({ active, pwa, onContacts, onDone, onDelete, requestPersistence }: SpaceProps) {
  const { session, confirm, save, toast } = useWorkspace();
  const [installing, setInstalling] = useState(false);
  const [pending, setPending] = useState<Settings | null>(null);
  const [deleting, setDeleting] = useState(false);
  const settings = pending ?? session.settings;
  const busy = deleting || !!pending;
  const verify = pwa.verify;
  useEffect(() => { if (active) verify(); }, [active, verify]);

  async function toggle(key: keyof Settings, enabled: boolean) {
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
        text: 'З цього профілю браузера буде видалено всі задачі, правила повторення, контакти, папки, нотатки та ключ. У застосунку немає резервної копії.',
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
          <span><strong>Очистити сховище назавжди</strong><small>Видалити записи, контакти та ключ із цього профілю браузера</small></span>
        </button>
      </div>
      <div className="space-footnote"><span>НА КОНТРОЛІ · Shuvi</span><span>Beta v{__APP_VERSION__}</span></div>
      {installing && <InstallDialog pwa={pwa} onClose={() => setInstalling(false)} />}
    </section>
  );
}
