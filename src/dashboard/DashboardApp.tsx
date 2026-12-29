import { BookOpen, BarChart3, Library, SlidersHorizontal, Users } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { localDay } from '../db/rollups';
import { Brand, ConsentCard, TrackingBadge, TrackingToggle } from '../shared/components/Companion';
import { useSettingsState } from '../shared/live';
import { useLicense } from '../shared/useLicense';
import { polarCheckout, polarConfig, polarPortal } from '../shared/polarSettings';
import { defaultSettings } from '../types/analytics';
import { Modal } from '../shared/components/Modal';
import { UpgradePrompt } from '../shared/components/UpgradePrompt';
import { freeHistoryStart, presets, resolveRange, shiftDay, type Preset } from './dateRanges';
import { SettingsBudgetsView } from './views/SettingsBudgetsView';

const Wrapped = lazy(() => import('./views/Wrapped').then(module => ({ default: module.Wrapped })));
const OverviewView = lazy(() => import('./views/OverviewView').then(module => ({ default: module.OverviewView })));
const ChannelsTopicsView = lazy(() => import('./views/ChannelsTopicsView').then(module => ({ default: module.ChannelsTopicsView })));
const LibraryView = lazy(() => import('./views/LibraryView').then(module => ({ default: module.LibraryView })));
const LearningStudioView = lazy(() => import('./views/LearningStudioView').then(module => ({ default: module.LearningStudioView })));
const sections = [
  { name: 'Overview', key: 'overview', icon: BarChart3 },
  { name: 'Library', key: 'library', icon: Library },
  { name: 'Channels & Topics', key: 'channels', icon: Users },
  { name: 'Learning Studio', key: 'learning', icon: BookOpen },
  { name: 'Budgets & Settings', key: 'tracking', icon: SlidersHorizontal },
] as const;

function readSection(hash: string) {
  return hash === 'data' || hash === 'license' ? 'tracking' : sections.find(section => section.key === hash)?.key ?? 'overview';
}

export function DashboardApp() {
  const loaded = useSettingsState();
  const settings = loaded ?? defaultSettings;
  const { license, pro } = useLicense();
  const [dismissed, setDismissed] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  const [hash, setHash] = useState(() => location.hash.slice(1));
  const section = readSection(hash);
  const [preset, setPreset] = useState<Preset>('7D');
  const [today, setToday] = useState(() => localDay(Date.now()));
  const [from, setFrom] = useState(() => localDay(shiftDay(today.start, -6)).key);
  const [to, setTo] = useState(today.key);
  useEffect(() => {
    const listener = () => { setWrapped(false); setHash(location.hash.slice(1)); };
    window.addEventListener('hashchange', listener);
    const timer = window.setInterval(() => setToday(previous => {
      const next = localDay(Date.now());
      return previous.key === next.key ? previous : next;
    }), 30_000);
    return () => { window.removeEventListener('hashchange', listener); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (hash === 'license') document.getElementById('license')?.scrollIntoView({ block: 'start' });
  }, [hash]);
  const requested = resolveRange(preset, from, to, today.start);
  const earliest = pro ? 0 : freeHistoryStart(today.start);
  const limited = requested !== null && requested.start < earliest;
  const range = requested && requested.end > earliest ? { ...requested, start: Math.max(requested.start, earliest) } : null;
  const onboarding = loaded && !loaded.consent && !dismissed;
  const billingConfigured = Boolean(polarConfig || polarCheckout || polarPortal || license || pro);
  return <div className="dashboard-shell">
    <aside className="dashboard-nav">
      <Brand subtitle="Personal viewing analytics" />
      <nav aria-label="Dashboard">
        {sections.map(({ key, name, icon: Icon }) => <a key={key} href={'#' + key} aria-current={section === key ? 'page' : undefined}><Icon size={17} />{name}</a>)}
      </nav>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-header">
        <h1>{sections.find(item => item.key === section)?.name}</h1>
        <div className="action-row">{billingConfigured
          ? <a className="button secondary" href="#license">{pro ? 'Manage Pro' : 'View Pro plans'}</a>
          : <span className="chip">Free mode</span>}<TrackingBadge settings={settings} /><TrackingToggle settings={settings} /></div>
      </header>
      {onboarding && <Modal title="Start tracking YouTube" onClose={() => setDismissed(true)}><ConsentCard inModal /></Modal>}
      {loaded && !loaded.consent && dismissed && <ConsentCard />}
      {section !== 'tracking' && <div className="range-bar card">
        <label>Period<select value={preset} onChange={event => setPreset(event.target.value as Preset)}>{presets.map(value => <option key={value}>{value}</option>)}</select></label>
        {preset === 'Custom' && <><label>From<input type="date" max={to || today.key} value={from} onChange={event => setFrom(event.target.value)} /></label>
          <label>To<input type="date" min={from} max={today.key} value={to} onChange={event => setTo(event.target.value)} /></label></>}
        {section === 'overview' && range && <button className="button secondary recap-button" onClick={() => setWrapped(true)}>Reports & Wrapped</button>}
      </div>}
      <Suspense fallback={<p role="status">Loading dashboard…</p>}>
        {section !== 'tracking' && limited && <UpgradePrompt action="Free history covers the last 30 days. Unlock older records with Pro." />}
        {section !== 'tracking' && !requested && <p className="error">Choose a valid date range.</p>}
        {section === 'overview' && range && <>
          <OverviewView key={String(pro)} range={range} earliest={earliest} settings={settings} pro={pro} />
          {wrapped && <Wrapped key={String(pro)} anchor={Math.min(Date.now(), range.end - 1)} earliest={earliest} pro={pro} onClose={() => setWrapped(false)} />}
        </>}
        {section === 'channels' && range && <ChannelsTopicsView key={String(pro)} range={range} earliest={earliest} pro={pro} />}
        {section === 'library' && range && <LibraryView key={String(pro)} range={range} />}
        {section === 'learning' && <LearningStudioView key={String(pro)} range={range} earliest={earliest} today={today.start} settings={settings} pro={pro} />}
        {section === 'tracking' && <SettingsBudgetsView settings={settings} license={license} pro={pro} />}
      </Suspense>
    </main>
  </div>;
}
