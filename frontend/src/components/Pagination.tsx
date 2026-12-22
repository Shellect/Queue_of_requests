import { ChevronLeftIcon, ChevronRightIcon } from './Icons';

interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ page, totalPages, onPageChange }: PaginationProps) {
  if (totalPages <= 1) {
    return null;
  }

  return (
    <nav className="pagination" aria-label="Постраничная навигация">
      <button
        type="button"
        className="pagination__button"
        onClick={() => onPageChange(page - 1)}
        disabled={page === 0}
      >
        <ChevronLeftIcon />
        Назад
      </button>

      <span className="pagination__status" aria-live="polite">
        Страница {page + 1} из {totalPages}
      </span>

      <button
        type="button"
        className="pagination__button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages - 1}
      >
        Вперёд
        <ChevronRightIcon />
      </button>
    </nav>
  );
}
