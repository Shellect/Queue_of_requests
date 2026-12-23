import { useState, type MouseEvent } from 'react';
import { updateRequestStatus } from '../api/requests';
import type { RequestItem, RequestStatus } from '../types/request';
import { describeRequestError } from '../utils/apiErrors';
import { AlertTriangleIcon, CheckIcon, LoaderIcon } from './Icons';

interface StatusAction {
  target: RequestStatus;
  label: string;
  tone: 'neutral' | 'success' | 'danger';
}

const NEXT_ACTIONS: Record<RequestStatus, StatusAction[]> = {
  queued: [{ target: 'processing', label: 'В обработку', tone: 'neutral' }],
  processing: [
    { target: 'done', label: 'Готово', tone: 'success' },
    { target: 'failed', label: 'Ошибка', tone: 'danger' },
  ],
  done: [],
  failed: [],
};

interface StatusActionsProps {
  request: RequestItem;
  onChanged: (request: RequestItem) => void;
  compact?: boolean;
}

export function StatusActions({ request, onChanged, compact = false }: StatusActionsProps) {
  const actions = NEXT_ACTIONS[request.status];
  const [pendingTarget, setPendingTarget] = useState<RequestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (actions.length === 0) {
    return null;
  }

  const handleClick = async (event: MouseEvent<HTMLButtonElement>, target: RequestStatus) => {
    event.preventDefault();
    event.stopPropagation();

    if (pendingTarget) {
      return;
    }

    setPendingTarget(target);
    setError(null);

    try {
      const updated = await updateRequestStatus(request.id, {
        status: target,
        error_reason: target === 'failed' ? 'Отмечено вручную' : undefined,
      });
      onChanged(updated);
    } catch (caught) {
      setError(describeRequestError(caught));
    } finally {
      setPendingTarget(null);
    }
  };

  return (
    <div
      className={`status-actions${compact ? ' status-actions--compact' : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="status-actions__buttons" role="group" aria-label="Сменить статус обращения">
        {actions.map((action) => {
          const isPending = pendingTarget === action.target;
          return (
            <button
              key={action.target}
              type="button"
              className={`status-actions__button status-actions__button--${action.tone}`}
              disabled={pendingTarget !== null}
              onClick={(event) => {
                void handleClick(event, action.target);
              }}
            >
              {isPending ? (
                <LoaderIcon className="spin" />
              ) : action.target === 'done' ? (
                <CheckIcon />
              ) : action.target === 'failed' ? (
                <AlertTriangleIcon />
              ) : null}
              {action.label}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="status-actions__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
