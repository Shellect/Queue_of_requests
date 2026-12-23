import { PAGE_SIZE } from '../constants';
import type {
  RequestItem,
  StatusFilterValue,
} from '../types/request';
import { formatClock } from '../utils/format';
import {
  AlertTriangleIcon,
  InboxIcon,
  RefreshIcon,
  WifiOffIcon,
} from './Icons';
import { Pagination } from './Pagination';
import { RequestCard } from './RequestCard';

interface RequestListProps {
  filter: StatusFilterValue;
  items: RequestItem[];
  total: number;
  page: number;
  totalPages: number;
  isLoading: boolean;
  loadError: string | null;
  refreshError: string | null;
  lastUpdatedAt: Date | null;
  isPolling: boolean;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
  onOpen: (request: RequestItem) => void;
  onStatusChanged: (request: RequestItem) => void;
  onShowAll: () => void;
  onFocusCreate: () => void;
}

const EMPTY_STATES: Record<StatusFilterValue, { title: string; text: string }> = {
  all: {
    title: 'Обращений пока нет',
    text: 'Создайте первое обращение в форме — оно появится здесь и сразу встанет в очередь.',
  },
  queued: {
    title: 'В очереди пока пусто',
    text: 'Новые обращения появятся здесь сразу после создания.',
  },
  processing: {
    title: 'Сейчас ничего не обрабатывается',
    text: 'Как только задача начнёт выполняться, она появится в этой выборке.',
  },
  done: {
    title: 'Завершённых обращений пока нет',
    text: 'Здесь появятся обращения, которые успешно прошли обработку.',
  },
  failed: {
    title: 'Ошибок нет',
    text: 'В этой выборке нет обращений, завершившихся с ошибкой.',
  },
};

function ListSkeleton() {
  return (
    <>
      <span className="sr-only" role="status">
        Загружаем обращения…
      </span>
      <div className="request-skeleton" aria-hidden="true">
        <div className="request-skeleton__top">
          <span className="skeleton-line skeleton-line--badge" />
          <span className="skeleton-line skeleton-line--date" />
        </div>
        <span className="skeleton-line skeleton-line--title" />
        <span className="skeleton-line skeleton-line--text" />
        <span className="skeleton-line skeleton-line--text-short" />
      </div>
      <div className="request-skeleton" aria-hidden="true">
        <div className="request-skeleton__top">
          <span className="skeleton-line skeleton-line--badge" />
          <span className="skeleton-line skeleton-line--date" />
        </div>
        <span className="skeleton-line skeleton-line--title-short" />
        <span className="skeleton-line skeleton-line--text" />
      </div>
      <div className="request-skeleton" aria-hidden="true">
        <div className="request-skeleton__top">
          <span className="skeleton-line skeleton-line--badge" />
          <span className="skeleton-line skeleton-line--date" />
        </div>
        <span className="skeleton-line skeleton-line--title" />
        <span className="skeleton-line skeleton-line--text-short" />
      </div>
    </>
  );
}

export function RequestList({
  filter,
  items,
  total,
  page,
  totalPages,
  isLoading,
  loadError,
  refreshError,
  lastUpdatedAt,
  isPolling,
  onPageChange,
  onRefresh,
  onOpen,
  onStatusChanged,
  onShowAll,
  onFocusCreate,
}: RequestListProps) {
  const hasItems = !isLoading && !loadError && items.length > 0;
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  const emptyState = EMPTY_STATES[filter];

  let summary = `Показано ${from}–${to} из ${total}`;
  if (isLoading) {
    summary = 'Загружаем обращения…';
  } else if (loadError) {
    summary = 'Список недоступен';
  } else if (total === 0) {
    summary = 'Ничего не найдено';
  }

  return (
    <div className="request-results">
      <div className="results-bar">
        <p className="results-bar__summary" aria-live="polite">
          {summary}
        </p>

        <div className="results-bar__actions">
          {isPolling && !isLoading && !loadError && (
            <span
              className="live-indicator"
              title={`Список обновляется каждые 2 секунды. Последнее обновление: ${formatClock(lastUpdatedAt)}`}
            >
              <span className="live-indicator__dot" aria-hidden="true" />
              Автообновление
            </span>
          )}

          {!isPolling && lastUpdatedAt && !isLoading && !loadError && (
            <span className="updated-at">Обновлено в {formatClock(lastUpdatedAt)}</span>
          )}

          <button
            type="button"
            className="refresh-button"
            onClick={onRefresh}
            disabled={isLoading}
            aria-label="Обновить список"
          >
            <RefreshIcon className={isLoading ? 'spin' : undefined} />
            <span>Обновить</span>
          </button>
        </div>
      </div>

      {refreshError && !isLoading && (
        <div className="inline-alert" role="status">
          <WifiOffIcon />
          <p>
            <strong>Не удалось обновить список.</strong> {refreshError}
          </p>
          <button type="button" className="inline-alert__action" onClick={onRefresh}>
            Повторить
          </button>
        </div>
      )}

      <div aria-busy={isLoading}>
        {isLoading && (
          <div className="request-list request-list--loading">
            <ListSkeleton />
          </div>
        )}

        {!isLoading && loadError && (
          <div className="state-panel state-panel--error" role="alert">
            <div className="state-panel__icon state-panel__icon--error" aria-hidden="true">
              <AlertTriangleIcon />
            </div>
            <h3>Не удалось загрузить обращения</h3>
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={onRefresh}>
              <RefreshIcon />
              Попробовать снова
            </button>
          </div>
        )}

        {!isLoading && !loadError && total === 0 && (
          <div className="state-panel state-panel--empty">
            <div className="state-panel__icon" aria-hidden="true">
              <InboxIcon />
            </div>
            <h3>{emptyState.title}</h3>
            <p>{emptyState.text}</p>
            {filter === 'all' ? (
              <button
                type="button"
                className="secondary-button secondary-button--accent"
                onClick={onFocusCreate}
              >
                Создать обращение
              </button>
            ) : (
              <button type="button" className="secondary-button" onClick={onShowAll}>
                Показать все обращения
              </button>
            )}
          </div>
        )}

        {hasItems && (
          <>
            <ul className="request-list" aria-label="Список обращений">
              {items.map((request) => (
                <li key={request.id}>
                  <RequestCard
                    request={request}
                    onOpen={onOpen}
                    onStatusChanged={onStatusChanged}
                  />
                </li>
              ))}
            </ul>

            <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
          </>
        )}
      </div>
    </div>
  );
}
