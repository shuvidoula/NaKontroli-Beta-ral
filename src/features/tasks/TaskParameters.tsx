import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { localTime, localToday, nextHalfHour } from '../../core/domain.ts';
import {
  changeDate, collectSteps, isoWeekday, parameterError, TIME_RE, WEEKDAY_NAMES, type TaskDraft,
} from '../../core/taskDraft.ts';
import { Icon, Modal } from '../../ui/kit.tsx';
import { TaskSteps } from './TaskSteps.tsx';

const DAYS = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота', 'Неділя'];
const PRESETS = [
  ['1234567', 'Щодня'], ['12345', 'Будні'], ['monthly', 'Щомісяця'],
] as const;

export function saveShortcut(event: KeyboardEvent, close: () => void) {
  if (event.nativeEvent.isComposing || (!event.ctrlKey && !event.metaKey)) return;
  if (event.code !== 'KeyS' && event.key !== 'Enter') return;
  event.preventDefault();
  event.stopPropagation();
  close();
}

export function showPicker(input: HTMLInputElement) {
  try { input.showPicker?.(); } catch { /* Native controls remain available. */ }
}

export function TaskParameters({ draft, update, onClose, status, state, repeatText, saveError }: {
  draft: TaskDraft;
  update: (changes: Partial<TaskDraft>) => void;
  onClose: () => void;
  status: string;
  state: string;
  repeatText: string;
  saveError: string;
}) {
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const focusTime = useRef(false);
  const { time, repeat, weekdays } = draft;
  const monthly = repeat === 'monthly';
  const preset = monthly ? 'monthly' : weekdays.join('');
  const hasTime = time !== null;
  const invalidRepeat = repeat === 'weekly' && !weekdays.length;

  useLayoutEffect(() => {
    if (hasTime && focusTime.current) {
      focusTime.current = false;
      input.current?.focus({ preventScroll: true });
    }
  }, [hasTime]);

  function change(values: Partial<TaskDraft>) {
    setError('');
    update(values);
  }

  function close() {
    const issue = parameterError(draft);
    if (issue) {
      setError(issue);
      if (time !== null && !TIME_RE.test(time)) input.current?.focus();
      return;
    }
    if (draft.pending || draft.steps.some(s => !s.title.trim())) {
      change({ steps: collectSteps(draft), pending: null });
    }
    onClose();
  }

  function advanceTime() {
    try {
      const next = nextHalfHour(draft.date || localToday(), time || localTime());
      change({ ...changeDate(draft, next.date), time: next.time });
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Вибери коректний час.');
    }
  }

  function toggleDay(day: number) {
    const next = weekdays.includes(day) ? weekdays.filter(n => n !== day) : [...weekdays, day].sort();
    change({ repeat: 'weekly', weekdays: next, weekdaysTouched: true });
  }

  return (
    <Modal id="task-params-dialog" className="creator-dialog params-dialog" labelledBy="task-params-heading"
      onClose={close} initialFocus="#task-params-heading">
      <div className="creator-card params-card" onKeyDown={event => saveShortcut(event, close)}>
        <div className="creator-head">
          <div className="creator-title-stack">
            <h2 id="task-params-heading" tabIndex={-1}>Додаткові параметри</h2>
            <span id="task-params-save-status" className={`creator-save-status ${state}`}>{status}</span>
          </div>
        </div>
        <div id="task-params-scroll-body" className="creator-scroll-body">
          <section className="param-section" aria-labelledby="param-time-label">
            <div className="field-header-row">
              <span id="param-time-label" className="form-label">Час</span>
              <span id="time-status" className={`field-status-hint${hasTime ? ' active-hint' : ''}`}>
                {hasTime ? time || 'Точний час' : 'Протягом дня'}
              </span>
            </div>
            <button id="add-time-btn" className="btn expand-plus-btn" type="button" hidden={hasTime}
              aria-label="Вказати точний час" onClick={() => {
                focusTime.current = true;
                change({ time: localTime() });
              }}><Icon name="plus" /></button>
            <div id="time-picker-row" className="date-control" hidden={!hasTime}>
              <div className="date-input-wrap">
                <Icon name="clock" />
                <input ref={input} id="task-time" className="form-control" type="time" step={60} aria-label="Час задачі"
                  value={time ?? ''} onChange={event => change({ time: event.currentTarget.value })}
                  onClick={event => showPicker(event.currentTarget)} />
              </div>
              <button id="next-time-button" className="btn day-button" type="button"
                aria-label="Наступна півгодина" title="Додати до :00 або :30" onClick={advanceTime}>+30 <span>хв</span></button>
              <button id="clear-time-btn" className="btn collapse-icon-btn" type="button"
                aria-label="Прибрати час (протягом дня)" title="Прибрати час" onClick={() => change({ time: null })}>
                <Icon name="close" />
              </button>
            </div>
          </section>

          <TaskSteps draft={draft} update={change} report={setError} />

          <section className="param-section" aria-labelledby="param-repeat-label">
            <div className="field-header-row">
              <span id="param-repeat-label" className="form-label">Повторюваність</span>
              <span id="repeat-status"
                className={`field-status-hint ${invalidRepeat ? 'warn-hint' : repeat === 'off' ? '' : 'active-hint'}`}>
                {repeatText}
              </span>
            </div>
            <button id="add-repeat-btn" className="btn expand-plus-btn" type="button" hidden={repeat !== 'off'}
              aria-label="Налаштувати повторюваність"
              onClick={() => change({ repeat: 'weekly', weekdays: [isoWeekday(draft.date || localToday())], weekdaysTouched: false })}>
              <Icon name="plus" />
            </button>
            <div id="repeat-picker-box" className="repeat-picker-box" hidden={repeat === 'off'}>
              <div className="schedule-presets">
                {PRESETS.map(([key, label]) => (
                  <button key={key} type="button" data-preset={key} aria-pressed={key === preset}
                    onClick={() => change({
                      repeat: key === 'monthly' ? 'monthly' : 'weekly',
                      weekdays: key === 'monthly' ? [] : [...key].map(Number),
                      weekdaysTouched: true,
                    })}>{label}</button>
                ))}
                <button id="clear-repeat-btn" className="repeat-close-btn" type="button"
                  aria-label="Вимкнути повторюваність" title="Вимкнути повторюваність"
                  onClick={() => change({ repeat: 'off', weekdays: [], weekdaysTouched: false })}>
                  <Icon name="close" />
                </button>
              </div>
              <div id="task-weekdays" className="weekday-picker" role="group" aria-label="Дні повторення">
                {WEEKDAY_NAMES.map((label, index) => (
                  <button key={label} type="button" data-weekday={index + 1} aria-label={DAYS[index]}
                    aria-pressed={!monthly && weekdays.includes(index + 1)} onClick={() => toggleDay(index + 1)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>
          <p id="task-params-error" className="form-error" role="alert">{error || saveError}</p>
        </div>
        <div className="creator-footer">
          <button id="task-params-done-button" className="btn btn-primary primary-wide creator-done-large"
            type="button" onClick={close}>Готово<Icon name="check" /></button>
        </div>
      </div>
    </Modal>
  );
}
