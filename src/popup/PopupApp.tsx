import { Brand, ConsentCard, DashboardButton, LiveCard, PanelButton, TodayNumbers, TrackingBadge, TrackingToggle } from '../shared/components/Companion';
import { useCurrentSession, useLiveTab, useSettings, useToday, useWindowId } from '../shared/live';

export function PopupApp() {
  const settings = useSettings();
  const windowId = useWindowId();
  const live = useLiveTab(windowId, settings.consent && !settings.paused)?.activity ?? null;
  const today = useToday(live);
  const session = useCurrentSession(live, settings.idleGapMin);
  return <main className="popup-shell">
    <header className="surface-header"><Brand /><TrackingToggle settings={settings} iconOnly /></header>
    <TrackingBadge settings={settings} live={live} />
    {settings.consent ? <>
      <TodayNumbers backgroundMs={today.backgroundMs} watch={today.totals.watchMs} browse={today.totals.browseMs}
        adMs={settings.trackAds || today.totals.adMs ? today.totals.adMs : undefined} speedSavedMs={today.totals.speedSavedMs}
        videos={today.videosWatched} channels={today.channels} shortCount={today.shorts} />
      <LiveCard live={live} elapsedMs={session.elapsedMs} watchMs={session.watchMs} />
    </> : <ConsentCard />}
    <div className="popup-actions"><PanelButton windowId={windowId} /><DashboardButton /></div>
  </main>;
}
