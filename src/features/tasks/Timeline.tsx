import { useRef, useState } from 'react';
import { formatDate, localToday, safeAddDays } from '../../core/domain.ts';
import { isoWeekday, WEEKDAY_NAMES } from '../../core/taskDraft.ts';
import { activeTimeline, completedTimeline, type DoneFilter } from '../../core/timeline.ts';
import { Icon, Modal, useWorkspace } from '../../ui/kit.tsx';
import { useSwipe } from '../../ui/useSwipe.ts';
import { useTaskRows, type OpenTask } from './TaskRows.tsx';

export { TaskDetail } from './TaskDetail.tsx';
export { Alerts } from './Alerts.tsx';

const plural = new Intl.PluralRules('uk-UA');
function quantity(count: number, forms: [string, string, string]) {
  const category = plural.select(count);
  return count + ' ' + forms[category === 'one' ? 0 : category === 'few' ? 1 : 2];
}
function records(count: number) {
  return quantity(count, ['запис', 'записи', 'записів']);
}
function dayMonthYear(date: string) {
  return date.split('-').reverse().join('.');
}

export function TaskFeed({ delegated, through, reveal, onMore, onOpen, onContacts }: {
  delegated: boolean;
  through: string;
  reveal?: string | null;
  onMore: () => void;
  onOpen: OpenTask;
  onContacts?: () => void;
}) {
  const { session } = useWorkspace();
  const row = useTaskRows(onOpen);
  const today = localToday();
  const yesterday = safeAddDays(today, -1);
  const tomorrow = safeAddDays(today);
  const label = formatDate(today, { weekday: 'long' });
  const { overdue, current, future, days } = activeTimeline(session.tasks, delegated, through, reveal ?? undefined, today);

  return (
    <section id="tasks-view" aria-label={delegated ? 'Задачі підлеглим' : 'Мої задачі'}
      data-feed={delegated ? 'sub-tasks' : 'my-tasks'}>
      <div id="task-list" className="task-list">
        {overdue.map(([date, tasks]) => (
          <section className="timeline-day" key={date} data-date={date}>
            <h2 className="task-group-label overdue">
              {date === yesterday && 'Вчора · '}{dayMonthYear(date)} · Прострочено
            </h2>
            {tasks.map(row)}
          </section>
        ))}
        <section className="timeline-day is-today" data-date={today}>
          <div className="today-banner">
            <span className="today-pill">СЬОГОДНІ</span>
            <span className="today-date-label">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
            {current.length > 0 && <span className="today-count-badge">{records(current.length)}</span>}
          </div>
          {current.length ? current.map(row) : (
            <div className="today-free-card">
              <span>{delegated
                ? 'На сьогодні доручень немає — натисни «+» внизу, щоб поставити задачу підлеглому.'
                : 'На сьогодні задач немає — натисни великий «+» внизу, щоб додати.'}</span>
              {delegated && !session.contacts.length && onContacts && (
                <button type="button" className="inline-space-link" onClick={onContacts}>
                  <Icon name="user" />Відкрити Книгу підлеглих
                </button>
              )}
            </div>
          )}
        </section>
        {future.length > 0 && (
          <div className="upcoming-divider">
            <span>ДАЛІ ЗА РОЗКЛАДОМ</span>
            <span className="upcoming-horizon-tag">Горизонт: {quantity(days, ['доба', 'доби', 'діб'])}</span>
          </div>
        )}
        {future.map(([date, tasks]) => {
          const day = WEEKDAY_NAMES[isoWeekday(date) - 1];
          const slot = `${date === tomorrow ? 'Завтра · ' : ''}${day}, ${dayMonthYear(date)}`;
          return tasks.length ? (
            <section key={date} className="timeline-day" data-date={date}>
              <h2 className="task-group-label">{slot}</h2>
              {tasks.map(row)}
            </section>
          ) : (
            <div key={date} className="day-slot-empty" data-date={date}>
              <span>{slot}</span><span>Вільно</span>
            </div>
          );
        })}
      </div>
      <div id="timeline-more" className="timeline-more" hidden={through === '9999-12-31'}>
        <button id="load-more-days" className="btn btn-more-days" type="button" onClick={onMore}>
          <span id="load-more-days-label">Наступні 7 діб</span>
          <Icon name="arrow" />
        </button>
      </div>
    </section>
  );
}

