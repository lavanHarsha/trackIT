import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { getAnalytics } from '../../db/analyticsRepository';
import { agencyTotals } from '../../engine/discovery';
import { useSettings } from '../../shared/live';
import { localDateKey } from '../../db/rollups';
import { youtubeUrl } from '../../db/knowledgeRepository';
import { parseDay } from '../dateRanges';
import { UpgradePrompt } from '../../shared/components/UpgradePrompt';
import { Modal } from '../../shared/components/Modal';
import { downloadBlob } from '../../shared/exportData';
import { ReportInsight } from './ReportInsight';
import { duration, errorText } from '../../shared/formatters';
import { drawReport, reportKinds, reportLabel, reportMetrics, reportPrior, reportRankings, wrappedRange, type ReportKind } from '../reports';

function Ranking({ title, items, byVisits = false, links = false }: {
  title: string; items: { id: string; title: string; ms: number; visits: number }[]; byVisits?: boolean; links?: boolean;
}) {
  const ranked = byVisits ? items.filter(item => item.visits > 0) : items;
  return <div><h3>{title}</h3>{ranked.length ? <ol className="list-rows">
    {ranked.map((item, index) => <li key={item.id}>
      <span className="rank-title"><span className="rank-index">{index + 1}</span>{links
        ? <a href={youtubeUrl(item.id)} target="_blank" rel="noreferrer">{item.title}</a> : item.title}</span>
      <strong>{byVisits ? item.visits : duration(item.ms)}</strong>
    </li>)}
  </ol> : <p className="empty">No matching playback in this period.</p>}</div>;
}

