import type { Analytics, VideoMetric } from '../db/analyticsRepository';
import { localDateKey, localDay } from '../db/rollups';
import { duration } from '../shared/formatters';
import { priorRange, shiftDay, type DateRange } from './dateRanges';

export const reportKinds = ['Weekly', 'Monthly', 'Yearly'] as const;
export type ReportKind = typeof reportKinds[number];
export type ReportMetric = { key: string; label: string; value: string };

export function reportRange(kind: ReportKind | 'Daily', anchor: number): DateRange {
  const day = localDay(anchor);
  const date = new Date(anchor);
  if (kind === 'Daily') return day;
  if (kind === 'Weekly') return { start: shiftDay(day.start, -6), end: day.end };
  if (kind === 'Monthly') return { start: new Date(date.getFullYear(), date.getMonth(), 1).getTime(), end: day.end };
  return { start: new Date(date.getFullYear(), 0, 1).getTime(), end: day.end };
}

export function wrappedRange(kind: ReportKind, anchor: number, now = Date.now()): DateRange {
  const chosen = Math.min(anchor, now);
  const range = reportRange(kind, chosen);
  const date = new Date(chosen);
  if (kind !== 'Monthly' && kind !== 'Yearly') return range;
  const after = kind === 'Monthly' ? new Date(date.getFullYear(), date.getMonth() + 1, 1) : new Date(date.getFullYear() + 1, 0, 1);
  return { start: range.start, end: Math.min(after.getTime(), localDay(now).end) };
}

export function reportRankings(data: Analytics) {
  const videos = [...data.videoStats.values()].map(video => ({ ...video, title: videoTitle(data, video) }));
  const timeRank = <T extends { ms: number; visits: number }>(a: T, b: T) => b.ms - a.ms || b.visits - a.visits;
  const visitRank = <T extends { ms: number; visits: number }>(a: T, b: T) => b.visits - a.visits || b.ms - a.ms;
  const music = videos.filter(video => data.records.get(video.id)?.category === 'Music');
  return {
    channels: [...data.channelStats].sort(timeRank).slice(0, 10),
    channelsByVisits: [...data.channelStats].sort(visitRank).slice(0, 10),
    videos: videos.sort(timeRank).slice(0, 10),
    videosByVisits: [...videos].sort(visitRank).slice(0, 10),
    music: music.sort(timeRank).slice(0, 10),
    musicByVisits: [...music].sort(visitRank).slice(0, 10),
  };
}

function videoTitle(data: Analytics, video: VideoMetric) {
  return data.records.get(video.id)?.title || video.id;
}

