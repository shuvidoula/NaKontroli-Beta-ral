import { useLayoutEffect, useRef, useState } from 'react';
import type { Step } from '../../core/model.ts';
import { STEP_LIMIT, stepTitle, type TaskDraft } from '../../core/taskDraft.ts';
import { Icon } from '../../ui/kit.tsx';
import { useReorder } from '../../ui/useReorder.ts';

export const textInputProps = {
  spellCheck: false, autoComplete: 'off', autoCorrect: 'off',
  'data-gramm': 'false', 'data-gramm_editor': 'false', 'data-enable-grammarly': 'false',
};

interface TaskStepsProps {
  draft: TaskDraft;
  update: (changes: Partial<TaskDraft>) => void;
  report: (error: string) => void;
}

export function TaskSteps({ draft, update, report }: TaskStepsProps) {
  const { steps, pending } = draft;
  const total = steps.length + (pending && stepTitle(pending.title) ? 1 : 0);
  const [expanded, setExpanded] = useState(total > 0);
  const input = useRef<HTMLInputElement>(null);
  const focusPending = useRef(false);
  const { dragging, handleProps, status } = useReorder(steps.map(s => s.id), (id, index) => {
    const moved = steps.find(s => s.id === id);
    if (!moved) return;
    const reordered = steps.filter(s => s.id !== id);
    reordered.splice(index, 0, moved);
    update({ steps: reordered });
  });

  // Enter inserts another row before the focused input. Keep it above the keyboard.
  useLayoutEffect(() => {
    if (!expanded || !focusPending.current) return;
    focusPending.current = false;
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded, steps]);

  function changePending(title: string) {
    const next: Step = pending ? { ...pending, title } : {
      id: crypto.randomUUID(), title, done: false, completedAt: null, completionHistory: [],
    };
    update({ pending: title ? next : null });
  }

  function addStep() {
    if (dragging) return;
    if (!pending || !stepTitle(pending.title)) {
      input.current?.focus({ preventScroll: true });
      return;
    }
    if (steps.length >= STEP_LIMIT) {
      report(`У задачі може бути не більше ${STEP_LIMIT} етапів.`);
      return;
    }
    focusPending.current = true;
    update({ steps: [...steps, { ...pending, title: stepTitle(pending.title) }], pending: null });
  }

  return (
    <section className="param-section" aria-labelledby="steps-editor-title">
      <div className="field-header-row">
        <span id="steps-editor-title" className="form-label">Послідовність дій</span>
        <div className="param-head-meta">
          <span id="step-count" className={`field-status-hint${total ? ' active-hint' : ''}`}>
            {total ? `${total} / ${STEP_LIMIT}` : 'Без етапів'}
          </span>
          <button id="collapse-steps-btn" className="param-mini-close" type="button" hidden={!expanded || total > 0}
            aria-label="Згорнути етапи" title="Згорнути" onClick={() => setExpanded(false)}>
            <Icon name="close" />
          </button>
        </div>
      </div>
      <button id="add-steps-btn" className="btn expand-plus-btn" type="button" hidden={expanded}
        aria-label="Додати послідовність дій" onClick={() => {
          report('');
          focusPending.current = true;
          setExpanded(true);
        }}>
        <Icon name="plus" />
      </button>
      <div id="steps-picker-box" className="steps-picker-box" hidden={!expanded}>
        <ol id="steps-edit-list" className="steps-edit-list">
          {steps.map((step, index) => (
            <li key={step.id} data-step-id={step.id} data-sort-id={step.id}
              className={`step-edit-row${dragging === step.id ? ' is-dragging' : ''}`}>
              <button type="button" className="step-drag-handle" aria-describedby="step-drag-help"
                aria-label={`Перемістити етап ${index + 1}`} {...handleProps(step.id)}>
                <Icon name="grip" />
              </button>
              <span className="step-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <input type="text" className="form-control step-title-input" aria-label={`Текст етапу ${index + 1}`}
                value={step.title} maxLength={500} {...textInputProps}
                onChange={e => {
                  const title = e.currentTarget.value;
                  update({ steps: steps.map(s => s.id === step.id ? { ...s, title } : s) });
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    input.current?.focus({ preventScroll: true });
                    input.current?.scrollIntoView({ block: 'nearest' });
                  }
                }}
              />
              <button type="button" className="step-remove-button" data-step-action="delete"
                aria-label={`Видалити етап ${index + 1}`} onClick={() => {
                  if (dragging) return;
                  focusPending.current = true;
                  update({ steps: steps.filter(s => s.id !== step.id) });
                }}>
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ol>
        <label className="visually-hidden" htmlFor="step-title">Новий етап</label>
        <div className="step-add-control">
          <input ref={input} id="step-title" className="form-control" type="text" maxLength={500}
            placeholder="Додати етап (Enter)…" {...textInputProps}
            value={pending?.title ?? ''} onChange={e => changePending(e.currentTarget.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                addStep();
              }
            }}
          />
          <button id="add-step-button" className="btn step-add-button" type="button"
            aria-label="Додати етап" onClick={addStep}><Icon name="plus" /></button>
        </div>
        <span id="step-reorder-status" className="visually-hidden" role="status">{status}</span>
        <span id="step-drag-help" className="visually-hidden">Затисни ручку зліва й перетягни етап.</span>
      </div>
    </section>
  );
}
