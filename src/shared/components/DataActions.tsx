import { useState } from 'react';
import { ArrowDownToLine, Trash2 } from 'lucide-react';
import { exportCsv, exportJson } from '../exportData';
import { errorText } from '../formatters';
import { polarConfig } from '../polarSettings';
import { request } from '../protocol';

export function DataActions({ csv = false }: { csv?: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function execute(run: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await run(); setConfirm(false); setNotice(message); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }

  return <div className="data-actions">
    <div className="action-row">
      <button className="button secondary" disabled={busy} onClick={() => void execute(exportJson, 'JSON export started.')}><ArrowDownToLine size={16} /> Export Data</button>
      {csv && <button className="button secondary" disabled={busy} onClick={() => void execute(exportCsv, 'CSV export started.')}><ArrowDownToLine size={16} /> Export CSV</button>}
      {!confirm && <button className="button danger" disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={16} /> Delete All Data</button>}
    </div>
    {confirm && <div className="confirm" role="group" aria-label="Confirm clearing local data">
      <strong>Permanently delete all local data?</strong>
      <p className="empty">This clears viewing history, notes, preferences, and any local license.{polarConfig ? ' Deactivate the license first if you want to release its Polar device slot.' : ''}</p>
      <div className="action-row">
        <button className="button danger" disabled={busy} onClick={() => void execute(() => request({ type: 'wipe-data' }), 'Local data deleted.')}>Confirm deletion</button>
        <button className="button secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
      </div>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="success" role="status">{notice}</p>}
  </div>;
}
