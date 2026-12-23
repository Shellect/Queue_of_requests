import { ApiError, NetworkError } from '../api/requests';
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  type RequestFormFieldErrors,
} from './validation';

interface ValidationIssue {
  loc?: unknown;
  msg?: unknown;
  type?: unknown;
}

export interface ParsedValidationErrors {
  fields: RequestFormFieldErrors;
  formError: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getFieldFromLocation(loc: unknown): keyof RequestFormFieldErrors | null {
  if (!Array.isArray(loc)) {
    return null;
  }

  for (let index = loc.length - 1; index >= 0; index -= 1) {
    const part = loc[index];
    if (part === 'title' || part === 'description') {
      return part;
    }
  }

  return null;
}

function getIssueMessage(issue: ValidationIssue, field: keyof RequestFormFieldErrors): string {
  const type = typeof issue.type === 'string' ? issue.type : '';

  if (field === 'title') {
    if (type === 'missing' || type === 'string_too_short') {
      return 'Введите заголовок обращения.';
    }
    if (type === 'string_too_long') {
      return `Заголовок не должен превышать ${TITLE_MAX_LENGTH} символов.`;
    }
    if (type === 'string_type') {
      return 'Заголовок должен быть текстом.';
    }
    return 'Проверьте правильность заполнения заголовка.';
  }

  if (type === 'missing' || type === 'string_too_short') {
    return 'Описание не должно быть пустым.';
  }
  if (type === 'string_too_long') {
    return `Описание не должно превышать ${DESCRIPTION_MAX_LENGTH} символов.`;
  }
  if (type === 'string_type') {
    return 'Описание должно быть текстом.';
  }
  return 'Проверьте правильность заполнения описания.';
}

/**
 * Разбирает ответ FastAPI 422: ошибки полей показываются у полей,
 * остальные — общим сообщением у формы.
 */
export function parseValidationErrors(payload: unknown): ParsedValidationErrors {
  const fields: RequestFormFieldErrors = {};
  const detail = isRecord(payload) ? payload.detail : null;

  if (typeof detail === 'string' && detail.trim()) {
    return { fields, formError: detail.trim() };
  }

  if (Array.isArray(detail)) {
    let hasUnmappedIssue = false;

    for (const rawIssue of detail) {
      if (!isRecord(rawIssue)) {
        hasUnmappedIssue = true;
        continue;
      }

      const issue = rawIssue as ValidationIssue;
      const field = getFieldFromLocation(issue.loc);

      if (field) {
        fields[field] = getIssueMessage(issue, field);
      } else {
        hasUnmappedIssue = true;
      }
    }

    const hasFieldErrors = Boolean(fields.title || fields.description);

    if (hasFieldErrors) {
      return {
        fields,
        formError: hasUnmappedIssue
          ? 'Не удалось отправить обращение. Проверьте выделенные поля и данные формы.'
          : 'Не удалось отправить обращение. Проверьте выделенные поля.',
      };
    }
  }

  return {
    fields,
    formError: 'Не удалось отправить обращение. Проверьте введённые данные.',
  };
}

/**
 * Человекочитаемое описание сетевой/серверной ошибки (без деталей 422).
 */
export function describeRequestError(error: unknown): string {
  if (error instanceof NetworkError) {
    return 'Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.';
  }

  if (error instanceof ApiError) {
    if (error.status === 404) {
      return 'Обращение не найдено. Возможно, оно было удалено.';
    }
    if (error.status === 409) {
      const detail = isRecord(error.payload) ? error.payload.detail : null;
      if (typeof detail === 'string' && detail.trim()) {
        return detail.trim();
      }
      return 'Этот переход статуса сейчас недопустим. Обновите карточку и попробуйте снова.';
    }
    if (error.status === 502 || error.status === 503 || error.status === 504) {
      return 'Сервис временно недоступен. Попробуйте ещё раз через несколько секунд.';
    }
    return `Сервер не смог обработать запрос (код ${error.status}). Попробуйте ещё раз.`;
  }

  return 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}
