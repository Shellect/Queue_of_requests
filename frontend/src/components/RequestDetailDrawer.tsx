import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRequestDetail } from '../hooks/useRequestDetail';
import { isActiveStatus, type RequestItem, type RequestStatus } from '../types/request';
import { formatFullDate } from '../utils/format';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  CloseIcon,
  LoaderIcon,
  RefreshIcon,
} from './Icons';
import { StatusActions } from './StatusActions';
import { StatusBadge } from './StatusBadge';

interface RequestDetailDrawerProps {
  requestId: string;
  initialRequest: RequestItem | null;
  onClose: () => void;
  onUpdate: (request: RequestItem) => void;
  onStatusChanged: (request: RequestItem) => void;
}

type FlowState = 'done' | 'current' | 'pending' | 'error';

interface FlowStep {
  label: string;
  state: FlowState;
}

function buildFlow(status: RequestStatus): FlowStep[] {
  let processingState: FlowState = 'pending';
  if (status === 'processing') {
    processingState = 'current';
  } else if (status === 'done' || status === 'failed') {
    processingState = 'done';
  }

  let finalStep: FlowStep = { label: 'Готово', state: 'pending' };
  if (status === 'done') {
    finalStep = { label: 'Готово', state: 'done' };
  } else if (status === 'failed') {
    finalStep = { label: 'Ошибка', state: 'error' };
  }

  return [
    { label: 'Создано', state: 'done' },
    { label: 'В обработке', state: processingState },
    finalStep,
  ];
}

function FlowMarker({ state, index }: { state: FlowState; index: number }) {
  if (state === 'done') {
    return <CheckIcon />;
  }
  if (state === 'current') {
    return <LoaderIcon className="spin" />;
  }
  if (state === 'error') {
    return <AlertTriangleIcon />;
  }
  return <>{index + 1}</>;
}

function ProgressFlow({ status }: { status: RequestStatus }) {
  const steps = buildFlow(status);

  return (
    <ol className="flow">
      {steps.map((step, index) => (
        <li
          key={step.label}
          className={`flow__step flow__step--${step.state}`}
          aria-current={step.state === 'current' ? 'step' : undefined}
        >
          <span className="flow__marker" aria-hidden="true">
            <FlowMarker state={step.state} index={index} />
          </span>
          <span className="flow__label">{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

function DetailSkeleton() {
  return (
    <>
      <span className="sr-only" role="status">
        Загружаем карточку обращения…
      </span>
      <div className="drawer-skeleton" aria-hidden="true">
        <span className="skeleton-line skeleton-line--drawer-title" />
        <span className="skeleton-line skeleton-line--drawer-title-short" />
        <span className="skeleton-line skeleton-line--id" />
        <div className="drawer-skeleton__box" />
        <span className="skeleton-line skeleton-line--text" />
        <span className="skeleton-line skeleton-line--text-short" />
      </div>
    </>
  );
}

export function RequestDetailDrawer({
  requestId,
  initialRequest,
  onClose,
  onUpdate,
  onStatusChanged,
}: RequestDetailDrawerProps) {
  const { detail, isLoading, loadError, refreshError, retry, replaceDetail } = useRequestDetail(
    requestId,
    initialRequest,
    onUpdate,
  );

  const panelRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = 'request-detail-title';

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const panel = panelRef.current;
      if (!panel) {
        return;
      }

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );

      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;

      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  const displayedStatus = detail?.status ?? initialRequest?.status ?? null;
  const failureReason = detail?.error_reason?.trim();
  const hasDescription = Boolean(detail?.description.trim());

  return createPortal(
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        ref={panelRef}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={detail ? titleId : undefined}
        aria-label={detail ? undefined : 'Карточка обращения'}
        tabIndex={-1}
      >
        <header className="drawer__header">
          <div className="drawer__heading">
            <span className="drawer__eyebrow">Карточка обращения</span>
            {displayedStatus && <StatusBadge status={displayedStatus} />}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Закрыть карточку"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="drawer__progress" aria-hidden="true">
          {isLoading && <span className="drawer__progress-bar" />}
        </div>

        <div className="drawer__body">
          {refreshError && detail && (
            <div className="inline-alert inline-alert--compact" role="status">
              <AlertTriangleIcon />
              <p>
                <strong>Не удалось обновить карточку.</strong> {refreshError}
              </p>
              <button type="button" className="inline-alert__action" onClick={retry}>
                Повторить
              </button>
            </div>
          )}

          {!detail && isLoading && <DetailSkeleton />}

          {!detail && !isLoading && (
            <div className="drawer-state" role="alert">
              <div className="state-panel__icon state-panel__icon--error" aria-hidden="true">
                <AlertTriangleIcon />
              </div>
              <h2>Не удалось открыть обращение</h2>
              <p>{loadError ?? 'Попробуйте запросить карточку ещё раз.'}</p>
              <button type="button" className="secondary-button" onClick={retry}>
                <RefreshIcon />
                Попробовать снова
              </button>
            </div>
          )}

          {detail && (
            <>
              <h2 id={titleId} className="drawer__title">
                {detail.title}
              </h2>
              <p className="drawer__id">
                <span>ID</span> {detail.id}
              </p>

              {detail.status === 'failed' && (
                <div className="failure-box" role="note" aria-label="Причина ошибки">
                  <div className="failure-box__icon" aria-hidden="true">
                    <AlertTriangleIcon />
                  </div>
                  <div className="failure-box__content">
                    <p className="failure-box__label">Причина ошибки</p>
                    <p className="failure-box__text">
                      {failureReason || 'Причина не указана сервером.'}
                    </p>
                  </div>
                </div>
              )}

              {detail.status === 'done' && (
                <div className="success-box" role="note">
                  <div className="success-box__icon" aria-hidden="true">
                    <CheckCircleIcon />
                  </div>
                  <div>
                    <p className="success-box__label">Обращение обработано</p>
                    <p className="success-box__text">
                      Задача успешно завершена и больше не требует внимания.
                    </p>
                  </div>
                </div>
              )}

              <section className="drawer__section" aria-labelledby="detail-description-label">
                <h3 id="detail-description-label" className="drawer__section-label">
                  Описание
                </h3>
                {hasDescription ? (
                  <p className="drawer__description">{detail.description}</p>
                ) : (
                  <p className="drawer__description drawer__description--empty">
                    Описание не заполнено.
                  </p>
                )}
              </section>

              <section className="drawer__section" aria-labelledby="detail-flow-label">
                <h3 id="detail-flow-label" className="drawer__section-label">
                  Ход обработки
                </h3>
                <ProgressFlow status={detail.status} />
              </section>

              <StatusActions
                request={detail}
                onChanged={(updated) => {
                  replaceDetail(updated);
                  onStatusChanged(updated);
                }}
              />

              <dl className="meta-grid">
                <div className="meta-grid__item">
                  <dt>Создано</dt>
                  <dd>
                    <time dateTime={detail.created_at}>{formatFullDate(detail.created_at)}</time>
                  </dd>
                </div>
                <div className="meta-grid__item">
                  <dt>Обновлено</dt>
                  <dd>
                    <time dateTime={detail.updated_at}>{formatFullDate(detail.updated_at)}</time>
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>

        <footer className="drawer__footer">
          {detail && isActiveStatus(detail.status) ? (
            <p className="drawer__footer-note">
              <span className="live-indicator__dot" aria-hidden="true" />
              Статус обновляется автоматически
            </p>
          ) : (
            <p className="drawer__footer-note">Карточка обращения</p>
          )}

          <button type="button" className="secondary-button" onClick={onClose}>
            Закрыть
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
