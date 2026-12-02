import type { Analytics } from '../db/analyticsRepository';
import { localDateKey, localDay } from '../db/rollups';
import { duration } from '../shared/formatters';
import { priorRange, shiftDay, type DateRange } from './dateRanges';

export const reportKinds = ['Daily', 'Weekly', 'Monthly', 'Yearly'] as const;
export type ReportKind = typeof reportKinds[number];
export type ReportMetric = { key: string; label: string; value: string };

export function reportRange(kind: ReportKind, anchor: number): DateRange {
  const day = localDay(anchor);
  const date = new Date(anchor);
  if (kind === 'Daily') return day;
  if (kind === 'Weekly') return { start: shiftDay(day.start, -6), end: day.end };
  if (kind === 'Monthly') return { start: new Date(date.getFullYear(), date.getMonth(), 1).getTime(), end: day.end };
  return { start: new Date(date.getFullYear(), 0, 1).getTime(), end: day.end };
}

export function reportMetrics(data: Analytics, previous: Analytics | null, range: DateRange): ReportMetric[] {
  const strongest = [...data.videoStats.values()].sort((a, b) => b.ms - a.ms)[0];
  const revisited = [...data.videoStats.values()].filter(video => video.visits > 1).sort((a, b) => b.visits - a.visits)[0];
  const peakHour = data.heatmap.flatMap((slots, day) => slots.map((ms, hour) => ({ ms, hour, day }))).sort((a, b) => b.ms - a.ms)[0];
  const previousMs = previous?.totals.watchMs ?? 0;
  const discovered = data.channelStats.filter(channel => channel.first >= range.start && channel.first < range.end).length;
  const peak = [...data.days].sort((a, b) => b.watchMs - a.watchMs)[0];
  const long = [...data.sessionStats].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  return [
    { key: 'watch', label: 'Active watch time', value: duration(data.totals.watchMs) },
    { key: 'browse', label: 'Browse time', value: duration(data.totals.browseMs) },
    { key: 'items', label: 'Items watched', value: String(data.videoStats.size) },
    { key: 'shorts', label: 'Shorts watched', value: String(data.shorts.unique) },
    { key: 'channel', label: 'Top channel', value: data.channelStats[0]?.title ?? '—' },
    { key: 'topic', label: 'Top topic', value: data.topics[0]?.[0] ?? '—' },
    { key: 'new', label: 'Channels discovered', value: String(discovered) },
    { key: 'video', label: 'Most watched', value: strongest ? data.records.get(strongest.id)?.title || strongest.id : '—' },
    { key: 'streak', label: 'Longest viewing session', value: long ? duration(long.end - long.start) : '—' },
    { key: 'day', label: 'Busiest day', value: peak?.watchMs ? peak.date : '—' },
    { key: 'hour', label: 'Busiest hour', value: peakHour?.ms ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][peakHour.day] + ' ' + String(peakHour.hour).padStart(2, '0') + ':00' : '—' },
    { key: 'revisited', label: 'Most revisited video', value: revisited ? data.records.get(revisited.id)?.title || revisited.id : '—' },
    { key: 'change', label: 'Playback vs. previous period', value: previousMs ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 0, signDisplay: 'exceptZero', style: 'percent' })
      .format((data.totals.watchMs - previousMs) / previousMs) : '—' },
    { key: 'completion', label: 'Average completion', value: Math.round(data.averageCompletion) + '%' },
  ];
}

export function reportPrior(range: DateRange, earliest: number): DateRange | null {
  const prior = priorRange(range);
  if (!prior || prior.start < earliest) return null;
  return prior;
}

export function reportLabel(range: DateRange) {
  const start = localDateKey(range.start);
  const end = localDateKey(range.end - 1);
  return start === end ? start : start + ' to ' + end;
}

export function drawReport(canvas: HTMLCanvasElement, title: string, period: string, metrics: ReportMetric[]) {
  const width = 1080;
  const gutter = 66;
  const colWidth = (width - gutter * 2 - 24) / 2;
  canvas.width = width;
  canvas.height = 240 + Math.max(1, Math.ceil(metrics.length / 2)) * 112;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Chrome could not open the image canvas.');
  context.fillStyle = '#17392d';
  context.fillRect(0, 0, width, canvas.height);
  context.fillStyle = '#a6d8b7';
  context.font = 'bold 24px system-ui';
  context.fillText('trackIT', gutter, 65);
  context.fillStyle = '#ffffff';
  context.font = 'bold 66px system-ui';
  context.fillText(title, gutter, 142, width - gutter * 2);
  context.font = '26px system-ui';
  context.fillText(period, gutter, 182);
  for (const [index, metric] of metrics.entries()) {
    const x = gutter + index % 2 * (colWidth + 24);
    const y = 213 + Math.floor(index / 2) * 112;
    context.fillStyle = '#254d3d';
    context.beginPath(); context.roundRect(x, y, colWidth, 96, 14); context.fill();
    context.fillStyle = '#b3ddc2';
    context.font = '23px system-ui';
    context.fillText(metric.label, x + 19, y + 32, colWidth - 38);
    context.fillStyle = '#fff';
    context.font = 'bold 30px system-ui';
    let value = metric.value;
    while (value.length > 1 && context.measureText(value + '…').width > colWidth - 38) value = value.slice(0, -1);
    context.fillText(value === metric.value ? value : value + '…', x + 19, y + 73, colWidth - 38);
  }
}
