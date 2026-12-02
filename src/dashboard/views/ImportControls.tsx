import { useState } from 'react';
import { FileUp } from 'lucide-react';
import { parseBackup, parseTakeout, readImport } from '../../db/backup';
import { db } from '../../db/schema';
import { request } from '../../shared/protocol';
import { errorText } from '../../shared/formatters';

type Format = 'backup' | 'takeout';
export function ImportControls() {
  const [format, setFormat] = useState<Format>('backup');
  const [selected, setSelected] = useState<{ file: File; format: Format; detail: string }>();
  const [input, setInput] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function preview(file: File | undefined) {
    setSelected(undefined); setError(''); setNotice('');
    if (!file) return;
    setBusy(true);
    try {
      const raw = await readImport(file);
      if (format === 'takeout') setSelected({ file, format, detail: parseTakeout(raw).length + ' viewing entries' });
      else {
        const data = parseBackup(raw);
        setSelected({ file, format, detail: data.viewingSegments.length + ' activity segments · ' + data.notes.length + ' notes' });
      }
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }

  async function restore() {
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    const jobId = crypto.randomUUID();
    try {
      await db.restoreQueue.add({ jobId, file: selected.file, createdTs: Date.now() });
      const result = await request<{ imported: number }>({ type: 'restore-import', jobId, format: selected.format });
      setNotice(selected.format === 'backup' ? 'Backup restored. Tracking is paused.' : result.imported + ' new Takeout events imported.');
      setSelected(undefined); setInput(value => value + 1);
    } catch (reason) {
      await db.restoreQueue.delete(jobId).catch(() => {});
      setError(errorText(reason));
    } finally { setBusy(false); }
  }

  return <section className="card panel-section">
    <h2><FileUp size={18} /> Import data</h2>
    <p className="empty">Restore a trackIT JSON backup or add viewing dates from Google Takeout’s watch-history.json file. Imported Takeout entries have no measured watch time.</p>
    <div className="flex-form">
      <label>Import format<select value={format} disabled={busy} onChange={event => {
        setFormat(event.target.value as Format); setSelected(undefined); setInput(value => value + 1); setError(''); setNotice('');
      }}><option value="backup">trackIT backup</option><option value="takeout">Google Takeout watch history</option></select></label>
      <label>Choose JSON file<input key={input} type="file" accept=".json,application/json" disabled={busy} onChange={event => void preview(event.target.files?.[0])} /></label>
    </div>
    {selected && <div className="confirm" role="group" aria-label="Confirm import">
      <strong>{selected.file.name} · {selected.detail}</strong>
      <p className="empty">{selected.format === 'backup' ? 'Restoring replaces viewing history, notes, collections, and preferences on this device. Tracking will pause.' : 'Takeout viewing entries are added to your library. Existing entries are skipped.'}</p>
      <div className="action-row">
        <button className="button primary" disabled={busy} onClick={() => void restore()}>{selected.format === 'backup' ? 'Replace from backup' : 'Import Takeout'}</button>
        <button className="button secondary" disabled={busy} onClick={() => { setSelected(undefined); setInput(value => value + 1); }}>Cancel</button>
      </div>
    </div>}
    {busy && <p role="status" className="empty">Processing file…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="success">{notice}</p>}
  </section>;
}
