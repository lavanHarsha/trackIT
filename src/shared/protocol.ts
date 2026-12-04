import type { Settings } from '../types/analytics';
import type { PageContext, SegmentDraft, ShortsTransition, TimestampNote, VideoMetadata } from '../types/telemetry';

export interface LiveActivity {
  video: VideoMetadata | null;
  pageContext: PageContext;
  status: 'playing' | 'ad' | 'browsing' | 'paused' | 'buffering' | 'private' | 'idle';
  position: number;
  rate: number;
  current: SegmentDraft | null;
  generation: string;
}

export interface Checkpoint {
  generation: string;
  segments: SegmentDraft[];
  videos: VideoMetadata[];
  transitions: ShortsTransition[];
}

export interface FocusCheck {
  type: 'focus-check';
  generation: string;
  video: VideoMetadata | null;
  watching: boolean;
  foreground: boolean;
}

export type WorkerRequest =
  | FocusCheck
  | { type: 'observer-ready' }
  | { type: 'observer-focus' }
  | ({ type: 'checkpoint' } & Checkpoint)
  | { type: 'update-settings'; settings: Partial<Omit<Settings, 'generation'>> }
  | { type: 'get-note'; tabId: number; videoId: string; content: string; tags: string[]; kind: TimestampNote['kind'] }
  | { type: 'remove-note'; noteId: string }
  | { type: 'license-activate'; key: string }
  | { type: 'license-validate' }
  | { type: 'license-deactivate' }
  | { type: 'restore-import'; jobId: string; format: 'backup' | 'takeout' }
  | { type: 'wipe-data' };

export type PlayerRequest = { type: 'live-activity' } | { type: 'pause-capture' } | { type: 'seek'; videoId: string; seconds: number };

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export async function request<T>(message: WorkerRequest): Promise<T> {
  const response = await chrome.runtime.sendMessage(message) as Reply<T> | undefined;
  if (!response?.ok) throw new Error(response?.error ?? 'The extension did not respond.');
  return response.value;
}

export async function requestPlayer<T>(tabId: number, message: PlayerRequest): Promise<T | undefined> {
  return await chrome.tabs.sendMessage(tabId, message) as T | undefined;
}
