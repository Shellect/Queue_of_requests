import { useEffect } from 'react';
import { CheckIcon, CloseIcon } from './Icons';

interface ToastProps {
  title: string;
  detail?: string;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 6000;

export function Toast({ title, detail, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast__icon" aria-hidden="true">
        <CheckIcon />
      </span>
      <div className="toast__content">
        <p className="toast__title">{title}</p>
        {detail && <p className="toast__detail">{detail}</p>}
      </div>
      <button
        type="button"
        className="toast__close"
        onClick={onDismiss}
        aria-label="Скрыть уведомление"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
