import { useState } from 'react'
import type { usePwa } from '../platform/usePwa.ts'
import { Icon } from '../ui/kit.tsx'
import { InstallDialog } from './Space.tsx'

interface Props {
  pwa: ReturnType<typeof usePwa>
  damaged: boolean
  busy: boolean
  create: () => void
}

export function Welcome({ pwa, damaged, busy, create }: Props) {
  const [installing, setInstalling] = useState(false)
  return <div className="app-frame">
    <main id="swipe-surface">
      <div id="feed-scroll">
        <section id="welcome-view" className="welcome-view" aria-labelledby="welcome-title">
          <div className="welcome-copy">
            <div className="eyebrow space-name-tag">НА КОНТРОЛІ · BETA</div>
            <h1 id="welcome-title">БАЖАЮ<br />МІЦНОГО<span className="olive-dot">!</span></h1>
            <p className="welcome-intro">Особисті задачі, доручення й нотатки — <strong>НА КОНТРОЛІ.</strong></p>
            {damaged && <p id="welcome-damaged-note" className="storage-repair-note" role="alert">
              Не вдалося прочитати записи або ключ. Дані залишено без змін. Закрий інші вкладки застосунку й повтори спробу. Не очищуй дані сайту, якщо записи важливі.
            </p>}
            <ul className="welcome-points">
              <li><Icon name="arrow" /><span>Гортай вліво або вправо між розділами <strong>Мої задачі</strong>, <strong>Задачі підлеглим</strong> й <strong>Нотатки</strong>.</span></li>
              <li><Icon name="plus" /><span>Великий <strong>«+»</strong> миттєво створює запис для поточного розділу з автозбереженням</span></li>
              <li><Icon name="shield" /><span>Записи зберігаються в цьому браузері й відкриваються <strong>без пароля</strong>. Очищення даних сайту видалить їх без можливості відновлення.</span></li>
            </ul>
            <p className="privacy-note"><strong>Для особистих справ.</strong> Не записуй тут службову інформацію, координати, бойові завдання чи персональні дані інших людей.</p>
          </div>
          <div className="welcome-art" aria-hidden="true"><div className="art-grid" /><div className="art-target"><svg><use href="#i-mark" /></svg></div></div>
        </section>
      </div>
    </main>
    <footer id="welcome-controls" className="welcome-controls">
      <div className="bottom-inner">
        <button id="create-space-button" className="btn btn-primary primary-wide" type="button" disabled={busy} onClick={create}>
          <Icon name="shield" /><span id="create-space-label">{damaged ? 'ПОВТОРИТИ СПРОБУ' : 'СТВОРИТИ СХОВИЩЕ'}</span><Icon name="arrow" />
        </button>
        <div className="welcome-secondary">
          <button className="text-button install-button" type="button" onClick={() => setInstalling(true)}>Встановити додаток на пристрій</button>
        </div>
      </div>
    </footer>
    {installing && <InstallDialog pwa={pwa} onClose={() => setInstalling(false)} />}
  </div>
}
