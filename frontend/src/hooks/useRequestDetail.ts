import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchRequest, isAbortError } from '../api/requests';
import { POLL_INTERVAL_MS } from '../constants';
import { isActiveStatus, type RequestItem } from '../types/request';
import { describeRequestError } from '../utils/apiErrors';

export interface RequestDetailController {
  detail: RequestItem | null;
  isLoading: boolean;
  loadError: string | null;
  refreshError: string | null;
  retry: () => void;
  replaceDetail: (request: RequestItem) => void;
}

/**
 * Загружает карточку по GET /api/requests/{id} и обновляет её раз в 2 секунды,
 * пока статус остаётся queued или processing.
 */
export function useRequestDetail(
  requestId: string,
  initialRequest: RequestItem | null,
  onUpdate: (request: RequestItem) => void,
): RequestDetailController {
  const [detail, setDetail] = useState<RequestItem | null>(initialRequest);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const detailRef = useRef<RequestItem | null>(initialRequest);
  const onUpdateRef = useRef(onUpdate);
  const seqRef = useRef(0);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const scheduleNext = () => {
      if (cancelled) {
        return;
      }
      timer = window.setTimeout(() => {
        void run();
      }, POLL_INTERVAL_MS);
    };

    const run = async () => {
      if (cancelled) {
        return;
      }

      const seq = ++seqRef.current;

      try {
        const fresh = await fetchRequest(requestId);

        if (cancelled || seq !== seqRef.current) {
          return;
        }

        detailRef.current = fresh;
        setDetail(fresh);
        setIsLoading(false);
        setLoadError(null);
        setRefreshError(null);
        onUpdateRef.current(fresh);

        if (isActiveStatus(fresh.status)) {
          scheduleNext();
        }
      } catch (error) {
        if (cancelled || isAbortError(error) || seq !== seqRef.current) {
          return;
        }

        setIsLoading(false);

        if (error instanceof ApiError && error.status === 404) {
          detailRef.current = null;
          setDetail(null);
          setLoadError('Обращение не найдено. Возможно, оно было удалено.');
          setRefreshError(null);
          return;
        }

        const message = describeRequestError(error);

        if (detailRef.current) {
          setRefreshError(message);
          // Если карточка уже в терминальном статусе, автоматически повторять
          // запрос не нужно — пользователь может обновить её вручную.
          if (isActiveStatus(detailRef.current.status)) {
            scheduleNext();
          }
        } else {
          setLoadError(message);
          scheduleNext();
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [requestId, retryToken]);

  const retry = useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    setRefreshError(null);
    setRetryToken((token) => token + 1);
  }, []);

  const replaceDetail = useCallback((request: RequestItem) => {
    detailRef.current = request;
    setDetail(request);
    setRefreshError(null);
    onUpdateRef.current(request);
  }, []);

  return { detail, isLoading, loadError, refreshError, retry, replaceDetail };
}
