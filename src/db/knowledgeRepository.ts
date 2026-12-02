import { rangeSegments } from './analyticsRepository';
import { activityInRange } from './rollups';
import { newVideo } from './repositories';
import { db, type StoredVideo } from './schema';
import type { DateRange } from '../dashboard/dateRanges';
import type { LearningCollection, TimestampNote, VideoMetadata, ViewingSegment } from '../types/telemetry';

export const learningTopics = new Set(['AI', 'Education', 'Finance', 'Investing', 'Mathematics', 'Programming', 'Science', 'Technology']);
export const historyFilters = ['All', 'Continue watching', 'Completed', 'Rewatched', 'Shorts only', 'Has notes', 'Favorites', 'Watch later', 'Learning'] as const;
export type HistoryFilter = typeof historyFilters[number];

type LibraryVideo = { video: StoredVideo; ms: number; visits: number; notes: TimestampNote[] };
export type LibraryData = Awaited<ReturnType<typeof getLibrary>>;

export function youtubeUrl(videoId: string, position = 0): string {
  const query = new URLSearchParams({ v: videoId });
  if (position > 0) query.set('t', String(Math.floor(position)) + 's');
  return 'https://www.youtube.com/watch?' + query;
}

export function parseYouTubeLink(value: string): { videoId: string | null; playlistId?: string; type: VideoMetadata['videoType'] } {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname)) throw new Error('Enter an HTTPS YouTube link.');
  const [path, slug] = url.pathname.split('/').slice(1);
  const type = path === 'shorts' ? 'short' : path === 'live' ? 'live' : 'regular';
  const id = url.hostname === 'youtu.be' ? path : (path === 'shorts' || path === 'live') ? slug : path === 'watch' ? url.searchParams.get('v') : null;
  const list = url.searchParams.get('list');
  return {
    videoId: id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null,
    playlistId: list && /^[a-zA-Z0-9_-]{2,128}$/.test(list) ? list : undefined,
    type,
  };
}

export async function getLibrary(range: DateRange) {
  return db.transaction('r', [db.viewingSegments, db.videos, db.notes, db.collections, db.importedHistory], async () => {
    const rows = await rangeSegments(range);
    const observed = new Map<string, { ms: number; visits: Set<string> }>();
    for (const segment of rows) {
      if (!segment.videoId) continue;
      const item = observed.get(segment.videoId) ?? { ms: 0, visits: new Set<string>() };
      item.ms += activityInRange(segment, range.start, range.end);
      if (segment.visitId) item.visits.add(segment.visitId);
      observed.set(segment.videoId, item);
    }
    const [fromHistory, saved, notes, collections, imports] = await Promise.all([
      db.videos.bulkGet([...observed.keys()]),
      db.videos.filter(video => (video.isFavorite || video.watchLater || video.inLearningLibrary) && (video.lastWatchedTs === 0 || video.lastWatchedTs >= range.start)
        || (video.importedAt ?? 0) >= range.start && (video.importedAt ?? 0) < range.end).toArray(),
      db.notes.where('createdTs').between(range.start, range.end, true, false).toArray(),
      db.collections.toArray(),
      db.importedHistory.where('timestamp').between(range.start, range.end, true, false).toArray(),
    ]);
    const noteVideos = await db.videos.bulkGet([...new Set([...notes.map(note => note.videoId), ...imports.map(item => item.videoId)])]);
    const videos = new Map<string, StoredVideo>();
    for (const video of [...fromHistory, ...saved, ...noteVideos]) if (video) videos.set(video.videoId, video);
    const noteMap = new Map<string, TimestampNote[]>();
    for (const note of notes) {
      const list = noteMap.get(note.videoId) ?? [];
      list.push(note);
      noteMap.set(note.videoId, list);
    }
    const items: LibraryVideo[] = [...videos.values()].map(video => ({
      video, ms: observed.get(video.videoId)?.ms ?? 0, visits: observed.get(video.videoId)?.visits.size ?? 0,
      notes: noteMap.get(video.videoId) ?? [],
    }));
    return { items, collections };
  });
}

