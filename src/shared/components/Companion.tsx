import { ArrowUpRight, ChartNoAxesColumn, CirclePause, CirclePlay, Film, History, Megaphone, MonitorPlay, PanelRight, Play, Radio, ScanLine, Shield, Users } from 'lucide-react';
import { useState } from 'react';
import type { Settings } from '../../types/analytics';
import type { TrackingMode } from '../../types/telemetry';
import { clock, duration, errorText, pageLabels, timecode, videoLabels } from '../formatters';
import type { TimelineItem } from '../live';
import { DataActions } from './DataActions';
import { openLivePanel } from '../openLivePanel';
import { polarConfig, privacyPolicyUrl } from '../polarSettings';
import { request, type LiveActivity } from '../protocol';

export const dashboardUrl = 'src/dashboard/index.html';

export function openDashboard() {
  void chrome.tabs.create({ url: chrome.runtime.getURL(dashboardUrl) });
}

export function Brand({ subtitle }: { subtitle?: string }) {
  return <div className="brand">
    <span className="brand-icon"><ChartNoAxesColumn size={19} strokeWidth={2.6} /></span>
    <span><strong>trackIT</strong>{subtitle && <small>{subtitle}</small>}</span>
  </div>;
}

export function TrackingBadge({ settings, live }: { settings: Settings; live?: LiveActivity | null }) {
  const isEnabled = settings.consent && !settings.paused;
  const label = !isEnabled ? 'Tracking off' : live?.status === 'playing' ? 'Tracking playback'
    : live?.status === 'browsing' ? 'Tracking browsing' : live?.status === 'ad' && settings.trackAds ? 'Measuring ad time' : 'Tracking on';
  return <span className={`status ${isEnabled ? 'on' : ''}`}><span className="status-dot" />{label}</span>;
}

