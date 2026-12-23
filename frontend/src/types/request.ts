export const REQUEST_STATUSES = ['queued', 'processing', 'done', 'failed'] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type StatusFilterValue = 'all' | RequestStatus;

export interface RequestItem {
  id: string;
  title: string;
  description: string;
  status: RequestStatus;
  error_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestListResponse {
  items: RequestItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateRequestPayload {
  title: string;
  description: string;
}

export interface UpdateRequestStatusPayload {
  status: RequestStatus;
  error_reason?: string;
}

export const STATUS_LABELS: Record<RequestStatus, string> = {
  queued: 'В очереди',
  processing: 'В обработке',
  done: 'Готово',
  failed: 'Ошибка',
};

export function isActiveStatus(status: RequestStatus): boolean {
  return status === 'queued' || status === 'processing';
}
