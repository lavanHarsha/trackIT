import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { ChartNoAxesColumn, CircleCheck, Clock3, ListVideo } from 'lucide-react';
import { getLearningSnapshot } from '../../db/learningRepository';
import { addCollectionVideo, changeCollection, createCollection, markdownNotes, youtubeUrl } from '../../db/knowledgeRepository';
import { db, type StoredVideo } from '../../db/schema';
import { download } from '../../shared/exportData';
import { UpgradePrompt } from '../../shared/components/UpgradePrompt';
import { Modal } from '../../shared/components/Modal';
import { duration, errorText, timecode } from '../../shared/formatters';
import { request } from '../../shared/protocol';
import type { Settings } from '../../types/analytics';
import type { LearningCollection } from '../../types/telemetry';
import type { DateRange } from '../dateRanges';
import { Trend } from './OverviewView';

function CollectionEditor({ collection, catalog, pro, onClose }: { collection: LearningCollection; catalog: StoredVideo[]; pro: boolean; onClose: () => void }) {
  const [source, setSource] = useState('');
  const [url, setUrl] = useState('');
  const [name, setName] = useState(collection.title);
  const [description, setDescription] = useState(collection.description);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const items = new Map(catalog.map(item => [item.videoId, item]));
  const ids = new Set(collection.videoIds);
  async function run(work: () => Promise<unknown>) {
    setError('');
    try { await work(); }
    catch (reason) { setError(errorText(reason)); }
  }
  function move(id: string, direction: number) {
    return changeCollection(collection.collectionId, record => {
      const index = record.videoIds.indexOf(id);
      const changed = record.videoIds.slice();
      const target = changed[index + direction];
      if (index < 0 || !target) return;
      changed[index + direction] = id;
      changed[index] = target;
      record.videoIds = changed;
    });
  }
  async function exportCollection() {
    const notes = (await Promise.all(collection.videoIds.map(id => db.notes.where('videoId').equals(id).toArray()))).flat();
    const rows = collection.videoIds.flatMap(id => {
      const video = items.get(id);
      return video ? [{ video, notes: notes.filter(note => note.videoId === id).sort((a, b) => a.timestampSec - b.timestampSec) }] : [];
    });
    download(markdownNotes(rows, collection.title), 'text/markdown', 'md');
  }
  return <Modal title={collection.title} onClose={onClose}>
    <form className="flex-form" onSubmit={event => { event.preventDefault(); if (name.trim()) void run(() => changeCollection(collection.collectionId, item => {
      item.title = name.trim(); item.description = description.trim();
    })); }}>
      <label>Name<input value={name} maxLength={100} required onChange={event => setName(event.target.value)} /></label>
      <label>Description<input value={description} maxLength={300} onChange={event => setDescription(event.target.value)} /></label>
      <button className="button secondary">Save details</button>
    </form>
    {collection.playlistId && <a href={'https://www.youtube.com/playlist?list=' + encodeURIComponent(collection.playlistId)} target="_blank" rel="noreferrer">Open linked playlist ↗</a>}
    <form className="flex-form" onSubmit={event => { event.preventDefault(); void run(async () => {
      await addCollectionVideo(collection.collectionId, source ? { id: source } : { url });
      setSource(''); setUrl('');
    }); }}>
      <label>Library video<select value={source} onChange={event => { setSource(event.target.value); setUrl(''); }}>
        <option value="">Choose a video</option>{catalog.filter(item => !ids.has(item.videoId)).slice(0, 250).map(item => <option key={item.videoId} value={item.videoId}>{item.title || item.videoId}</option>)}</select></label>
      <label>YouTube link<input type="url" value={url} onChange={event => { setUrl(event.target.value); setSource(''); }} placeholder="https://www.youtube.com/watch?v=…" /></label>
      <button className="button primary" disabled={!source && !url}>Add video</button>
    </form>
    <h3>Lessons in order</h3>
    {collection.videoIds.length === 0 && <p className="empty">Add a video from your library or paste a link.</p>}
    <ol className="list-rows ordered-lessons">{collection.videoIds.map((id, index) => {
      const video = items.get(id);
      const complete = (video?.completionPct ?? 0) >= 85;
      return <li key={id}><div><a href={youtubeUrl(id, video?.lastPositionSec)} target="_blank" rel="noreferrer">{video?.title || id}</a>
        <span className="row-detail">{complete ? 'Completed' : video?.lastPositionSec ? 'Resume at ' + timecode(video.lastPositionSec) : 'To watch'}</span></div>
        <div className="action-row"><button className="chip seek" aria-label={'Move lesson ' + (index + 1) + ' up'} disabled={index === 0} onClick={() => void run(() => move(id, -1))}>↑</button>
          <button className="chip seek" aria-label={'Move lesson ' + (index + 1) + ' down'} disabled={index === collection.videoIds.length - 1} onClick={() => void run(() => move(id, 1))}>↓</button>
          <button className="chip seek" onClick={() => void run(() => changeCollection(collection.collectionId, item => { item.videoIds = item.videoIds.filter(match => match !== id); }))}>Remove</button></div></li>;
    })}</ol>
    <div className="action-row">
      {pro && <button className="button primary" disabled={!collection.videoIds.length} onClick={() => void run(exportCollection)}>Export Markdown</button>}
      {confirm ? <><button className="button danger" onClick={() => void run(async () => { await db.collections.delete(collection.collectionId); onClose(); })}>Confirm delete collection</button>
        <button className="button secondary" onClick={() => setConfirm(false)}>Cancel</button></> : <button className="button danger" onClick={() => setConfirm(true)}>Delete collection</button>}
    </div>
    {error && <p role="alert" className="error">{error}</p>}
  </Modal>;
}

