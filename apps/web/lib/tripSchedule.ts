import type {Pin} from '@pin-to-gather/protocol';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParts(value: string): {year: number; month: number; day: number} | null {
  if (!ISO_DATE.test(value)) return null;
  const parts = value.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (![year, month, day].every(Number.isInteger)) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return {year, month, day};
}

function toLocalDate(value: string): Date | null {
  const parts = parseDateParts(value);
  return parts ? new Date(parts.year, parts.month - 1, parts.day) : null;
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function enumerateTripDates(startDate?: string, endDate?: string): string[] {
  if (!startDate || !endDate || startDate > endDate) return [];
  const start = toLocalDate(startDate);
  const end = toLocalDate(endDate);
  if (!start || !end) return [];
  const dates: string[] = [];
  for (const cursor = new Date(start); cursor <= end && dates.length <= 31; cursor.setDate(cursor.getDate() + 1)) {
    dates.push(toISODate(cursor));
  }
  return dates;
}

export function formatTripDate(date: string, index?: number): string {
  const parsed = toLocalDate(date);
  if (!parsed) return date;
  const weekday = ['일', '월', '화', '수', '목', '금', '토'][parsed.getDay()] ?? '';
  const formatted = `${parsed.getMonth() + 1}월 ${parsed.getDate()}일 (${weekday})`;
  return index == null ? formatted : `${index + 1}일차 · ${formatted}`;
}

export function currentTripDate(startDate?: string, endDate?: string, now = new Date()): string | null {
  const today = toISODate(now);
  return startDate && endDate && startDate <= today && today <= endDate ? today : null;
}

export function scheduledPinsForDate(pins: Pin[], date: string | null): Pin[] {
  return pins
    .filter(
      pin =>
        pin.state === 'pinned' &&
        pin.bucket === 'selected' &&
        (date === null ? !pin.scheduledDate : pin.scheduledDate === date),
    )
    .sort((a, b) => {
      const orderA = a.visitOrder > 0 ? a.visitOrder : Number.MAX_SAFE_INTEGER;
      const orderB = b.visitOrder > 0 ? b.visitOrder : Number.MAX_SAFE_INTEGER;
      return orderA - orderB || a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
    });
}

export function nextIncompletePin(pins: Pin[]): Pin | null {
  return pins.find(pin => !pin.completedAt) ?? null;
}
