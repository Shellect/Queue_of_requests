const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
});

const secondsTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const dayMonthFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
});

const fullDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function parseDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatCardDate(value: string, now: Date = new Date()): string {
  const date = parseDate(value);
  if (!date) {
    return '—';
  }

  const time = timeFormatter.format(date);
  const dayDiff = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);

  if (dayDiff === 0) {
    return `сегодня, ${time}`;
  }
  if (dayDiff === 1) {
    return `вчера, ${time}`;
  }

  const dayMonth = dayMonthFormatter.format(date);
  if (date.getFullYear() === now.getFullYear()) {
    return `${dayMonth}, ${time}`;
  }
  return `${dayMonth} ${date.getFullYear()}, ${time}`;
}

export function formatFullDate(value: string): string {
  const date = parseDate(value);
  if (!date) {
    return '—';
  }

  return `${fullDateFormatter.format(date)}, ${secondsTimeFormatter.format(date)}`;
}

export function formatClock(date: Date | null): string {
  return date ? secondsTimeFormatter.format(date) : '—';
}

export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}
