import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { ViewingPatterns } from './ViewingPatterns';
import type { Settings } from '../../types/analytics';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, Clock3, Film, Megaphone, ScanLine, TimerReset } from 'lucide-react';
import { getAnalytics, type Analytics } from '../../db/analyticsRepository';
import { localDateKey } from '../../db/rollups';
import { duration, pageLabels } from '../../shared/formatters';
import type { PageContext } from '../../types/telemetry';
import { calendarDays, parseDay, priorRange, shiftDay, type DateRange } from '../dateRanges';

export const series = [
  { key: 'regular', label: 'Videos', color: 'var(--chart-video)' }, { key: 'short', label: 'Shorts', color: 'var(--chart-short)' },
  { key: 'live', label: 'Live', color: 'var(--chart-live)' }, { key: 'browse', label: 'Browsing', color: 'var(--chart-browse)' },
  { key: 'ad', label: 'Ads', color: 'var(--chart-ad)' },
] as const;

export function Trend({ points }: { points: { date: string; ms: number }[] }) {
  return <div className="trend-chart"><ResponsiveContainer width="100%" height={146}>
    <AreaChart data={points}><XAxis dataKey="date" hide /><YAxis hide />
      <Tooltip formatter={value => [duration(Number(value)), 'Watch time']} />
      <Area type="monotone" dataKey="ms" stroke="var(--chart-trend)" fill="var(--chart-trend-fill)" isAnimationActive={false} />
    </AreaChart>
  </ResponsiveContainer></div>;
}