const filters: { key: DoneFilter; label: string }[] = [
  { key: 'all', label: 'Усі' }, { key: 'mine', label: 'Мої' }, { key: 'delegated', label: 'Підлеглим' },
];
const PAGE = 60;

export function DoneDialog({ onOpen, onClose }: { onOpen: OpenTask; onClose: () => void }) {
  const { session } = useWorkspace();
  const [selected, setSelected] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const filter = filters[selected].key;
  const { total, groups } = completedTimeline(session.tasks, filter, limit);
  const row = useTaskRows(onOpen, setError);
  const today = localToday();
  const yesterday = safeAddDays(today, -1);

  function select(index: number) {
    const next = (index + filters.length) % filters.length;
    setSelected(next);
    setLimit(PAGE);
    if (panel.current) panel.current.scrollTop = 0;
    tabs.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
  }

  const swipe = useSwipe(direction => select(selected + direction), true, '.task-action,#load-more-done,.creator-footer');
  return (
    <Modal id="done-dialog" className="creator-dialog" labelledBy="done-dialog-heading" onClose={onClose}
      initialFocus="#done-tab-all">
      <div className="creator-card" {...swipe}>
        <div className="creator-head">
          <div className="creator-title-stack">
            <h2 id="done-dialog-heading">Виконані задачі</h2>
            <span id="done-total-label" role="status" className="creator-save-status">{records(total)}</span>
          </div>
        </div>
        <div id="done-filter-bar" ref={tabs} className="done-filter-bar" role="tablist" aria-label="Фільтр виконаних задач"
          onKeyDown={event => {
            if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Home') select(0);
            else if (event.key === 'End') select(filters.length - 1);
            else select(selected + (event.key === 'ArrowLeft' ? -1 : 1));
          }}>
          {filters.map(({ key, label }, index) => (
            <button key={key} id={`done-tab-${key}`} type="button" className="folder-chip" role="tab"
              aria-controls="done-scroll-body" data-done-filter={key} aria-selected={key === filter}
              tabIndex={key === filter ? 0 : -1} onClick={() => select(index)}>{label}</button>
          ))}
        </div>
        <div id="done-scroll-body" className="creator-scroll-body" ref={panel} role="tabpanel"
          aria-labelledby={`done-tab-${filter}`} tabIndex={0}>
          <div id="done-list" className="task-list">
            {groups.map(([date, tasks]) => (
              <section key={date} className="timeline-day" data-date={date}>
                <h2 className="task-group-label">
                  {date === today ? 'Сьогодні · ' : date === yesterday ? 'Вчора · ' : ''}
                  {date === 'unknown' ? 'Без часу виконання' : dayMonthYear(date)}
                </h2>
                {tasks.map(row)}
              </section>
            ))}
          </div>
          <div id="done-empty" className="empty-state compact-empty" hidden={total > 0}>
            <div className="empty-icon"><Icon name="mark" /></div>
            <h2>{filter === 'all' ? 'Немає виконаних задач' : 'За цим фільтром задач немає'}</h2>
            <p>{filter === 'all' ? 'Тут відображатимуться завершені задачі та час їх виконання.'
              : 'Вибери «Усі», щоб переглянути всі виконані задачі.'}</p>
          </div>
          <div id="done-more" className="timeline-more" hidden={total <= limit}>
            <button id="load-more-done" className="btn btn-quiet" type="button"
              onClick={() => setLimit(limit + PAGE)}>Показати попередні виконані</button>
          </div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="creator-footer">
          <button className="btn btn-primary primary-wide creator-done-large" type="button" data-close=""
            onClick={onClose}>Готово<Icon name="check" /></button>
        </div>
      </div>
    </Modal>
  );
}
