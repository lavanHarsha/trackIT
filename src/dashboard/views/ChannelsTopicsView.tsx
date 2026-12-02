import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { getAnalytics, type Analytics, type ChannelMetric } from '../../db/analyticsRepository';
import { db } from '../../db/schema';
import { changeRule, setVideoCategory } from '../../db/topicRules';
import { classifyBatch, defaultModel, type Provider } from '../../engine/aiClassifier';
import { categories } from '../../engine/classifier';
import { UpgradePrompt } from '../../shared/components/UpgradePrompt';
import { Modal } from '../../shared/components/Modal';
import { duration, errorText } from '../../shared/formatters';
import type { ChannelRecord } from '../../types/telemetry';
import { priorRange, type DateRange } from '../dateRanges';
import { Trend } from './OverviewView';

const tags: ChannelRecord['tag'][] = ['neutral', 'favorite', 'educational', 'entertainment', 'watch_more', 'watch_less', 'avoid'];
const date = (value: number) => value ? new Date(value).toLocaleDateString() : '—';

function ChannelProfile({ channel, data, onClose }: { channel: ChannelMetric; data: Analytics; onClose: () => void }) {
  const [error, setError] = useState('');
  const regular = channel.ms - channel.shortMs - channel.liveMs;
  return <Modal title={channel.title} onClose={onClose}>
    <label>Channel tag<select value={channel.tag} onChange={event => {
      const tag = event.target.value as ChannelRecord['tag'];
      void db.channels.update(channel.id, { tag }).catch(reason => setError(errorText(reason)));
    }}>{tags.map(tag => <option key={tag} value={tag}>{tag.replaceAll('_', ' ')}</option>)}</select></label>
    <dl className="metric-list">
      <div><dt>Watch time</dt><dd>{duration(channel.ms)}</dd></div><div><dt>Videos</dt><dd>{duration(regular)}</dd></div>
      <div><dt>Shorts</dt><dd>{duration(channel.shortMs)}</dd></div><div><dt>Live streams</dt><dd>{duration(channel.liveMs)}</dd></div>
      <div><dt>Watched on</dt><dd>{channel.days} days</dd></div><div><dt>First / last logged</dt><dd>{date(channel.first)} / {date(channel.last)}</dd></div>
      <div><dt>Channel ID</dt><dd>{channel.id}</dd></div><div><dt>Average per video</dt><dd>{duration(channel.ms / Math.max(1, channel.videos.length))}</dd></div>
    </dl>
    <Trend points={channel.daily} />
    <h3>Top videos</h3>
    <ul className="list-rows">{channel.videos.slice(0, 10).map(video => <li key={video.id}><span>{data.records.get(video.id)?.title || video.id}</span><strong>{duration(video.ms)}</strong></li>)}</ul>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
}

