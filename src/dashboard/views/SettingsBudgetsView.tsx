import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { budgetId, budgetLabel } from '../../engine/budgetEnforcer';
import { useEffect, useState, type FormEvent } from 'react';
import { defaultTiers, sourceLabels, type Source, type Tier } from '../../engine/discovery';
import { categories } from '../../engine/classifier';
import { BudgetProgress } from '../../shared/components/Budgets';
import { DataActions } from '../../shared/components/DataActions';
import { privacyPolicyUrl } from '../../shared/polarSettings';
import { errorText } from '../../shared/formatters';
import { useToday } from '../../shared/live';
import { ImportControls } from './ImportControls';
import { LicenseSettings } from './LicenseSettings';
import { UpgradePrompt } from '../../shared/components/UpgradePrompt';
import type { LicenseStatus } from '../../shared/entitlement';
import { request } from '../../shared/protocol';
import type { CategoryBudget, Settings } from '../../types/analytics';

export function SettingsBudgetsView({ settings, license, pro }: { settings: Settings; license: LicenseStatus | null; pro: boolean }) {
  return <><Tracking settings={settings} pro={pro} /><LicenseSettings license={license} /><DataControls /></>;
}

function Tracking({ settings, pro }: { settings: Settings; pro: boolean }) {
  const today = useToday(null);
  const [category, setCategory] = useState('Shorts');
  const [minutes, setMinutes] = useState('25');
  const [period, setPeriod] = useState<'daily' | 'weekly'>('daily');
  const [goal, setGoal] = useState<'maximum' | 'minimum'>('maximum');
  const [enforcement, setEnforcement] = useState<CategoryBudget['enforcement']>('progress');
  const channels = useLiveQuery(() => pro ? db.channels.toArray() : [], [pro], []);
  const options = [['All playback', 'All playback'], ['Browsing', 'Browsing'], ['Shorts', 'Shorts'],
    ...categories.map(value => [value, value]), ...channels.map(item => ['channel:' + item.channelId, item.channelTitle || item.channelId]).sort((a, b) => a[1]!.localeCompare(b[1]!))];
  const mode = !pro ? 'progress' : (category === 'Browsing' || goal === 'minimum') && enforcement === 'hard_overlay' ? 'soft_nudge' : enforcement;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function update(patch: Partial<Omit<Settings, 'generation'>>) {
    setBusy(true);
    setError('');
    try { await request({ type: 'update-settings', settings: patch }); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }
  function addBudget(event: FormEvent) {
    event.preventDefault();
    const limit = Number(minutes);
    if (!Number.isInteger(limit) || limit < 1 || limit > (period === 'weekly' ? 10080 : 1440)) return;
    const budget: CategoryBudget = { category, dailyLimitMin: limit, enforcement: mode, enabled: true, period, goal,
      label: category.startsWith('channel:') ? options.find(([key]) => key === category)?.[1] : undefined };
    void update({ budgets: [...settings.budgets.filter(item => budgetId(item) !== budgetId(budget)), budget] });
  }
  return <div className="dashboard-grid settings-grid">
    <section className="card panel-section">
      <h2>Playback counting</h2>
      <fieldset disabled={busy}>
        <legend className="sr-only">Tracking mode</legend>
        <div className="option-list">
          {[
            { mode: 'foreground_only', name: 'Foreground only', text: 'Count the active YouTube tab in the focused browser window.' },
            { mode: 'playback_inclusive', name: 'Playback inclusive', text: 'Also count background players and Picture-in-Picture. Simultaneous playback can add time from each player.' },
            { mode: 'custom', name: 'Custom', text: 'Choose which additional playback contexts count.' },
          ].map(({ mode, name, text }) => <label key={mode} className="setting-option">
            <input type="radio" name="mode" checked={settings.trackingMode === mode}
              onChange={() => void update({ trackingMode: mode as Settings['trackingMode'] })} />
            <span><strong>{name}</strong><small>{text}</small></span>
          </label>)}
        </div>
        {settings.trackingMode === 'custom' && <div className="option-list custom-options">
          <label><input type="checkbox" checked={settings.countBackground} onChange={event => void update({ countBackground: event.target.checked })} /> Count background playback</label>
          <label><input type="checkbox" checked={settings.countPip} onChange={event => void update({ countPip: event.target.checked })} /> Count Picture-in-Picture</label>
        </div>}
        <label className="setting-option ad-setting"><input type="checkbox" checked={settings.trackAds}
          onChange={event => void update({ trackAds: event.target.checked })} />
          <span><strong>Measure ad playback time</strong><small>Records time when YouTube’s player reports an ad. No ad title or advertiser is saved.</small></span>
        </label>
        <label className="setting-option ad-setting"><input type="checkbox" checked={settings.trackDiscovery}
          onChange={event => void update({ trackDiscovery: event.target.checked })} />
          <span><strong>Record video start sources</strong><small>Save a category such as Search or Autoplay on future playback. Search terms and referring URLs are discarded.</small></span>
        </label>
        <details className="source-settings"><summary>Agency Score groups</summary>
          <p className="empty">Sought counts as chosen. Offered and Served make up the rest of identified playback. Changes also apply to past scores.</p>
          {(Object.keys(sourceLabels) as Source[]).map(source => <label className="inline-setting" key={source}><span>{sourceLabels[source]}</span>
            <select value={settings.sourceTiers[source] ?? defaultTiers[source]} onChange={e => void update({ sourceTiers: { ...settings.sourceTiers, [source]: e.target.value as Tier } })}>
              <option value="sought">Sought</option><option value="offered">Offered</option><option value="served">Served</option>
            </select></label>)}
          <button className="button secondary" disabled={!Object.keys(settings.sourceTiers).length} onClick={() => void update({ sourceTiers: {} })}>Reset groups</button>
        </details>
        <label className="inline-setting"><span>Session inactivity gap</span>
          <select value={settings.idleGapMin} onChange={event => void update({ idleGapMin: Number(event.target.value) })}>
            {[10, 15, 20, 25, 30, 40, 50, 60].map(value => <option key={value} value={value}>{value} min</option>)}
          </select>
        </label>
        <label className="inline-setting"><span>Appearance</span><select value={settings.appearance}
          onChange={event => void update({ appearance: event.target.value === 'classic' ? 'classic' : 'refined' })}>
          <option value="refined">Refined (ink and sand)</option><option value="classic">Classic (green)</option>
        </select></label>
      </fieldset>
      <p className="empty">Browsing requires a focused YouTube tab and stops after one minute without interaction. Playback measures time the player advances.</p>
    </section>
    <section className="card panel-section">
      <h2>Budgets and goals</h2>
      <p className="empty">Choose how much time to spend on a topic, Shorts, browsing, or a particular channel. Weekly goals reset on Monday.</p>
      <form onSubmit={addBudget} className="budget-form goal-form">
        <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>
          {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>
        <label>Minutes<input type="number" min={1} max={period === 'weekly' ? 10080 : 1440} step={1} required value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
        {pro && <><label>Period<select value={period} onChange={event => setPeriod(event.target.value as typeof period)}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
        <label>Rule<select value={goal} onChange={event => setGoal(event.target.value as typeof goal)}><option value="maximum">Maximum</option><option value="minimum">Minimum goal</option></select></label>
        <label>When reached<select value={mode} onChange={event => setEnforcement(event.target.value as CategoryBudget['enforcement'])}>
          <option value="progress">Show progress only</option><option value="soft_nudge">Show a dismissible nudge</option>
          {goal === 'maximum' && category !== 'Browsing' && <option value="hard_overlay">Pause matching videos</option>}
        </select></label></>}
        <button className="button primary" disabled={busy}>{settings.budgets.some(budget => budgetId(budget) === budgetId({ category, period, goal, enabled: true, dailyLimitMin: 1, enforcement: mode })) ? 'Update budget' : 'Add budget'}</button>
      </form>
      {!pro && <UpgradePrompt action="Unlock weekly and channel goals, in-page nudges, and focus overlays." />}
      <BudgetProgress budgets={settings.budgets} shortsMs={today.totals.byVideoType.short} categoryMs={today.categoryMs} watchMs={today.totals.watchMs} browseMs={today.totals.browseMs} />
      {settings.budgets.length > 0 && <ul className="list-rows">{settings.budgets.map(budget => <li key={budgetId(budget)}><span>{budgetLabel(budget)} · {budget.period ?? 'daily'} · {budget.goal ?? 'maximum'}</span>
        <div className="action-row"><button className="chip seek" disabled={!pro && (budget.period === 'weekly' || budget.goal === 'minimum' || budget.category.startsWith('channel:') || budget.enforcement !== 'progress')} onClick={() => { setCategory(budget.category); setMinutes(String(budget.dailyLimitMin)); setPeriod(budget.period ?? 'daily'); setGoal(budget.goal ?? 'maximum'); setEnforcement(budget.enforcement); }}>Edit</button>
        <button className="chip seek" disabled={busy} onClick={() => void update({ budgets: settings.budgets.filter(item => budgetId(item) !== budgetId(budget)) })}>Remove</button></div></li>)}</ul>}
    </section>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

function storageSize(bytes?: number) {
  if (bytes === undefined) return 'Unavailable';
  const large = bytes >= 1024 ** 2;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / (large ? 1024 ** 2 : 1024)) + (large ? ' MiB' : ' KiB');
}

function DataControls() {
  const records = useLiveQuery(() => db.viewingSegments.count());
  const [estimate, setEstimate] = useState<StorageEstimate & { usageDetails?: { indexedDB?: number } }>();
  useEffect(() => {
    let active = true;
    void navigator.storage?.estimate?.().then(value => { if (active) setEstimate(value); }).catch(() => {});
    return () => { active = false; };
  }, [records]);
  const databaseSize = estimate?.usageDetails?.indexedDB;
  return <div className="dashboard-grid settings-grid">
    <section className="card panel-section">
      <h2>Your local data</h2>
      <p className="empty">JSON backs up your records and notes. CSV contains measured playback, browsing, ads, and playback-speed savings.</p>
      <dl className="metric-list">
        <div><dt>Estimated local storage</dt><dd>{storageSize(estimate?.usage)}</dd></div>
        {databaseSize !== undefined && <div><dt>IndexedDB estimate</dt><dd>{storageSize(databaseSize)}</dd></div>}
        <div><dt>Recorded segments</dt><dd>{records?.toLocaleString() ?? '—'}</dd></div>
      </dl>
      <DataActions csv />
      <a href="mailto:blondeddev@gmail.com">Support · blondeddev@gmail.com</a>
      {privacyPolicyUrl && <a href={privacyPolicyUrl} target="_blank" rel="noreferrer">Privacy policy ↗</a>}
    </section>
    <ImportControls />
  </div>;
}
