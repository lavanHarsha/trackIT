export type VideoType = 'regular' | 'short' | 'live';
export type PageContext = 'watch' | 'shorts' | 'home' | 'search' | 'subscriptions' | 'channel' | 'other';
export type PlaybackContext = 'foreground' | 'background' | 'pip';
export type TrackingMode = 'foreground_only' | 'playback_inclusive' | 'custom';

export interface VideoMetadata {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  videoType: VideoType;
  durationSec: number;
  playlistId?: string;
}

export interface SegmentDraft {
  discovery?: import('../engine/discovery').Source;
  segmentId: string;
  visitId: string | null;
  kind: 'playback' | 'browse' | 'ad';
  videoId: string | null;
  videoType: VideoType | null;
  playlistId?: string;
  pageContext: PageContext;
  playbackContext: PlaybackContext;
  startTs: number;
  endTs: number;
  activeWatchMs: number;
  startVideoTimeSec: number;
  endVideoTimeSec: number;
  videoDurationSec: number;
  playbackRate: number;
  isFullscreen: boolean;
  isPip: boolean;
  loopCount: number;
  finalized: boolean;
}

export interface ViewingSegment extends SegmentDraft {
  sessionId: string;
}

export type Coverage = [from: number, to: number][];

export interface VideoRecord extends VideoMetadata {
  category: string;
  categorySource: 'rule' | 'user' | 'ai';
  coverage: Coverage;
  completionPct: number;
  totalWatchMs: number;
  maxPositionSec: number;
  lastPositionSec: number;
  watchCount: number;
  firstWatchedTs: number;
  lastWatchedTs: number;
  isFavorite: boolean;
  inLearningLibrary: boolean;
  learningOverride?: 'include' | 'exclude';
  watchLater?: boolean;
  labels?: string[];
  importedAt?: number;
}

export interface ChannelRecord {
  channelId: string;
  channelTitle: string;
  tag: 'neutral' | 'favorite' | 'educational' | 'entertainment' | 'watch_more' | 'watch_less' | 'avoid';
  totalWatchMs: number;
  regularWatchMs: number;
  shortsWatchMs: number;
  liveWatchMs: number;
  videosWatchedCount: number;
  shortsWatchedCount: number;
  distinctDays: string[];
  firstWatchedTs: number;
  lastWatchedTs: number;
}

export interface ViewingSession {
  sessionId: string;
  dateKey: string;
  startTs: number;
  endTs: number;
  totalElapsedMs: number;
  activeWatchMs: number;
  browseMs: number;
  adMs?: number;
  shortsWatchMs: number;
  shortsBrowseMs: number;
  videoIds: string[];
  channelIds: string[];
}

export interface TimestampNote {
  noteId: string;
  videoId: string;
  timestampSec: number;
  content: string;
  tags: string[];
  kind: 'note' | 'bookmark';
  createdTs: number;
  updatedTs: number;
}

export interface LearningCollection {
  collectionId: string;
  title: string;
  description: string;
  playlistId?: string;
  videoIds: string[];
  createdTs: number;
}

export interface CategoryRule {
  pattern: string;
  category: string;
}

export interface ShortsTransition {
  transitionId: string;
  timestamp: number;
}
