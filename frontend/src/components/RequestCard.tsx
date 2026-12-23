import type { RequestItem } from '../types/request';
import { STATUS_LABELS } from '../types/request';
import { formatCardDate, shortId } from '../utils/format';
import { AlertTriangleIcon, ArrowUpRightIcon } from './Icons';
import { StatusActions } from './StatusActions';
import { StatusBadge } from './StatusBadge';

interface RequestCardProps {
  request: RequestItem;
  onOpen: (request: RequestItem) => void;
  onStatusChanged: (request: RequestItem) => void;
}

export function RequestCard({ request, onOpen, onStatusChanged }: RequestCardProps) {
  const description = request.description.trim();
  const errorPreview = request.error_reason?.trim();

  return (
    <article className={`request-card request-card--${request.status}`}>
      <button
        type="button"
        className="request-card__hit"
        onClick={() => onOpen(request)}
        aria-label={`Открыть обращение «${request.title}». Статус: ${STATUS_LABELS[request.status]}`}
      >
        <span className="request-card__top">
          <StatusBadge status={request.status} />
          <time className="request-card__date" dateTime={request.created_at}>
            {formatCardDate(request.created_at)}
          </time>
        </span>

        <span className="request-card__title">{request.title}</span>

        {description ? (
          <span className="request-card__description">{description}</span>
        ) : (
          <span className="request-card__description request-card__description--empty">
            Без описания
          </span>
        )}

        {request.status === 'failed' && errorPreview && (
          <span className="request-card__failure">
            <AlertTriangleIcon />
            <span className="request-card__failure-text">
              <strong>Причина: </strong>
              {errorPreview}
            </span>
          </span>
        )}

        <span className="request-card__footer">
          <span className="request-card__id">ID {shortId(request.id)}</span>
          <span className="request-card__open">
            Открыть карточку
            <ArrowUpRightIcon />
          </span>
        </span>
      </button>
      <StatusActions request={request} onChanged={onStatusChanged} compact />
    </article>
  );
}