export function reportMetrics(data: Analytics, previous: Analytics | null, range: DateRange, pro = false): ReportMetric[] {
  const strongest = [...data.videoStats.values()].sort((a, b) => b.ms - a.ms)[0];
  const revisited = [...data.videoStats.values()].filter(video => video.visits > 1).sort((a, b) => b.visits - a.visits)[0];
  const peakHour = data.heatmap.flatMap((slots, day) => slots.map((ms, hour) => ({ ms, hour, day }))).sort((a, b) => b.ms - a.ms)[0];
  const previousMs = previous?.totals.watchMs ?? 0;
  const discovered = data.channelStats.filter(channel => channel.first >= range.start && channel.first < range.end).length;
  const peak = [...data.days].sort((a, b) => b.watchMs - a.watchMs)[0];
  const long = [...data.sessionStats].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  const metrics = [
    { key: 'watch', label: 'Active watch time', value: duration(data.totals.watchMs) },
    { key: 'background', label: 'Background playback', value: duration(data.backgroundMs) },
    { key: 'pace', label: 'Average per Short visit', value: data.shorts.views ? duration(data.shorts.averageMs) : '—' },
    { key: 'browse', label: 'Browse time', value: duration(data.totals.browseMs) },
    { key: 'items', label: 'Items watched', value: String(data.videoStats.size) },
    { key: 'shorts', label: 'Shorts watched', value: String(data.shorts.unique) },
    { key: 'channel', label: 'Top channel', value: data.channelStats[0] ? data.channelStats[0].title + ' · ' + duration(data.channelStats[0].ms) : '—' },
    { key: 'topic', label: 'Top topic', value: data.topics[0]?.[0] ?? '—' },
    { key: 'new', label: 'Channels discovered', value: String(discovered) },
    { key: 'video', label: 'Video with most watch time', value: strongest ? videoTitle(data, strongest) + ' · ' + duration(strongest.ms) : '—' },
    { key: 'speed', label: 'Time saved at faster speeds', value: duration(data.totals.speedSavedMs) },
    { key: 'ads', label: 'Measured ad playback', value: data.totals.adMs ? duration(data.totals.adMs) : '—' },
    { key: 'streak', label: 'Longest viewing session', value: long ? duration(long.end - long.start) : '—' },
    { key: 'day', label: 'Busiest day', value: peak?.watchMs ? peak.date : '—' },
    { key: 'hour', label: 'Busiest hour', value: peakHour?.ms ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][peakHour.day] + ' ' + String(peakHour.hour).padStart(2, '0') + ':00' : '—' },
    { key: 'change', label: 'Playback vs. previous period', value: previousMs ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 0, signDisplay: 'exceptZero', style: 'percent' })
      .format((data.totals.watchMs - previousMs) / previousMs) : '—' },
    { key: 'completion', label: 'Average completion', value: Math.round(data.averageCompletion) + '%' },
  ];
  if (!pro) return metrics;
  const ranks = reportRankings(data);
  const visits = [...data.videoStats.values()].reduce((sum, video) => sum + video.visits, 0);
  const revisits = [...data.videoStats.values()].reduce((sum, video) => sum + Math.max(0, video.visits - 1), 0);
  const topShort = [...data.videoStats.values()].filter(video => video.type === 'short').sort((a, b) => b.ms - a.ms)[0];
  const net = data.totals.speedSavedMs - data.totals.adMs;
  const minutes = (item?: { title: string; ms: number }) => item ? item.title + ' · ' + duration(item.ms) : '—';
  const plays = (item?: { title: string; visits: number }) => item?.visits ? item.title + ' · ' + item.visits + ' plays' : '—';
  metrics.push(
    { key: 'revisited', label: 'Most revisited video', value: revisited ? plays({ ...revisited, title: videoTitle(data, revisited) }) : '—' },
    { key: 'channel-plays', label: 'Channel with most plays', value: plays(ranks.channelsByVisits[0]) },
    { key: 'music-plays', label: 'Music video with most plays', value: plays(ranks.musicByVisits[0]) },
    { key: 'music-time', label: 'Music video with most watch time', value: minutes(ranks.music[0]) },
    { key: 'short-time', label: 'Short with most watch time', value: topShort ? minutes({ ...topShort, title: videoTitle(data, topShort) }) : '—' },
    { key: 'revisit-share', label: 'Share of plays that are return visits', value: visits ? Math.round(100 * revisits / visits) + '%' : '—' },
    { key: 'net-savings', label: 'Speed savings after measured ads', value: data.totals.adMs ? (net < 0 ? '−' : '') + duration(Math.abs(net)) : '—' },
  );
  return metrics;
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
  if (!context) throw new Error('Could not open the image canvas.');
  const palette = getComputedStyle(canvas);
  const background = palette.getPropertyValue('--report-background').trim();
  const accent = palette.getPropertyValue('--report-accent').trim();
  const text = palette.getPropertyValue('--report-text').trim();
  const tile = palette.getPropertyValue('--report-tile').trim();
  context.fillStyle = background;
  context.fillRect(0, 0, width, canvas.height);
  context.fillStyle = accent;
  context.font = 'bold 24px system-ui';
  context.fillText('trackIT', gutter, 65);
  context.fillStyle = text;
  context.font = 'bold 66px system-ui';
  context.fillText(title, gutter, 142, width - gutter * 2);
  context.font = '26px system-ui';
  context.fillText(period, gutter, 182);
  for (const [index, metric] of metrics.entries()) {
    const x = gutter + index % 2 * (colWidth + 24);
    const y = 213 + Math.floor(index / 2) * 112;
    context.fillStyle = tile;
    context.beginPath(); context.roundRect(x, y, colWidth, 96, 14); context.fill();
    context.fillStyle = accent;
    context.font = '23px system-ui';
    context.fillText(metric.label, x + 19, y + 32, colWidth - 38);
    context.fillStyle = text;
    context.font = 'bold 30px system-ui';
    let value = metric.value;
    while (value.length > 1 && context.measureText(value + '…').width > colWidth - 38) value = value.slice(0, -1);
    context.fillText(value === metric.value ? value : value + '…', x + 19, y + 73, colWidth - 38);
  }
}