export function Wrapped({ onClose, anchor, earliest = 0, pro }: { onClose: () => void; anchor: number; earliest?: number; pro: boolean }) {
  const { sourceTiers } = useSettings();
  const [kind, setKind] = useState<ReportKind>('Weekly');
  const [day, setDay] = useState(() => localDateKey(anchor));
  const [hiddenChannels, setHiddenChannels] = useState<string[]>([]);
  const [hiddenTopics, setHiddenTopics] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(['watch', 'items', 'shorts', 'channel', 'topic', 'speed', 'agency']);
  const [error, setError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const now = Date.now();
  const date = parseDay(day);
  const chosen = wrappedRange(kind, Number.isFinite(date) ? date : anchor, now);
  const range = { start: Math.min(chosen.end, Math.max(earliest, chosen.start)), end: chosen.end };
  const filters = { channels: hiddenChannels, topics: hiddenTopics };
  const original = useLiveQuery(() => filtersOpen && range.start < range.end ? getAnalytics(range) : null, [filtersOpen, range.start, range.end]);
  const signature = JSON.stringify([range.start, range.end, earliest, pro, hiddenChannels, hiddenTopics, sourceTiers]);
  const currentReport = useLiveQuery(async () => {
    if (range.start >= range.end) return null;
    const prior = reportPrior(range, earliest);
    const [current, previous] = await Promise.all([getAnalytics(range, undefined, filters), prior ? getAnalytics(prior, undefined, filters) : null]);
    const metrics = reportMetrics(current, previous, range, pro);
    const agency = agencyTotals(current.discovery, sourceTiers);
    if (agency.chosenPct !== null) metrics.push({ key: 'agency', label: 'Chosen share of known starts by time', value: agency.chosenPct + '%' });
    return { signature, metrics, rankings: pro ? reportRankings(current) : null };
  }, [signature]);
  const data = currentReport === null ? null : currentReport?.signature === signature ? currentReport.metrics : undefined;
  const metrics = data?.filter(item => selected.includes(item.key)) ?? [];
  const rankings = currentReport?.signature === signature ? currentReport.rankings : null;
  const caption = range.start < range.end ? reportLabel(range) : '';
  const title = kind + ' Wrapped';
  function save() {
    if (!pro) return;
    try {
      const canvas = canvasRef.current;
      if (!canvas) return;
      drawReport(canvas, title, caption, metrics);
      canvas.toBlob(blob => {
        if (blob) downloadBlob(blob, 'png', 'trackit-wrapped-' + kind.toLowerCase());
        else setError('Could not export this PNG.');
      }, 'image/png');
    } catch (reason) { setError(errorText(reason)); }
  }
  return <Modal title="Viewing reports and Wrapped" onClose={onClose}>
    <div className="action-row wrapped-controls">{reportKinds.map(value => <button className={'button ' + (kind === value ? 'primary' : 'secondary')} key={value}
      aria-pressed={kind === value} disabled={!pro && value === 'Yearly'} onClick={() => setKind(value)}>{value}{!pro && value === 'Yearly' ? ' · Pro' : ''}</button>)}
      <label>Report date<input type="date" value={day} min={earliest ? localDateKey(earliest) : undefined} max={localDateKey(now)}
        onChange={event => setDay(event.target.value)} /></label>
    </div>
    {range.start > chosen.start && caption && <p className="empty">Free history covers the last 30 days. This report includes the available part of the period.</p>}
    {data === undefined ? <p role="status">Preparing report…</p> : data === null ? <p className="empty">No dates are available for this period.</p> : <>
      <div className="wrapped-preview"><span>trackIT</span><h3>{title}</h3><p>{caption}</p>
        <dl className="metric-list">{metrics.map(metric => <div key={metric.key}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl>
      </div>
      <details><summary>Choose card metrics</summary><fieldset className="wrapped-fields"><legend>Include on card</legend>{data.map(metric => <label className="check-label" key={metric.key}>
        <input type="checkbox" checked={selected.includes(metric.key)} onChange={event => setSelected(list => event.target.checked ? [...list, metric.key] : list.filter(key => key !== metric.key))} />{metric.label}
      </label>)}</fieldset></details>
      <details open={filtersOpen} onToggle={event => setFiltersOpen(event.currentTarget.open)}><summary>Filter channels and topics</summary>
      {filtersOpen && <div className="dashboard-grid">
        <fieldset className="selection-list"><legend>Hide channels</legend><input aria-label="Find a channel to hide" type="search" placeholder="Find channel" value={channelSearch} onChange={e => setChannelSearch(e.target.value)} />{original?.channelStats.filter(item => item.title.toLowerCase().includes(channelSearch.toLowerCase())).slice(0, 20).map(item => <label key={item.id}>
          <input type="checkbox" checked={hiddenChannels.includes(item.id)} onChange={event => setHiddenChannels(list => event.target.checked ? [...list, item.id] : list.filter(id => id !== item.id))} />{item.title}
        </label>)}</fieldset>
        <fieldset className="selection-list"><legend>Hide topics</legend>{original?.topics.map(([topic]) => <label key={topic}>
          <input type="checkbox" checked={hiddenTopics.includes(topic)} onChange={event => setHiddenTopics(list => event.target.checked ? [...list, topic] : list.filter(item => item !== topic))} />{topic}
        </label>)}</fieldset>
      </div>}</details>
      {pro && rankings && <details><summary>Rankings by time and plays</summary>
        <div className="dashboard-grid ranking-grid">
          <Ranking title="Channel watch time" items={rankings.channels} />
          <Ranking title="Channel plays" items={rankings.channelsByVisits} byVisits />
          <Ranking title="Video watch time" items={rankings.videos} links />
          <Ranking title="Video plays" items={rankings.videosByVisits} byVisits links />
          <Ranking title="Music video watch time" items={rankings.music} links />
          <Ranking title="Music video plays" items={rankings.musicByVisits} byVisits links />
        </div>
        <p className="empty">A play is one recorded visit with playback. Music uses the video’s topic in Library.</p>
      </details>}
      {pro && <ReportInsight metrics={metrics} key={JSON.stringify([signature, selected])} />}
      <p className="empty">Channel and topic filters apply to the preview, rankings, and PNG. Anonymous ad time stays in the totals.</p>
      {pro ? <><canvas ref={canvasRef} hidden /><button className="button primary align-start" onClick={save} disabled={!metrics.length}>Download PNG</button></>
        : <UpgradePrompt action="Unlock full yearly reports, detailed rankings, and Wrapped PNG export." />}
    </>}
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
}
