import { STATUS_LABELS, type RequestStatus } from '../types/request';
import { AlertTriangleIcon, CheckIcon, ClockIcon, LoaderIcon } from './Icons';

interface StatusBadgeProps {
  status: RequestStatus;
}

export function StatusIcon({ status }: { status: RequestStatus }) {
  if (status === 'queued') {
    return <ClockIcon />;
  }
  if (status === 'processing') {
    return <LoaderIcon className="spin" />;
  }
  if (status === 'done') {
    return <CheckIcon />;
  }
  return <AlertTriangleIcon />;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  return (
    <span className={`status-badge status-badge--${status}`}>
      <span className="status-badge__icon">
        <StatusIcon status={status} />
      </span>
      {STATUS_LABELS[status]}
    </span>
  );
}