export function matchesLibrary(item: LibraryVideo, filter: HistoryFilter, search: string, category: string, channel: string, format: string) {
  const { video, notes, visits } = item;
  if (category && category !== video.category || channel && channel !== video.channelId || format && format !== video.videoType) return false;
  const text = [video.title, video.channelTitle, video.videoId, video.category, ...(video.labels ?? []), ...notes.flatMap(note => [note.content, ...note.tags])].join(' ').toLowerCase();
  if (search && search.toLowerCase().split(/\s+/).filter(Boolean).some(word => !text.includes(word))) return false;
  switch (filter) {
    case 'Continue watching': return video.completionPct >= 10 && video.completionPct < 85 && video.lastPositionSec > 0;
    case 'Completed': return video.completionPct >= 85;
    case 'Rewatched': return visits >= 2;
    case 'Shorts only': return video.videoType === 'short';
    case 'Has notes': return notes.length > 0;
    case 'Favorites': return video.isFavorite;
    case 'Watch later': return Boolean(video.watchLater);
    case 'Learning': return video.inLearningLibrary || learningTopics.has(video.category);
    default: return true;
  }
}

export function videoHistory(videoId: string, range: DateRange): Promise<ViewingSegment[]> {
  return db.viewingSegments.where('videoId').equals(videoId)
    .filter(row => row.endTs > range.start && row.startTs < range.end).sortBy('startTs').then(list => list.reverse());
}

export async function createCollection(title: string, description: string, playlist: string) {
  if (!title.trim()) throw new Error('Enter a collection name.');
  const playlistId = playlist.trim() ? parseYouTubeLink(playlist).playlistId : undefined;
  if (playlist.trim() && !playlistId) throw new Error('Include a YouTube playlist link.');
  await db.collections.add({
    collectionId: crypto.randomUUID(), title: title.trim(), description: description.trim(),
    playlistId, createdTs: Date.now(), videoIds: [],
  });
}

export async function changeCollection(collectionId: string, update: (collection: LearningCollection) => void) {
  await db.collections.where('collectionId').equals(collectionId).modify(update);
}

export async function addCollectionVideo(collectionId: string, item: { id?: string; url?: string; title?: string }) {
  return db.transaction('rw', [db.collections, db.videos, db.categoryRules], async () => {
    const parsed = item.url ? parseYouTubeLink(item.url) : null;
    const id = item.id ?? parsed?.videoId;
    if (!id) throw new Error('Choose a saved video or enter a YouTube video link.');
    const collection = await db.collections.get(collectionId);
    if (!collection) throw new Error('The collection was removed.');
    const existing = await db.videos.get(id);
    if (!existing) await db.videos.add(newVideo({
      videoId: id, title: item.title?.trim() || '', channelId: '', channelTitle: '', durationSec: 0,
      playlistId: parsed?.playlistId, videoType: parsed?.type ?? 'regular',
    }, await db.categoryRules.toArray()));
    if (!collection.videoIds.includes(id)) await db.collections.update(collectionId, { videoIds: [...collection.videoIds, id] });
  });
}

export function markdownNotes(items: { video: StoredVideo; notes: TimestampNote[] }[], title: string): string {
  const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ').trim();
  return ['# ' + oneLine(title), '', ...items.flatMap(({ video, notes }) => [
    '## ' + oneLine(video.title || video.videoId), youtubeUrl(video.videoId), '',
    ...notes.map(note => '- [' + Math.floor(note.timestampSec / 60) + ':' + String(Math.floor(note.timestampSec % 60)).padStart(2, '0') + '](' + youtubeUrl(video.videoId, note.timestampSec) + ') ' +
      (note.content.trim().replace(/\r?\n/g, '\n  ') || 'Bookmark') + (note.tags.length ? ' · ' + note.tags.map(tag => '#' + oneLine(tag)).join(' ') : '')),
    '',
  ])].join('\n');
}