function RuleEditor() {
  const rules = useLiveQuery(() => db.categoryRules.toArray(), [], []);
  const [kind, setKind] = useState<'channel' | 'keyword'>('keyword');
  const [term, setTerm] = useState('');
  const [category, setCategory] = useState(categories[0]!);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(type: typeof kind, text: string, next: string | null) {
    setBusy(true);
    setError('');
    try { await changeRule(type, text, next); if (next) setTerm(''); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }
  return <section className="card panel-section"><h2>Topic rules</h2>
    <p className="empty">Channel rules use the ID shown on a channel profile. Keyword rules match a phrase in the title or channel name. Manual video assignments take precedence.</p>
    <form className="flex-form" onSubmit={event => { event.preventDefault(); void save(kind, term, category); }}>
      <label>Match<select value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="keyword">Keyword</option><option value="channel">Channel ID</option></select></label>
      <label>{kind === 'keyword' ? 'Keyword' : 'Channel ID'}<input value={term} required maxLength={200} onChange={event => setTerm(event.target.value)} /></label>
      <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
      <button disabled={busy} className="button primary">Save rule</button>
    </form>
    <ul className="list-rows">{rules.map(rule => <li key={rule.pattern}>
      <span>{rule.pattern.replace(':', ' · ')} → {rule.category}</span>
      <button className="button secondary" disabled={busy} onClick={() => void save(rule.pattern.startsWith('channel:') ? 'channel' : 'keyword', rule.pattern.slice(rule.pattern.indexOf(':') + 1), null)}>Remove</button>
    </li>)}</ul>{error && <p role="alert" className="error">{error}</p>}
  </section>;
}

function AiClassifier({ data, onClose }: { data: Analytics; onClose: () => void }) {
  const [selection, setSelection] = useState<string[]>([]);
  const [provider, setProvider] = useState<Provider>('openai');
  const [model, setModel] = useState(defaultModel.openai);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ id: string; title: string; category: string }[]>([]);
  async function classify(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const inputs = selection.flatMap(id => { const item = data.records.get(id); return item ? [item] : []; });
    try {
      const matches = await classifyBatch(provider, model, key, inputs);
      setResult(inputs.flatMap((video, index) => matches[index] ? [{ id: video.videoId, title: video.title, category: matches[index]! }] : []));
      if (!matches.some(Boolean)) setError('The response did not contain recognized categories.');
    } catch (reason) { setError(errorText(reason)); }
    finally { setKey(''); setBusy(false); }
  }
  async function apply() {
    try {
      await db.transaction('rw', db.videos, async () => {
        for (const match of result) {
          const video = await db.videos.get(match.id);
          if (video && video.categorySource !== 'user') await db.videos.update(match.id, { category: match.category, categorySource: 'ai' });
        }
      });
      onClose();
    } catch (reason) { setError(errorText(reason)); }
  }
  const candidates = [...data.records.values()].filter(video => video.categorySource !== 'user' && video.title);
  return <Modal title="Classify selected videos" onClose={onClose}>
    <p className="empty">The selected provider receives the titles and channel names you choose. Your API key is used for this request and cleared afterward.</p>
    <form onSubmit={event => void classify(event)} className="panel-section plain-section">
      <div className="flex-form">
        <label>Provider<select value={provider} onChange={event => {
          const next = event.target.value as Provider;
          setProvider(next); setModel(defaultModel[next]); setResult([]);
        }}><option value="openai">OpenAI</option><option value="gemini">Gemini</option></select></label>
        <label>Model<input value={model} onChange={event => setModel(event.target.value)} required /></label>
        <label>API key<input type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} required /></label>
      </div>
      <fieldset disabled={busy} className="selection-list"><legend>Select up to 20 videos ({selection.length} selected)</legend>
        {!candidates.length && <p className="empty">There are no videos available for classification in this period.</p>}
        {candidates.slice(0, 100).map(video => <label key={video.videoId}><input type="checkbox" checked={selection.includes(video.videoId)}
          disabled={selection.length >= 20 && !selection.includes(video.videoId)}
          onChange={event => { setResult([]); setSelection(list => event.target.checked ? [...list, video.videoId] : list.filter(id => id !== video.videoId)); }} />{video.title}</label>)}
      </fieldset>
      <button className="button primary align-start" disabled={busy || !selection.length || !key}>{busy ? 'Classifying…' : 'Send selected titles'}</button>
    </form>
    {Boolean(result.length) && <><ul className="list-rows">{result.map(item => <li key={item.id}>{item.title}<strong>{item.category}</strong></li>)}</ul><button className="button secondary align-start" onClick={() => void apply()}>Apply categories</button></>}
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
}

