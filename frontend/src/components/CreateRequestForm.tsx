import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/requests';
import type { CreateRequestPayload, RequestItem } from '../types/request';
import {
  describeRequestError,
  parseValidationErrors,
} from '../utils/apiErrors';
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  type RequestFormFieldErrors,
  type RequestFormValues,
  getTextLength,
  hasFieldErrors,
  validateRequestForm,
} from '../utils/validation';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  ClockIcon,
  LoaderIcon,
} from './Icons';

interface CreateRequestFormProps {
  onCreate: (payload: CreateRequestPayload) => Promise<RequestItem>;
  onCreated: (request: RequestItem) => void;
}

const EMPTY_VALUES: RequestFormValues = { title: '', description: '' };

type FocusTarget = 'title' | 'description' | 'alert';

function getFocusTarget(fieldErrors: RequestFormFieldErrors): FocusTarget {
  if (fieldErrors.title) {
    return 'title';
  }
  if (fieldErrors.description) {
    return 'description';
  }
  return 'alert';
}

function counterClass(length: number, maxLength: number): string {
  if (length > maxLength) {
    return 'field__counter field__counter--over';
  }
  if (length > maxLength * 0.9) {
    return 'field__counter field__counter--near';
  }
  return 'field__counter';
}

export function CreateRequestForm({ onCreate, onCreated }: CreateRequestFormProps) {
  const [values, setValues] = useState<RequestFormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<RequestFormFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<FocusTarget | null>(null);

  const titleLength = getTextLength(values.title);
  const descriptionLength = getTextLength(values.description);

  // Фокус возвращается только после того, как поля снова станут доступны:
  // во время запроса они disabled и не принимают фокус.
  useEffect(() => {
    if (isSubmitting) {
      return;
    }

    const target = pendingFocusRef.current;
    if (!target) {
      return;
    }

    pendingFocusRef.current = null;

    if (target === 'title') {
      titleRef.current?.focus();
    } else if (target === 'description') {
      descriptionRef.current?.focus();
    } else {
      alertRef.current?.focus();
    }
  }, [isSubmitting]);

  const clearFieldError = (field: keyof RequestFormFieldErrors) => {
    setErrors((previous) => {
      if (!previous[field]) {
        return previous;
      }
      const next = { ...previous };
      delete next[field];
      return next;
    });
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const clientErrors = validateRequestForm(values);

    if (hasFieldErrors(clientErrors)) {
      const target = getFocusTarget(clientErrors);
      setErrors(clientErrors);
      setFormError('Не удалось отправить обращение. Проверьте выделенные поля.');

      if (target === 'title') {
        titleRef.current?.focus();
      } else if (target === 'description') {
        descriptionRef.current?.focus();
      } else {
        window.setTimeout(() => alertRef.current?.focus(), 0);
      }
      return;
    }

    setIsSubmitting(true);
    setErrors({});
    setFormError(null);

    try {
      const created = await onCreate({
        title: values.title.trim(),
        description: values.description.trim(),
      });

      setValues(EMPTY_VALUES);
      setErrors({});
      setFormError(null);
      onCreated(created);
      pendingFocusRef.current = 'title';
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        const parsed = parseValidationErrors(error.payload);
        setErrors(parsed.fields);
        setFormError(parsed.formError);
        pendingFocusRef.current = getFocusTarget(parsed.fields);
      } else {
        setFormError(describeRequestError(error));
        pendingFocusRef.current = 'alert';
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="panel create-panel" id="create-panel" aria-labelledby="create-heading">
      <p className="panel-kicker">01 / Создание</p>
      <h2 id="create-heading">Новое обращение</h2>
      <p className="create-panel__lead">
        Опишите задачу — мы поставим её в очередь и сообщим, когда она будет выполнена.
      </p>

      <form className="create-form" onSubmit={handleSubmit} noValidate>
        {formError && (
          <div
            className="form-alert"
            role="alert"
            tabIndex={-1}
            ref={alertRef}
          >
            <AlertCircleIcon />
            <span>{formError}</span>
          </div>
        )}

        <div className={`field${errors.title ? ' field--invalid' : ''}`}>
          <div className="field__label-row">
            <label className="field__label" htmlFor="create-title">
              Заголовок
              <span className="field__required" aria-hidden="true">
                *
              </span>
            </label>
            <span
              className={counterClass(titleLength, TITLE_MAX_LENGTH)}
              aria-hidden="true"
            >
              {titleLength} / {TITLE_MAX_LENGTH}
            </span>
          </div>

          <input
            ref={titleRef}
            id="create-title"
            name="title"
            type="text"
            className="field__control"
            placeholder="Например: не приходит письмо"
            value={values.title}
            onChange={(event) => {
              setValues((previous) => ({ ...previous, title: event.target.value }));
              clearFieldError('title');
            }}
            maxLength={TITLE_MAX_LENGTH}
            autoComplete="off"
            required
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? 'create-title-error' : undefined}
          />

          {errors.title && (
            <p className="field__error" id="create-title-error">
              <AlertCircleIcon />
              {errors.title}
            </p>
          )}
        </div>

        <div className={`field${errors.description ? ' field--invalid' : ''}`}>
          <div className="field__label-row">
            <label className="field__label" htmlFor="create-description">
              Описание
              <span className="field__optional">необязательно</span>
            </label>
            <span
              className={counterClass(descriptionLength, DESCRIPTION_MAX_LENGTH)}
              aria-hidden="true"
            >
              {descriptionLength} / {DESCRIPTION_MAX_LENGTH}
            </span>
          </div>

          <textarea
            ref={descriptionRef}
            id="create-description"
            name="description"
            className="field__control"
            placeholder="Контекст, детали и ожидаемый результат"
            value={values.description}
            onChange={(event) => {
              setValues((previous) => ({ ...previous, description: event.target.value }));
              clearFieldError('description');
            }}
            rows={5}
            maxLength={DESCRIPTION_MAX_LENGTH}
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={
              errors.description ? 'create-description-error' : 'create-description-hint'
            }
          />

          {errors.description ? (
            <p className="field__error" id="create-description-error">
              <AlertCircleIcon />
              {errors.description}
            </p>
          ) : (
            <p className="field__hint" id="create-description-hint">
              Чем подробнее описание, тем понятнее задача.
            </p>
          )}
        </div>

        <button type="submit" className="submit-button" disabled={isSubmitting}>
          <span className="submit-button__label">
            {isSubmitting ? (
              <>
                <LoaderIcon className="spin" />
                Создаём обращение…
              </>
            ) : (
              'Создать обращение'
            )}
          </span>
          {!isSubmitting && (
            <span className="submit-button__icon" aria-hidden="true">
              <ArrowRightIcon />
            </span>
          )}
        </button>

        <p className="form-note">
          <ClockIcon />
          Обработка начнётся автоматически, как только обращение попадёт в очередь.
        </p>
      </form>
    </section>
  );
}
