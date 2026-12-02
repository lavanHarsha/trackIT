import { FREE_HISTORY_DAYS } from '../shared/entitlement';
import { localDateKey, localDay } from '../db/rollups';

export const presets = ['Today', 'Yesterday', '7D', '30D', '90D', 'YTD', 'All', 'Custom'] as const;
export type Preset = typeof presets[number];
export type DateRange = { start: number; end: number };

export function shiftDay(ts: number, days: number): number {
  const date = new Date(ts);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

export function parseDay(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return NaN;
  const date = new Date(0);
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setHours(0, 0, 0, 0);
  return localDateKey(date.getTime()) === value ? date.getTime() : NaN;
}

export function resolveRange(preset: Preset, from: string, to: string, now = Date.now()): DateRange | null {
  const today = localDay(now);
  if (preset === 'Today') return today;
  if (preset === 'Yesterday') return { start: shiftDay(today.start, -1), end: today.start };
  if (preset === 'All') return { start: 0, end: today.end };
  if (preset === 'YTD') return { start: new Date(new Date(now).getFullYear(), 0, 1).getTime(), end: today.end };
  if (preset === 'Custom') {
    const start = parseDay(from);
    const end = shiftDay(parseDay(to), 1);
    return Number.isFinite(start) && Number.isFinite(end) && start < end ? { start, end } : null;
  }
  return { start: shiftDay(today.start, 1 - Number.parseInt(preset)), end: today.end };
}

export function freeHistoryStart(now = Date.now()) {
  return shiftDay(localDay(now).start, 1 - FREE_HISTORY_DAYS);
}

export function calendarDays(range: DateRange): number {
  const utc = (time: number) => {
    const date = new Date(time);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.max(1, Math.round((utc(range.end) - utc(range.start)) / 86_400_000));
}

export function priorRange(range: DateRange): DateRange | null {
  return range.start > 0 ? { start: shiftDay(range.start, -calendarDays(range)), end: range.start } : null;
}