export function LearningStudioView({ range, earliest, today, settings, pro }: { range: DateRange | null; earliest: number; today: number; settings: Settings; pro: boolean }) {
  const data = useLiveQuery(() => getLearningSnapshot(range, earliest, today), [range?.start, range?.end, today, earliest]);
  const [selected, setSelected] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [playlist, setPlaylist] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function create(event: FormEvent) {
    event.preventDefault();
    setError(''); setBusy(true);
    try { await createCollection(title, description, playlist, pro); setTitle(''); setDescription(''); setPlaylist(''); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }
  if (!data) return <p role="status">Loading learning activity…</p>;
  const collection = data.collections.find(item => item.collectionId === selected);
  const completed = [...data.studied].filter(id => (data.catalog.get(id)?.completionPct ?? 0) >= 85).length;
  return <>
    <section className="card panel-section"><div className="section-head"><h2>Learning mode</h2>
      <label className="check-label"><input type="checkbox" checked={settings.learningMode} onChange={event => void request({ type: 'update-settings', settings: { learningMode: event.target.checked } }).catch(reason => setError(errorText(reason)))} /> Show learning stats</label></div>
      <p className="empty">Educational topics, channels tagged Educational, and collection videos count automatically. Set an individual video's Learning activity in Library to override this.</p>
    </section>
    {settings.learningMode && <>
      <div className="dashboard-metrics">{[
        { icon: Clock3, name: 'Learning time', value: duration(data.watch), detail: 'Selected period' },
        { icon: ChartNoAxesColumn, name: 'Last seven days', value: duration(data.weekly), detail: data.streak + ' consecutive learning days' },
        { icon: CircleCheck, name: 'Completed', value: completed, detail: (data.studied.size - completed) + ' unfinished' },
        { icon: ListVideo, name: 'Top topic', value: data.topics[0]?.[0] ?? '—', detail: duration(data.topics[0]?.[1] ?? 0) + ' watched' },
      ].map(({ icon: Icon, name, value, detail }) => <section className="card dash-metric" key={name}>
        <span className="feature-icon"><Icon size={19} /></span><span>{name}</span><strong>{value}</strong><small>{detail}</small></section>)}</div>
      <div className="dashboard-grid">
        <section className="card panel-section"><h2>Learning over time</h2>{data.days.length ? <Trend points={data.days} /> : <p className="empty">Watch an educational video or mark one as learning in Library to see its progress here.</p>}</section>
        <section className="card panel-section"><h2>Topics studied</h2><dl className="metric-list">{data.topics.map(([topic, ms]) => <div key={topic}><dt>{topic}</dt><dd>{duration(ms)}</dd></div>)}</dl></section>
      </div>
    </>}
    <section className="card panel-section">
      <h2>Learning collections</h2>
      <p className="empty">Linked playlists add videos as you watch them from that playlist on YouTube. You can also add any video yourself.</p>
      {(pro || data.collections.length === 0) && <form onSubmit={event => void create(event)} className="flex-form">
        <label>Name<input value={title} placeholder="Distributed systems" maxLength={100} required onChange={event => setTitle(event.target.value)} /></label>
        <label>Description<input value={description} maxLength={300} onChange={event => setDescription(event.target.value)} /></label>
        <label>Playlist link (optional)<input type="url" value={playlist} onChange={event => setPlaylist(event.target.value)} /></label>
        <button className="button primary" disabled={busy}>Create collection</button>
      </form>}
      {error && <p className="error" role="alert">{error}</p>}
      {!data.collections.length && <p className="empty">Group videos into an ordered course and follow your progress.</p>}
      <div className="comparison-grid">{data.collections.map(item => {
        const count = item.videoIds.filter(id => (data.catalog.get(id)?.completionPct ?? 0) >= 85).length;
        const percent = item.videoIds.length ? 100 * count / item.videoIds.length : 0;
        return <article className="card panel-section" key={item.collectionId}>
          <h3><button className="text-button" onClick={() => setSelected(item.collectionId)}>{item.title}</button></h3>
          {item.description && <p className="empty">{item.description}</p>}
          <progress max={100} value={percent} aria-label={item.title + ' completion'} /><p className="empty">{count} of {item.videoIds.length} complete</p>
        </article>;
      })}</div>
    </section>
    {!pro && <UpgradePrompt action="Create more than one learning collection and export notes in Markdown." />}
    {collection && <CollectionEditor key={collection.collectionId} collection={collection} catalog={data.allVideos} pro={pro} onClose={() => setSelected('')} />}
  </>;
}
