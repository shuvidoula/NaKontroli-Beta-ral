import { useState } from 'react'
import { DEFAULT_SPACE_NAME, SPACE_NAME_LIMIT } from '../core/spaceName.ts'
import type { usePwa } from '../platform/usePwa.ts'
import { Icon } from '../ui/kit.tsx'
import { InstallDialog } from './Space.tsx'

interface Props {
  pwa: ReturnType<typeof usePwa>
  damaged: boolean
  busy: boolean
  create: (name?: string) => void
}

export function Welcome({ pwa, damaged, busy, create }: Props) {
  const [installing, setInstalling] = useState(false)
  const [name, setName] = useState('')
  return <div className="app-frame welcome-frame">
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
              <li><Icon name="arrow" /><span>Гортай ліворуч і праворуч між задачами, дорученнями й нотатками.</span></li>
              <li><Icon name="plus" /><span>Натисни <strong>«+»</strong>, щоб додати запис. Зміни зберігаються автоматично.</span></li>
              <li><Icon name="shield" /><span>Записи зашифровані в цьому браузері й відкриваються <strong>без пароля</strong>. Очищення даних сайту видалить їх назавжди.</span></li>
            </ul>
            <p className="privacy-note"><strong>Для особистих справ.</strong> Не записуй тут службову інформацію, координати, бойові завдання чи персональні дані інших людей.</p>
          </div>
          <div className="welcome-art" aria-hidden="true"><div className="art-grid" /><div className="art-target"><svg><use href="#i-mark" /></svg></div></div>
        </section>
      </div>
    </main>
    <footer id="welcome-controls" className="welcome-controls">
      <form className="bottom-inner" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        if (!busy) create(damaged ? undefined : name)
      }}>
        {!damaged && <label className="welcome-name" htmlFor="space-name">
          <span>Назва сховища <small>за бажанням</small></span>
          <input id="space-name" className="form-control" type="text" value={name} placeholder={DEFAULT_SPACE_NAME}
            maxLength={SPACE_NAME_LIMIT} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
            onChange={event => setName(event.currentTarget.value)} disabled={busy} />
        </label>}
        <button id="create-space-button" className="btn btn-primary primary-wide" type="submit" disabled={busy}>
          <Icon name="shield" /><span id="create-space-label">{damaged ? 'ПОВТОРИТИ СПРОБУ' : 'СТВОРИТИ СХОВИЩЕ'}</span><Icon name="arrow" />
        </button>
        <div className="welcome-secondary">
          <button className="text-button install-button" type="button" onClick={() => setInstalling(true)}>Встановити додаток на пристрій</button>
        </div>
      </form>
    </footer>
    {installing && <InstallDialog pwa={pwa} onClose={() => setInstalling(false)} />}
  </div>
}
