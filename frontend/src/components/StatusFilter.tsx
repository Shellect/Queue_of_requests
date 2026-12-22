import {
  REQUEST_STATUSES,
  STATUS_LABELS,
  type StatusFilterValue,
} from '../types/request';

interface StatusFilterProps {
  value: StatusFilterValue;
  onChange: (value: StatusFilterValue) => void;
}

const OPTIONS: Array<{ value: StatusFilterValue; label: string }> = [
  { value: 'all', label: 'Все' },
  ...REQUEST_STATUSES.map((status) => ({
    value: status,
    label: STATUS_LABELS[status],
  })),
];

export function StatusFilter({ value, onChange }: StatusFilterProps) {
  return (
    <div className="status-filter" role="group" aria-label="Фильтр обращений по статусу">
      {OPTIONS.map((option) => {
        const isActive = option.value === value;

        return (
          <button
            key={option.value}
            type="button"
            className={`status-filter__option${isActive ? ' is-active' : ''}`}
            aria-pressed={isActive}
            onClick={() => onChange(option.value)}
          >
            {option.value !== 'all' && (
              <span
                className={`status-filter__dot status-filter__dot--${option.value}`}
                aria-hidden="true"
              />
            )}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
