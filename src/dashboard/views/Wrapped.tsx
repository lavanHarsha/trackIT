import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { getAnalytics } from '../../db/analyticsRepository';
import { UpgradePrompt } from '../../shared/components/UpgradePrompt';
import { Modal } from '../../shared/components/Modal';
import { downloadBlob } from '../../shared/exportData';
import { ReportInsight } from './ReportInsight';
import { duration, errorText } from '../../shared/formatters';
import { drawReport, reportKinds, reportLabel, reportMetrics, reportPrior, reportRange, type ReportKind } from '../reports';

export function Wrapped({ onClose, anchor, earliest = 0, pro }: { onClose: () => void; anchor: number; earliest?: number; pro: boolean }) {
  const [kind, setKind] = useState<ReportKind>('Weekly');
  const [hiddenChannels, setHiddenChannels] = useState<string[]>([]);
  const [hiddenTopics, setHiddenTopics] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(['watch', 'items', 'shorts', 'channel', 'topic', 'new']);
  const [error, setError] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chosen = reportRange(kind, anchor);
  const range = { start: Math.min(chosen.end, Math.max(earliest, chosen.start)), end: chosen.end };
  const filters = { channels: hiddenChannels, topics: hiddenTopics };
  const original = useLiveQuery(() => range.start < range.end ? getAnalytics(range) : null, [range.start, range.end]);
  const signature = JSON.stringify([range.start, range.end, earliest, hiddenChannels, hiddenTopics]);
  const currentReport = useLiveQuery(async () => {
    if (range.start >= range.end) return null;
    const prior = reportPrior(range, earliest);
    const [current, previous] = await Promise.all([getAnalytics(range, undefined, filters), prior ? getAnalytics(prior, undefined, filters) : null]);
    const topVideos = [...current.videoStats.values()].sort((a, b) => b.ms - a.ms).slice(0, 10)
      .map(video => ({ id: video.id, title: current.records.get(video.id)?.title || video.id, ms: video.ms }));
    return { signature, metrics: reportMetrics(current, previous, range), topVideos, topChannels: current.channelStats.slice(0, 10) };
  }, [signature]);
  const data = currentReport === null ? null : currentReport?.signature === signature ? currentReport.metrics : undefined;
  const metrics = data?.filter(item => selected.includes(item.key)) ?? [];
  const caption = reportLabel(range);
  const title = kind + ' Wrapped';
  function save() {
    if (!pro) return;
    try {
      const canvas = canvasRef.current;
      if (!canvas) return;
      drawReport(canvas, title, caption, metrics);
      canvas.toBlob(blob => {
        if (blob) downloadBlob(blob, 'png', 'trackit-wrapped-' + kind.toLowerCase());
        else setError('Chrome could not export this PNG.');
      }, 'image/png');
    } catch (reason) { setError(errorText(reason)); }
  }
  return <Modal title="Viewing reports and Wrapped" onClose={onClose}>
    <div className="action-row">{reportKinds.map(value => <button className={'button ' + (kind === value ? 'primary' : 'secondary')} key={value}
      aria-pressed={kind === value} onClick={() => setKind(value)}>{value}</button>)}</div>
    <p className="empty">{caption}</p>
    {data === undefined ? <p role="status">Preparing report…</p> : data === null ? <p className="empty">No dates are available for this period.</p> : <>
      <div className="wrapped-preview"><span>trackIT</span><h3>{title}</h3><p>{caption}</p>
        <dl className="metric-list">{metrics.map(metric => <div key={metric.key}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl>
      </div>
      <fieldset className="wrapped-fields"><legend>Include on card</legend>{data.map(metric => <label className="check-label" key={metric.key}>
        <input type="checkbox" checked={selected.includes(metric.key)} onChange={event => setSelected(list => event.target.checked ? [...list, metric.key] : list.filter(key => key !== metric.key))} />{metric.label}
      </label>)}</fieldset>
      <div className="dashboard-grid">
        <fieldset className="selection-list"><legend>Hide channels</legend>{original?.channelStats.map(item => <label key={item.id}>
          <input type="checkbox" checked={hiddenChannels.includes(item.id)} onChange={event => setHiddenChannels(list => event.target.checked ? [...list, item.id] : list.filter(id => id !== item.id))} />{item.title}
        </label>)}</fieldset>
        <fieldset className="selection-list"><legend>Hide topics</legend>{original?.topics.map(([topic]) => <label key={topic}>
          <input type="checkbox" checked={hiddenTopics.includes(topic)} onChange={event => setHiddenTopics(list => event.target.checked ? [...list, topic] : list.filter(item => item !== topic))} />{topic}
        </label>)}</fieldset>
      </div>
      {currentReport?.signature === signature && (currentReport.topChannels.length || currentReport.topVideos.length) > 0 &&
        <details><summary>Top channels and videos</summary><div className="dashboard-grid">
          <div><h3>Channels</h3><ul className="list-rows">{currentReport.topChannels.map(item => <li key={item.id}>{item.title}<strong>{duration(item.ms)}</strong></li>)}</ul></div>
          <div><h3>Videos</h3><ul className="list-rows">{currentReport.topVideos.map(item => <li key={item.id}>{item.title}<strong>{duration(item.ms)}</strong></li>)}</ul></div>
        </div></details>}
      {pro && <ReportInsight metrics={metrics} key={JSON.stringify([signature, selected])} />}
      <p className="empty">Hidden videos are excluded from the preview and PNG. The file is generated in Chrome.</p>
      {pro ? <><canvas ref={canvasRef} hidden /><button className="button primary align-start" onClick={save} disabled={!metrics.length}>Download PNG</button></>
        : <UpgradePrompt action="Export a privacy-filtered Wrapped card as a PNG." />}
    </>}
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
}