export function TrackingToggle({ settings, iconOnly = false }: { settings: Settings; iconOnly?: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!settings.consent) return null;
  const label = settings.paused ? 'Resume tracking' : 'Pause tracking';
  const Icon = settings.paused ? CirclePlay : CirclePause;
  async function toggle() {
    setBusy(true);
    setError('');
    try {
      await request({ type: 'update-settings', settings: { paused: !settings.paused } });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  return <div className="toggle">
    <button type="button" aria-label={label} title={label} disabled={busy} onClick={() => void toggle()}
      className={iconOnly ? 'icon-button' : 'button secondary'}><Icon size={18} />{!iconOnly && label}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

export function ConsentCard({ inModal = false }: { inModal?: boolean }) {
  const [trackDiscovery, setDiscovery] = useState(false);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('foreground_only');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true);
    setError('');
    try {
      await request({ type: 'update-settings', settings: { consent: true, paused: false, trackingMode, trackDiscovery } });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  return <section className={inModal ? 'consent plain-section' : 'card consent'}>
    {!inModal && <><span className="feature-icon"><Shield size={20} /></span><h2>Start tracking YouTube</h2></>}
    <p>Tracking saves YouTube titles, channels, playback, browsing activity, and notes in this browser’s IndexedDB. You can pause, export, or delete them anytime. Optional ad measurement stores playback time without ad titles or advertiser details.</p>
    <p>Optional AI requests send only the titles, channels, or report metrics you choose to OpenAI or Gemini, using your key. {polarConfig ? 'Polar receives a license key and device activation information for license checks. It does not receive viewing history.' : 'This Free build has no billing provider configured; if Pro licensing is added later, Polar only receives license and device identifiers.'}</p>
    {privacyPolicyUrl && <a href={privacyPolicyUrl} target="_blank" rel="noreferrer">Privacy policy ↗</a>}
    {inModal && <DataActions />}
    <label className="field-short">Playback mode<select value={trackingMode} onChange={event => setTrackingMode(event.target.value as TrackingMode)}>
      <option value="foreground_only">Foreground only</option><option value="playback_inclusive">Include background playback</option><option value="custom">Custom (edit in Settings)</option>
    </select></label>
    <label className="check-label"><input type="checkbox" checked={trackDiscovery} onChange={e => setDiscovery(e.target.checked)} />Record how videos start for Agency Score (source category only)</label>
    <button className="button primary" disabled={busy} onClick={() => void start()}><Play size={15} /> Agree and start tracking</button>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}

export function TodayNumbers({ watch, browse, shorts, videos, channels, shortCount, adMs, speedSavedMs, backgroundMs, compact = false }: {
  watch: number; browse: number; shorts?: number; videos: number; channels: number; shortCount: number; adMs?: number; speedSavedMs?: number; backgroundMs?: number; compact?: boolean;
}) {
  return <section className="today-card" aria-label="Today's totals">
    <div className="today-top">
      <div><span>Watch time today</span><strong>{duration(watch)}</strong></div>
      <div><span>Browse time</span><strong>{duration(browse)}</strong></div>
      {shorts !== undefined && <div><span>Shorts playback</span><strong>{duration(shorts)}</strong></div>}
    </div>
    {(adMs !== undefined || Boolean(speedSavedMs) || Boolean(backgroundMs)) && <div className="today-extras">
      {Boolean(backgroundMs) && <span>Background <strong>{duration(backgroundMs ?? 0)}</strong></span>}
      {adMs !== undefined && <span>Ads <strong>{duration(adMs)}</strong></span>}
      {Boolean(speedSavedMs) && <span>Speed savings <strong>{duration(speedSavedMs ?? 0)}</strong></span>}
    </div>}
    {!compact && <div className="today-counts">
      <span><Film size={14} /> <strong>{videos}</strong> Videos</span>
      <span><Users size={14} /> <strong>{channels}</strong> Channels</span>
      <span><ScanLine size={14} /> <strong>{shortCount}</strong> Shorts</span>
    </div>}
  </section>;
}

export function LiveCard({ live, elapsedMs, watchMs, panel = false }: {
  live: LiveActivity | null; elapsedMs: number; watchMs: number; panel?: boolean;
}) {
  const video = live?.video;
  const isAd = live?.status === 'ad';
  const progress = live && video?.durationSec ? Math.min(100, 100 * live.position / video.durationSec) : 0;
  const label = live?.status === 'browsing' ? 'Browsing' : live?.status === 'buffering' ? 'Buffering'
    : live?.status === 'paused' ? 'Playback paused' : 'Playing';
  return <section className="card live-card" aria-label="Live activity">
    <div className="live-top">
      <span className="feature-icon"><MonitorPlay size={18} /></span>
      <div className="live-title">
        <span className="meta">{video ? label : live?.status === 'browsing' ? 'Browsing' : 'Live activity'}</span>
        <strong title={video?.title}>{isAd ? 'Ad playback' : video?.title || (video ? 'YouTube video' : live?.status === 'browsing' ? pageLabels[live.pageContext] : 'No video playing')}</strong>
        {video?.channelTitle && <span className="channel">{video.channelTitle}</span>}
      </div>
      {video && <div className="live-badges"><span className="chip">{videoLabels[video.videoType]}</span><span className="chip">{live.rate}×</span></div>}
    </div>
    {panel && video && video.durationSec > 0 && <div className="player-progress">
      <progress value={progress} max={100} aria-label="Current player position" />
      <div><span>{timecode(live.position)}</span><span>{timecode(video.durationSec)}</span></div>
    </div>}
    <div className="live-foot">
      <span><History size={14} /> Session length</span><strong>{duration(elapsedMs)}</strong>
      {panel && <><span>Watch time this session</span><strong>{timecode(watchMs / 1000)}</strong></>}
    </div>
  </section>;
}

export function DashboardButton() {
  return <button className="button secondary dashboard-button" onClick={openDashboard}><ChartNoAxesColumn size={16} /> Dashboard <ArrowUpRight size={15} /></button>;
}

export function PanelButton({ windowId }: { windowId?: number }) {
  const [error, setError] = useState('');
  return <div>
    <button className="button primary" disabled={windowId === undefined} onClick={() => {
      if (windowId === undefined) return;
      setError('');
      void openLivePanel(windowId).catch(reason => setError(errorText(reason)));
    }}><PanelRight size={17} /> Open live side panel</button>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

export function ActivityTimeline({ items, limit = 8 }: { items: TimelineItem[]; limit?: number }) {
  const [showAll, setShowAll] = useState(false);
  if (!items.length) return <p className="empty">Playback and browsing will appear here as you use YouTube.</p>;
  return <>
    <ol className="timeline">
      {items.slice(0, showAll ? undefined : limit).map(item => {
        const Icon = item.kind === 'ad' ? Megaphone : item.kind === 'browse' ? History : item.kind === 'short' ? ScanLine : item.kind === 'live' ? Radio : Film;
        return <li key={item.id}>
          <span className="timeline-icon"><Icon size={15} /></span>
          <div><strong title={item.title}>{item.title}</strong><small>{[clock(item.start), item.detail, item.progress !== null ? `${Math.round(item.progress)}% watched` : ''].filter(Boolean).join(' · ')}</small></div>
          <span className="amount">{duration(item.ms)}</span>
        </li>;
      })}
    </ol>
    {items.length > limit && <button className="button secondary" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show recent activity' : `Show all ${items.length} entries`}</button>}
  </>;
}
