import type {
  CreateRequestPayload,
  RequestItem,
  RequestListResponse,
  StatusFilterValue,
  UpdateRequestStatusPayload,
} from '../types/request';

/**
 * В production интерфейс и API живут на одном origin: nginx из сервиса `web`
 * проксирует /api на backend. Переменная нужна только для нестандартных стендов.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(status: number, payload: unknown) {
    super(`API request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export class NetworkError extends Error {
  constructor(message = 'Не удалось связаться с сервером') {
    super(message);
    this.name = 'NetworkError';
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new NetworkError();
  }

  let rawBody: string;
  try {
    rawBody = await response.text();
  } catch {
    throw new NetworkError('Соединение прервалось при получении ответа');
  }

  let payload: unknown = null;
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, payload);
  }

  if (payload === null) {
    throw new ApiError(response.status, null);
  }

  return payload as T;
}

export interface FetchRequestsParams {
  status: StatusFilterValue;
  limit: number;
  offset: number;
  signal?: AbortSignal;
}

export function fetchRequests({
  status,
  limit,
  offset,
  signal,
}: FetchRequestsParams): Promise<RequestListResponse> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });

  if (status !== 'all') {
    query.set('status', status);
  }

  return request<RequestListResponse>(`/requests?${query.toString()}`, { signal });
}

export function createRequest(
  payload: CreateRequestPayload,
  signal?: AbortSignal,
): Promise<RequestItem> {
  return request<RequestItem>('/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
}

export function fetchRequest(id: string, signal?: AbortSignal): Promise<RequestItem> {
  return request<RequestItem>(`/requests/${encodeURIComponent(id)}`, { signal });
}

export function updateRequestStatus(
  id: string,
  payload: UpdateRequestStatusPayload,
  signal?: AbortSignal,
): Promise<RequestItem> {
  return request<RequestItem>(`/requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
    signal,
  });
}
