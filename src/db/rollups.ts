import type { DailyRollup } from '../types/analytics';
import type { Coverage, SegmentDraft } from '../types/telemetry';

export function localDateKey(ts: number): string {
  const date = new Date(ts);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function localDay(ts: number): { start: number; end: number; key: string } {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  const start = date.getTime();
  date.setDate(date.getDate() + 1);
  return { start, end: date.getTime(), key: localDateKey(start) };
}

export function activityInRange(segment: SegmentDraft, start: number, end: number): number {
  const span = segment.endTs - segment.startTs;
  if (span <= 0) return 0;
  const overlap = Math.max(0, Math.min(segment.endTs, end) - Math.max(segment.startTs, start));
  return segment.activeWatchMs * overlap / span;
}

export function splitByDay(segment: SegmentDraft): Map<string, number> {
  const amounts = new Map<string, number>();
  for (let cursor = segment.startTs; cursor < segment.endTs;) {
    const day = localDay(cursor);
    amounts.set(day.key, activityInRange(segment, day.start, day.end));
    cursor = day.end;
  }
  return amounts;
}

export function speedSavings(segment: SegmentDraft, measuredMs: number): number {
  return segment.kind === 'playback' && segment.playbackRate > 1 ? measuredMs * (segment.playbackRate - 1) : 0;
}

export function addActivity(totals: Omit<DailyRollup, 'dateKey'>, segment: SegmentDraft, amount: number): void {
  if (segment.kind === 'playback' && segment.videoType) {
    totals.watchMs += amount;
    totals.byVideoType[segment.videoType] += amount;
    totals.speedSavedMs = (totals.speedSavedMs ?? 0) + speedSavings(segment, amount);
  }
  if (segment.kind === 'ad') totals.adMs = (totals.adMs ?? 0) + amount;
  if (segment.kind === 'browse') {
    totals.browseMs += amount;
    totals.byBrowseContext[segment.pageContext] += amount;
  }
}

export function addCoverage(coverage: Coverage, start: number, end: number): Coverage {
  if (end <= start) return coverage;
  const merged: Coverage = [];
  for (const [from, to] of [...coverage, [start, end] as [number, number]].sort(([a], [b]) => a - b)) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 0.05) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

export function completion(coverage: Coverage, duration: number): number {
  if (duration <= 0) return 0;
  return Math.min(100, 100 * coverage.reduce((sum, [from, to]) =>
    sum + Math.max(0, Math.min(duration, to) - from), 0) / duration);
}
