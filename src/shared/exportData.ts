import { speedSavings } from '../db/rollups';
import { db } from '../db/schema';
import { backupTables } from '../db/backup';
import { defaultSettings, SETTINGS_KEY, type Settings } from '../types/analytics';

export function download(contents: string, type: string, extension: string): void {
  downloadBlob(new Blob([contents], { type }), extension);
}

export function downloadBlob(blob: Blob, extension: string, basename = 'trackit'): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${basename}-${new Date().toISOString().slice(0, 10)}.${extension}`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function exportJson(): Promise<void> {
  const [snapshot, stored] = await Promise.all([
    db.transaction('r', backupTables.map(name => db[name]), async () => Object.fromEntries(
      await Promise.all(backupTables.map(async name => [name, await db[name].toArray()])),
    )),
    chrome.storage.local.get(SETTINGS_KEY),
  ]);
  const { trackingMode, countBackground, countPip, idleGapMin, budgets, learningMode, appearance }: Settings = {
    ...defaultSettings, ...stored[SETTINGS_KEY],
  };
  const settings = { trackingMode, countBackground, countPip, idleGapMin, budgets, learningMode, appearance };
  download(JSON.stringify({ schemaVersion: 2, exportedAt: new Date().toISOString(), settings, ...snapshot }, null, 2),
    'application/json', 'json');
}

function csvCell(value: string | number | boolean | null): string {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportCsv(): Promise<void> {
  const { rows, videos } = await db.transaction('r', db.viewingSegments, db.videos, async () => ({
    rows: await db.viewingSegments.orderBy('startTs').toArray(),
    videos: new Map((await db.videos.toArray()).map(video => [video.videoId, video])),
  }));
  const columns = [
    'segment_id', 'session_id', 'visit_id', 'kind', 'video_id', 'title', 'channel', 'category', 'video_type',
    'page_context', 'playback_context', 'start_iso', 'end_iso', 'active_ms', 'start_position_sec', 'end_position_sec',
    'video_duration_sec', 'playback_rate', 'speed_saved_ms', 'fullscreen', 'picture_in_picture', 'loops', 'finalized',
  ];
  const formatted = rows.map(row => {
    const video = row.videoId ? videos.get(row.videoId) : null;
    return [
      row.segmentId, row.sessionId, row.visitId, row.kind, row.videoId, video?.title ?? '', video?.channelTitle ?? '',
      video?.category ?? '', row.videoType, row.pageContext, row.playbackContext,
      new Date(row.startTs).toISOString(), new Date(row.endTs).toISOString(), Math.round(row.activeWatchMs),
      row.startVideoTimeSec, row.endVideoTimeSec, row.videoDurationSec, row.playbackRate, Math.round(speedSavings(row, row.activeWatchMs)),
      row.isFullscreen, row.isPip, row.loopCount, row.finalized,
    ].map(csvCell).join(',');
  });
  download(`\uFEFF${[columns.join(','), ...formatted].join('\r\n')}`, 'text/csv;charset=utf-8', 'csv');
}
