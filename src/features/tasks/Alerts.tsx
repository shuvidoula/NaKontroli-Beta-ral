import { useEffect, useMemo, useState } from 'react';
import type { Task } from '../../core/model.ts';
import { upcomingAlerts } from '../../core/timeline.ts';
import { Icon, useWorkspace } from '../../ui/kit.tsx';

export function Alerts({ onOpen }: { onOpen: (task: Task) => void }) {
  const { session } = useWorkspace();
  const enabled = session.settings.alertsEnabled;
  const [tick, setTick] = useState(0);
  const [dismissed, setDismissed] = useState(new Map<string, number>());

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (!document.hidden) setTick(n => n + 1); };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);

  // Dismissing a reminder hides it until the next 30 or 10 minute threshold.
  const candidates = useMemo(() => enabled ? upcomingAlerts(session.tasks) : [], [session.tasks, enabled, tick]);
  const visible = candidates.filter(a => a.milestone < (dismissed.get(a.schedule) ?? Infinity));
  return (
    <aside id="advance-alerts" className="advance-alerts" aria-label="Завчасні нагадування" hidden={!visible.length}>
      <div className="advance-alert-heading">
        <strong><Icon name="bell" />Наближається час</strong>
        <button id="dismiss-alerts" type="button"
          onClick={() => setDismissed(new Map(candidates.map(a => [a.schedule, a.milestone])))}>Сховати</button>
      </div>
      <ul id="advance-alert-list" className="advance-alert-list">
        {visible.slice(0, 3).map(({ schedule, task, minutes }) => (
          <li key={schedule}>
            <button type="button" data-alert-task-id={task.id} onClick={() => onOpen(task)}>
              <span>{task.delegated && task.contactLabel ? task.contactLabel + ': ' : ''}{task.title}</span>
              <small>За {minutes} хв · {task.time}</small>
            </button>
          </li>
        ))}
      </ul>
      <span id="advance-alert-announcement" className="visually-hidden" role="status" aria-live="polite">
        {visible.length > 0 && `Наближається час. Нагадувань — ${visible.length}. Найближче через ${visible[0].milestone} хв або менше.`}
      </span>
      <p id="advance-alert-more" hidden={visible.length <= 3}>
        {visible.length > 3 && `Ще ${visible.length - 3} — у списку задач.`}
      </p>
    </aside>
  );
}
