import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRequests } from '../api/requests';
import { PAGE_SIZE, POLL_INTERVAL_MS } from '../constants';
import {
  isActiveStatus,
  type RequestItem,
  type RequestListResponse,
  type StatusFilterValue,
} from '../types/request';
import { isAbortError } from '../api/requests';
import { describeRequestError } from '../utils/apiErrors';

type LoadMode = 'replace' | 'refresh';

interface ListState {
  data: RequestListResponse | null;
  isLoading: boolean;
  loadError: string | null;
  refreshError: string | null;
  lastUpdatedAt: Date | null;
}

const INITIAL_STATE: ListState = {
  data: null,
  isLoading: true,
  loadError: null,
  refreshError: null,
  lastUpdatedAt: null,
};

export interface RequestListController {
  filter: StatusFilterValue;
  page: number;
  totalPages: number;
  items: RequestItem[];
  total: number;
  isLoading: boolean;
  loadError: string | null;
  refreshError: string | null;
  lastUpdatedAt: Date | null;
  isPolling: boolean;
  changeFilter: (status: StatusFilterValue) => void;
  changePage: (page: number) => void;
  refresh: () => void;
  showAll: () => void;
  reloadAfterCreate: () => void;
  applyItemUpdate: (request: RequestItem) => void;
}

export function useRequestList(): RequestListController {
  const [filter, setFilter] = useState<StatusFilterValue>('all');
  const [page, setPage] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<ListState>(INITIAL_STATE);

  const filterRef = useRef<StatusFilterValue>('all');
  const pageRef = useRef(0);
  const dataRef = useRef<RequestListResponse | null>(null);
  const seqRef = useRef(0);
  const softReloadRef = useRef(false);

  const load = useCallback(async (status: StatusFilterValue, pageIndex: number, mode: LoadMode) => {
    const seq = ++seqRef.current;

    if (mode === 'replace') {
      dataRef.current = null;
      setState({ ...INITIAL_STATE, isLoading: true });
    }

    try {
      const response = await fetchRequests({
        status,
        limit: PAGE_SIZE,
        offset: pageIndex * PAGE_SIZE,
      });

      if (seq !== seqRef.current) {
        return;
      }

      const lastPage = Math.max(0, Math.ceil(response.total / PAGE_SIZE) - 1);

      // Пока пользователь смотрел на страницу, обращения могли сменить статус
      // и уйти из выборки. Тогда переходим на последнюю непустую страницу.
      if (response.items.length === 0 && pageIndex > lastPage) {
        softReloadRef.current = false;
        pageRef.current = lastPage;
        setPage(lastPage);
        return;
      }

      dataRef.current = response;
      setState({
        data: response,
        isLoading: false,
        loadError: null,
        refreshError: null,
        lastUpdatedAt: new Date(),
      });
    } catch (error) {
      if (isAbortError(error) || seq !== seqRef.current) {
        return;
      }

      const message = describeRequestError(error);

      if (mode === 'replace') {
        dataRef.current = null;
        setState({
          data: null,
          isLoading: false,
          loadError: message,
          refreshError: null,
          lastUpdatedAt: null,
        });
      } else {
        setState((previous) => ({ ...previous, refreshError: message }));
      }
    }
  }, []);

  useEffect(() => {
    const mode: LoadMode = softReloadRef.current && dataRef.current ? 'refresh' : 'replace';
    softReloadRef.current = false;
    void load(filter, page, mode);
  }, [filter, page, reloadToken, load]);

  const items = state.data?.items ?? [];
  const total = state.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasActiveRequests = items.some((item) => isActiveStatus(item.status));
  const isPolling = hasActiveRequests && !state.isLoading && !state.loadError && state.data !== null;

  // Пока на экране есть queued или processing, раз в 2 секунды обновляем
  // текущую выборку. Таймер планируется после завершения предыдущего запроса,
  // поэтому медленная сеть не создаёт очередь параллельных опросов.
  useEffect(() => {
    if (!isPolling) {
      return undefined;
    }

    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      if (cancelled) {
        return;
      }

      const seq = ++seqRef.current;

      try {
        const response = await fetchRequests({
          status: filter,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        });

        if (cancelled || seq !== seqRef.current) {
          return;
        }

        const lastPage = Math.max(0, Math.ceil(response.total / PAGE_SIZE) - 1);

        if (response.items.length === 0 && page > lastPage) {
          softReloadRef.current = false;
          pageRef.current = lastPage;
          setPage(lastPage);
          return;
        }

        dataRef.current = response;
        setState((previous) => ({
          ...previous,
          data: response,
          isLoading: false,
          loadError: null,
          refreshError: null,
          lastUpdatedAt: new Date(),
        }));
      } catch (error) {
        if (cancelled || isAbortError(error) || seq !== seqRef.current) {
          return;
        }

        setState((previous) => ({
          ...previous,
          refreshError: describeRequestError(error),
        }));
      } finally {
        if (!cancelled) {
          timer = window.setTimeout(() => {
            void poll();
          }, POLL_INTERVAL_MS);
        }
      }
    };

    timer = window.setTimeout(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [filter, isPolling, page]);

  const changeFilter = useCallback((nextFilter: StatusFilterValue) => {
    if (nextFilter === filterRef.current) {
      return;
    }

    softReloadRef.current = false;
    filterRef.current = nextFilter;
    pageRef.current = 0;
    setFilter(nextFilter);
    setPage(0);
    setReloadToken((token) => token + 1);
  }, []);

  const changePage = useCallback((nextPage: number) => {
    if (nextPage === pageRef.current || nextPage < 0) {
      return;
    }

    softReloadRef.current = false;
    pageRef.current = nextPage;
    setPage(nextPage);
    setReloadToken((token) => token + 1);
  }, []);

  const refresh = useCallback(() => {
    softReloadRef.current = dataRef.current !== null;
    setReloadToken((token) => token + 1);
  }, []);

  const showAll = useCallback(() => {
    softReloadRef.current = false;
    filterRef.current = 'all';
    pageRef.current = 0;
    setFilter('all');
    setPage(0);
    setReloadToken((token) => token + 1);
  }, []);

  const applyItemUpdate = useCallback((updated: RequestItem) => {
    setState((previous) => {
      if (!previous.data) {
        return previous;
      }

      let changed = false;
      const items = previous.data.items.map((item) => {
        if (item.id !== updated.id) {
          return item;
        }

        const isSame =
          item.status === updated.status &&
          item.updated_at === updated.updated_at &&
          item.error_reason === updated.error_reason &&
          item.title === updated.title &&
          item.description === updated.description;

        if (isSame) {
          return item;
        }

        changed = true;
        return updated;
      });

      if (!changed) {
        return previous;
      }

      const nextData = { ...previous.data, items };
      dataRef.current = nextData;
      return { ...previous, data: nextData };
    });
  }, []);

  return {
    filter,
    page,
    totalPages,
    items,
    total,
    isLoading: state.isLoading,
    loadError: state.loadError,
    refreshError: state.refreshError,
    lastUpdatedAt: state.lastUpdatedAt,
    isPolling,
    changeFilter,
    changePage,
    refresh,
    showAll,
    reloadAfterCreate: showAll,
    applyItemUpdate,
  };
}