export function ChannelsTopicsView({ range, earliest, pro }: { range: DateRange; earliest: number; pro: boolean }) {
  const [tab, setTab] = useState<'channels' | 'topics'>('channels');
  const [selected, setSelected] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [videoId, setVideoId] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const snapshot = useLiveQuery(async () => {
    const preceding = priorRange(range);
    const [data, prior] = await Promise.all([getAnalytics(range), preceding && preceding.start >= earliest ? getAnalytics(preceding) : null]);
    return { data, prior };
  }, [range.start, range.end, earliest]);
  if (!snapshot) return <p role="status">Loading channels and topics…</p>;
  const { data, prior } = snapshot;
  const profile = data.channelStats.find(channel => channel.id === selected);
  const comparisons = data.channelStats.filter(channel => compare.includes(channel.id));
  const priorTopics = new Map(prior?.topics);
  const priorChannels = new Map(prior?.channelStats.map(channel => [channel.id, channel.ms]));
  const visible = data.channelStats.filter(channel => channel.title.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <div className="action-row">
      <button className={'button ' + (tab === 'channels' ? 'primary' : 'secondary')} aria-pressed={tab === 'channels'} onClick={() => setTab('channels')}>Channels</button>
      <button className={'button ' + (tab === 'topics' ? 'primary' : 'secondary')} aria-pressed={tab === 'topics'} onClick={() => setTab('topics')}>Topics</button>
    </div>
    {tab === 'channels' ? <>
      <section className="card panel-section">
        <header className="section-head"><h2>Channel rankings</h2><span className="chip">{data.channelStats.length} channels</span></header>
        <label className="field-short">Find channel<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by name" /></label>
        {visible.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Compare</th><th>Channel</th><th>Watch time</th><th>Share</th><th>Change</th><th>Tag</th></tr></thead>
          <tbody>{visible.slice(0, 100).map(channel => {
            const before = priorChannels.get(channel.id) ?? 0;
            const change = channel.ms - before;
            return <tr key={channel.id}><td><input type="checkbox" aria-label={'Compare ' + channel.title} checked={compare.includes(channel.id)}
              onChange={event => setCompare(current => event.target.checked ? [...current.slice(-2), channel.id] : current.filter(id => id !== channel.id))} /></td>
              <td><button className="text-button" onClick={() => setSelected(channel.id)}>{channel.title}</button></td>
              <td>{duration(channel.ms)}</td><td>{Math.round(100 * channel.ms / data.totals.watchMs)}%</td>
              <td>{channel.first >= range.start && channel.first < range.end && before === 0 ? 'New' : prior ? (change < 0 ? '−' : '+') + duration(Math.abs(change)) : '—'}</td><td>{channel.tag.replaceAll('_', ' ')}</td>
            </tr>;
          })}</tbody></table></div> : <p className="empty">{search ? 'No matching channels.' : 'Watch time will appear when a channel is identified.'}</p>}
      </section>
      {comparisons.length > 0 && <section className="card panel-section"><h2>Channel comparison</h2>
        <div className="comparison-grid">{comparisons.map(channel => <div key={channel.id}><strong>{channel.title}</strong>
          <Trend points={channel.daily} /><p className="empty">{duration(channel.ms)} watched · {channel.videos.length} items · {channel.days} days</p></div>)}</div>
      </section>}
    </> : <>
      <section className="card panel-section">
        <header className="section-head"><h2>Topic distribution</h2>{pro && <button className="button secondary" onClick={() => setAiOpen(true)}>Classify with your API key</button>}</header>
        {data.topics.length ? <dl className="metric-list">{data.topics.map(([topic, ms]) => <div key={topic}>
          <dt>{topic}</dt><dd>{duration(ms)}{prior && <small> · {duration(priorTopics.get(topic) ?? 0)} previously</small>}</dd>
        </div>)}</dl> : <p className="empty">No topics recorded for this period.</p>}
        {data.records.size > 0 && <div className="flex-form">
          <label>Video<select value={videoId} onChange={event => setVideoId(event.target.value)}><option value="">Choose a video</option>
            {[...data.records.values()].map(video => <option key={video.videoId} value={video.videoId}>{video.title || video.videoId}</option>)}</select></label>
          {videoId && data.records.has(videoId) && <label>Video category<select value={data.records.get(videoId)?.categorySource === 'rule' ? '' : data.records.get(videoId)?.category}
            onChange={event => void setVideoCategory(videoId, event.target.value || null).catch(reason => setError(errorText(reason)))}>
            <option value="">Automatic ({data.records.get(videoId)?.category})</option>{categories.map(topic => <option key={topic}>{topic}</option>)}</select></label>}
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
      {pro ? <RuleEditor /> : <UpgradePrompt action="Create persistent topic rules and classify selected videos with your own API key." />}
    </>}
    {profile && <ChannelProfile channel={profile} data={data} onClose={() => setSelected('')} />}
    {pro && aiOpen && <AiClassifier data={data} onClose={() => setAiOpen(false)} />}
  </>;
}