function chartPoints(data: Analytics, range: DateRange) {
  const useMonths = range.start > 0 && calendarDays(range) > 120 || data.days.length > 120;
  const dates = new Map<string, { date: string; regular: number; short: number; live: number; browse: number; ad: number }>();
  if (!useMonths && range.start && calendarDays(range) <= 120) {
    for (let ts = range.start; ts < range.end; ts = shiftDay(ts, 1)) {
      const date = localDateKey(ts);
      dates.set(date, { date, regular: 0, short: 0, live: 0, browse: 0, ad: 0 });
    }
  }
  for (const day of data.days) {
    const date = useMonths ? day.date.slice(0, 7) : day.date;
    const bucket = dates.get(date) ?? { date, regular: 0, short: 0, live: 0, browse: 0, ad: 0 };
    bucket.regular += day.byVideoType.regular;
    bucket.short += day.byVideoType.short;
    bucket.live += day.byVideoType.live;
    bucket.browse += day.browseMs;
    bucket.ad += day.adMs;
    dates.set(date, bucket);
  }
  return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function Heatmap({ grid }: { grid: number[][] }) {
  const maximum = Math.max(1, ...grid.flat());
  return <div className="heat-scroll"><table className="heatmap"><caption className="sr-only">Playback by local weekday and hour</caption>
    <thead><tr><th scope="col">Day</th>{Array.from({ length: 24 }, (_, hour) => <th scope="col" key={hour}>{hour % 3 === 0 ? hour : <span className="sr-only">{hour}</span>}</th>)}</tr></thead>
    <tbody>{grid.map((slots, day) => <tr key={day}><th scope="row">{weekdays[day]}</th>{slots.map((ms, hour) =>
      <td key={hour} title={weekdays[day] + ' ' + String(hour).padStart(2, '0') + ':00 · ' + duration(ms)}
        style={{ background: 'color-mix(in srgb, var(--accent) ' + (ms ? 18 + Math.round(ms / maximum * 72) : 0) + '%, var(--soft))' }}>
        <span className="sr-only">{duration(ms)}</span>
      </td>)}</tr>)}</tbody>
  </table></div>;
}

function Calendar({ days, dayTopics }: { days: Analytics['days']; dayTopics: Analytics['dayTopics'] }) {
  const lastDay = days.at(-1)?.date ?? localDateKey(Date.now());
  const [month, setMonth] = useState('');
  const [date, setDate] = useState('');
  const activeMonth = month || lastDay.slice(0, 7);
  const cells = new Map(days.map(day => [day.date, day]));
  const start = parseDay(activeMonth + '-01');
  const lead = Number.isFinite(start) ? (new Date(start).getDay() + 6) % 7 : 0;
  const dates: string[] = [];
  for (let ts = start; Number.isFinite(ts) && localDateKey(ts).slice(0, 7) === activeMonth; ts = shiftDay(ts, 1)) dates.push(localDateKey(ts));
  const detail = cells.get(date);
  const topics = [...(dayTopics.get(date) ?? [])].sort((a, b) => b[1] - a[1]);
  return <section className="card panel-section">
    <header className="section-head"><h2>Activity calendar</h2><label className="calendar-month"><span className="sr-only">Calendar month</span><input type="month" value={activeMonth} onChange={event => { setMonth(event.target.value); setDate(''); }} /></label></header>
    <div className="calendar-grid">{weekdays.map(day => <span key={day}>{day}</span>)}
      {Array.from({ length: lead }, (_, index) => <span key={'lead' + index} />)}
      {dates.map(key => <button key={key} aria-pressed={key === date} aria-label={key + ' · ' + duration(cells.get(key)?.watchMs ?? 0)}
        className={cells.has(key) ? 'has-activity' : ''} onClick={() => setDate(key)}>{Number(key.slice(-2))}</button>)}
    </div>
    {date && <p className="empty"><strong>{date}</strong> · {duration(detail?.watchMs ?? 0)} watched · {duration(detail?.browseMs ?? 0)} browsing · {detail?.count ?? 0} items{Boolean(detail?.adMs) && <> · {duration(detail?.adMs ?? 0)} ads</>}
      {topics[0] && <> · Top topic: {topics[0][0]}</>}</p>}
  </section>;
}

export function OverviewView({ range, earliest, settings, pro }: { range: DateRange; earliest: number; settings: Settings; pro: boolean }) {
  const { trackAds } = settings;
  const [compareFrom, setCompareFrom] = useState('');
  const [compareTo, setCompareTo] = useState('');
  const [more, setMore] = useState(false);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const comparable = priorRange(range);
  const customStart = parseDay(compareFrom);
  const customEnd = shiftDay(parseDay(compareTo), 1);
  const candidate = Number.isFinite(customStart) && customEnd > customStart ? { start: customStart, end: customEnd } : comparable;
  const compare = candidate && candidate.start >= earliest ? candidate : null;
  const snapshot = useLiveQuery(async () => {
    const [data, prior] = await Promise.all([getAnalytics(range), compare ? getAnalytics(compare) : null]);
    return { data, prior };
  }, [range.start, range.end, compare?.start, compare?.end]);
  if (!snapshot) return <p role="status">Loading viewing history…</p>;
  const { data, prior } = snapshot;
  const shortMs = data.totals.byVideoType.short;
  const priorMs = prior?.totals.watchMs ?? 0;
  const delta = priorMs ? Math.round((data.totals.watchMs - priorMs) * 100 / priorMs) : null;
  const watched = data.totals.watchMs + data.totals.browseMs;
  const channelDiscovery = data.channelStats.filter(channel => channel.first >= range.start && channel.first < range.end).length;
  const points = chartPoints(data, range);
  const [peakDay, peakHour] = data.heatmap.flatMap((hours, day) => hours.map((ms, hour) => ({ day, hour, ms }))).sort((a, b) => b.ms - a.ms)
    .slice(0, 1).flatMap(point => point.ms ? [weekdays[point.day], String(point.hour).padStart(2, '0') + ':00'] : []);
  return <>
    <div className="dashboard-metrics overview-metrics">{[
      { icon: Activity, featured: true, label: 'Active watch time', value: duration(data.totals.watchMs), detail: delta === null ? 'Measured playback' : (delta > 0 ? '+' : '') + delta + '% vs comparison period' },
      { icon: Clock3, label: 'Browse time', value: duration(data.totals.browseMs), detail: (watched ? Math.round(data.totals.watchMs * 100 / watched) : 0) + '% of activity is playback' },
      { icon: Film, label: 'Items watched', value: data.videoStats.size, detail: data.shorts.unique + ' Shorts · ' + data.channelStats.length + ' channels' },
      { icon: ScanLine, label: 'Daily average', value: duration(data.dailyAverage), detail: Math.round(data.averageCompletion) + '% average completion' },
      { icon: TimerReset, compact: true, label: 'Time saved at faster speeds', value: duration(data.totals.speedSavedMs), detail: 'Estimated against 1× playback' },
      { icon: Clock3, compact: true, label: 'Background playback', value: duration(data.backgroundMs), detail: 'Included in watch time when enabled · ' + duration(data.pipMs) + ' separately in Picture-in-Picture' },
      { icon: Megaphone, compact: true, label: 'Measured ad playback', value: data.totals.adMs || trackAds ? duration(data.totals.adMs) : '—', detail: trackAds ? 'Ad measurement is on' : 'Ad measurement is off in Settings' },
    ].map(({ icon: Icon, label, value, detail, compact, featured }) => <section className={'card dash-metric' + (compact ? ' compact-metric' : '') + (featured ? ' watch-metric' : '')} key={label}><span className="feature-icon"><Icon size={19} /></span><span>{label}</span><strong>{value}</strong><small>{detail}</small></section>)}</div>

    <section className="card panel-section">
      <header className="section-head"><h2>Activity by type</h2><span className="chip">{prior ? duration(priorMs) + ' in comparison period' : 'Selected period'}</span></header>
      {points.length > 0 && (watched > 0 || data.totals.adMs > 0) ? <div className="analytics-chart"><ResponsiveContainer width="100%" height={270}>
        <BarChart data={points} margin={{ left: -6, right: 8, top: 10, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} minTickGap={22} />
          <YAxis tickFormatter={ms => duration(Number(ms))} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
          <Tooltip formatter={(value, name) => [duration(Number(value)), String(name)]} /><Legend />
          {series.filter(item => item.key !== 'ad' || data.totals.adMs > 0).map(item => <Bar key={item.key} dataKey={item.key} name={item.label} fill={item.color} stackId="activity" isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer></div> : <p className="empty">Recorded playback, browsing, and measured ads will appear here.</p>}
      {watched + data.totals.adMs > 0 && <details><summary>Read chart totals</summary><dl className="metric-list">{series.map(s => <div key={s.key}><dt>{s.label}</dt><dd>{duration(points.reduce((sum, p) => sum + p[s.key], 0))}</dd></div>)}</dl></details>}
      <details><summary>Compare with another period</summary><div className="range-bar">
        <label>Comparison from<input type="date" value={compareFrom} onChange={event => setCompareFrom(event.target.value)} /></label>
        <label>Comparison to<input type="date" value={compareTo} onChange={event => setCompareTo(event.target.value)} /></label>
        <button className="button secondary" onClick={() => { setCompareFrom(''); setCompareTo(''); }}>Reset comparison</button>
      </div>{(compareFrom || compareTo) && !(customEnd > customStart) && <p className="error">Enter both comparison dates in order.</p>}</details>
    </section>

    <ViewingPatterns data={data} prior={prior} range={range} settings={settings} pro={pro} />
    <div className="dashboard-grid">
      <section className="card panel-section"><h2>When you watch</h2><Heatmap grid={data.heatmap} />
        {peakDay && <p className="empty">Your busiest hour was {peakDay} at {peakHour}. You discovered {channelDiscovery} channels.</p>}
      </section>
      <section className="card panel-section"><h2>Shorts activity</h2><dl className="metric-list">
        <div><dt>Playback</dt><dd>{duration(shortMs)}</dd></div><div><dt>Feed browsing</dt><dd>{duration(data.totals.byBrowseContext.shorts)}</dd></div>
        <div><dt>Average watch per Short visit</dt><dd>{data.shorts.views ? duration(data.shorts.averageMs) : '—'}</dd></div>
        <div><dt>Longest foreground playback streak</dt><dd>{duration(data.shorts.longestStreak)}</dd></div>
        <div><dt>Swipes</dt><dd>{data.shorts.swipes}</dd></div><div><dt>Sessions</dt><dd>{data.shorts.sessions}</dd></div>
        <div><dt>Repeat views</dt><dd>{Math.max(0, data.shorts.views - data.shorts.unique)}</dd></div><div><dt>Longest session</dt><dd>{duration(data.shorts.longest)}</dd></div>
      </dl><small>Streaks allow up to five seconds between Shorts. Average time describes this viewing period.</small></section>
      <Calendar days={data.days} dayTopics={data.dayTopics} />
      <section className="card panel-section"><h2>Where you browsed</h2>{data.totals.browseMs ? <dl className="metric-list">{(Object.entries(data.totals.byBrowseContext) as [PageContext, number][])
        .filter(([, ms]) => ms).map(([key, ms]) => <div key={key}><dt>{pageLabels[key]}</dt><dd>{duration(ms)}</dd></div>)}</dl> : <p className="empty">No browsing recorded in this period.</p>}</section>
    </div>
    <section className="card panel-section"><header className="section-head"><h2>Sessions</h2><span className="chip">{data.sessionStats.length}</span></header>
      {data.sessionStats.length ? <><div className="table-wrap"><table className="data-table">
        <thead><tr><th>Compare</th><th>Session</th><th>Started</th><th>Playback</th><th>Browse</th><th>Ads</th><th>Items</th></tr></thead>
        <tbody>{data.sessionStats.slice(0, more ? 100 : 8).map(session => <tr key={session.id}>
          <td><input type="checkbox" aria-label={'Compare session at ' + new Date(session.start).toLocaleString()} checked={sessionIds.includes(session.id)} onChange={event => setSessionIds(current => event.target.checked ? [...current.slice(-1), session.id] : current.filter(id => id !== session.id))} /></td>
          <td>{session.title}</td><td>{new Date(session.start).toLocaleString()}</td><td>{duration(session.watchMs)}</td><td>{duration(session.browseMs)}</td><td>{duration(session.adMs)}</td><td>{session.videos}</td>
        </tr>)}</tbody>
      </table></div>
      {sessionIds.length === 2 && <p className="empty">{data.sessionStats.filter(item => sessionIds.includes(item.id)).map(item => item.title + ' · ' + duration(item.end - item.start) + ' elapsed · ' + (item.topics.join(', ') || item.title)).join(' | ')}</p>}
      {data.sessionStats.length > 8 && <button className="button secondary align-start" onClick={() => setMore(!more)}>{more ? 'Show fewer' : 'Show more sessions'}</button>}</>
      : <p className="empty">Viewing sessions will appear when activity is recorded.</p>}
    </section>
  </>;
}
