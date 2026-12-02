import type { PageContext, VideoType } from '../types/telemetry';

export const pageLabels: Record<PageContext, string> = {
  watch: 'Video page', shorts: 'Shorts feed', home: 'Home', search: 'Search',
  subscriptions: 'Subscriptions', channel: 'Channel pages', other: 'Other pages',
};

export const videoLabels: Record<VideoType, string> = { regular: 'Video', short: 'Short', live: 'Live stream' };

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [hours && `${hours}h`, minutes && `${minutes}m`, seconds % 60 && `${seconds % 60}s`]
    .filter(Boolean).join(' ') || '0s';
}

export function countLabel(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

export function timecode(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const mm = String(Math.floor(whole / 60) % 60).padStart(2, '0');
  const ss = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function clock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
