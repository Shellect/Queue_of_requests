import { useCallback, useState } from 'react';
import { createRequest } from './api/requests';
import { ArrowRightIcon } from './components/Icons';
import { CreateRequestForm } from './components/CreateRequestForm';
import { RequestDetailDrawer } from './components/RequestDetailDrawer';
import { RequestList } from './components/RequestList';
import { StatusFilter } from './components/StatusFilter';
import { Toast } from './components/Toast';
import { useRequestList } from './hooks/useRequestList';
import { STATUS_LABELS, type CreateRequestPayload, type RequestItem } from './types/request';

interface ToastState {
  id: number;
  title: string;
  detail: string;
}

export default function App() {
  const {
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
    changeFilter,
    changePage,
    refresh,
    showAll,
    reloadAfterCreate,
    applyItemUpdate,
  } = useRequestList();

  const [selectedRequest, setSelectedRequest] = useState<RequestItem | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const handleCreate = useCallback(
    (payload: CreateRequestPayload) => createRequest(payload),
    [],
  );

  const handleCreated = useCallback(
    (created: RequestItem) => {
      // Новое обращение всегда в статусе queued: показываем его в общей ленте
      // на первой странице, чтобы пользователь сразу увидел результат.
      reloadAfterCreate();
      setToast({
        id: Date.now(),
        title: 'Обращение создано',
        detail: `«${created.title}» поставлено в очередь на обработку.`,
      });
    },
    [reloadAfterCreate],
  );

  const handleOpen = useCallback((request: RequestItem) => {
    setSelectedRequest(request);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedRequest(null);
  }, []);

  const handleDismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const handleItemUpdate = useCallback(
    (updated: RequestItem) => {
      applyItemUpdate(updated);
      setSelectedRequest((previous) =>
        previous && previous.id === updated.id ? updated : previous,
      );
    },
    [applyItemUpdate],
  );

  const handleStatusChanged = useCallback(
    (updated: RequestItem) => {
      handleItemUpdate(updated);
      // После смены статуса обращение может уйти из текущей выборки фильтра.
      refresh();
      setToast({
        id: Date.now(),
        title: 'Статус обновлён',
        detail: `«${updated.title}» переведено в статус «${STATUS_LABELS[updated.status]}».`,
      });
    },
    [handleItemUpdate, refresh],
  );

  const handleFocusCreate = useCallback(() => {
    const panel = document.getElementById('create-panel');
    const titleInput = document.getElementById('create-title');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    panel?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    });

    window.setTimeout(
      () => {
        titleInput?.focus({ preventScroll: true });
      },
      reduceMotion ? 0 : 280,
    );
  }, []);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#requests-heading">
        Перейти к обращениям
      </a>

      <header className="topbar">
        <div className="topbar__inner">
          <a className="brand" href="/" aria-label="Очередь обращений — на главную">
            <span className="brand__mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="brand__text">
              <span className="brand__name">Очередь обращений</span>
              <span className="brand__caption">Диспетчерская задач</span>
            </span>
          </a>

          <span className="topbar__tag">Рабочее пространство</span>
        </div>
      </header>

      <main className="page">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero__copy">
            <p className="eyebrow">
              <span className="eyebrow__line" aria-hidden="true" />
              Сервис очередей
            </p>
            <h1 id="page-title">
              Каждое обращение —<br />
              <span className="hero__accent">под контролем</span>
            </h1>
          </div>

          <div className="hero__aside">
            <p>
              Создайте обращение, а мы поставим его в очередь. Статус обновится сам —
              как только задача будет выполнена, вы увидите результат.
            </p>
            <div className="hero__steps" aria-hidden="true">
              <span>Создать</span>
              <ArrowRightIcon />
              <span>В очередь</span>
              <ArrowRightIcon />
              <span>Готово</span>
            </div>
          </div>
        </section>

        <div className="workspace">
          <aside className="workspace__aside" aria-label="Создание обращения">
            <CreateRequestForm onCreate={handleCreate} onCreated={handleCreated} />
          </aside>

          <section className="workspace__main" aria-labelledby="requests-heading">
            <div className="list-head">
              <div>
                <p className="section-kicker">02 / Лента</p>
                <h2 id="requests-heading">
                  Обращения
                  <span
                    className="count-badge"
                    title="Количество обращений по текущему фильтру"
                  >
                    {isLoading || loadError ? '—' : total}
                  </span>
                </h2>
              </div>
            </div>

            <StatusFilter value={filter} onChange={changeFilter} />

            <RequestList
              filter={filter}
              items={items}
              total={total}
              page={page}
              totalPages={totalPages}
              isLoading={isLoading}
              loadError={loadError}
              refreshError={refreshError}
              lastUpdatedAt={lastUpdatedAt}
              isPolling={isPolling}
              onPageChange={changePage}
              onRefresh={refresh}
              onOpen={handleOpen}
              onStatusChanged={handleStatusChanged}
              onShowAll={showAll}
              onFocusCreate={handleFocusCreate}
            />
          </section>
        </div>
      </main>

      <footer className="footer">
        <span className="footer__brand">Очередь обращений</span>
        <span>
          Статусы активных обращений обновляются автоматически каждые 2 секунды.
        </span>
      </footer>

      {selectedRequest && (
        <RequestDetailDrawer
          key={selectedRequest.id}
          requestId={selectedRequest.id}
          initialRequest={selectedRequest}
          onClose={handleCloseDetail}
          onUpdate={handleItemUpdate}
          onStatusChanged={handleStatusChanged}
        />
      )}

      {toast && (
        <Toast
          key={toast.id}
          title={toast.title}
          detail={toast.detail}
          onDismiss={handleDismissToast}
        />
      )}
    </div>
  );
}
