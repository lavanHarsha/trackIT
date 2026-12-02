import { useState, type FormEvent } from 'react';
import { hasPro, OFFLINE_GRACE, type LicenseStatus } from '../../shared/entitlement';
import { errorText } from '../../shared/formatters';
import { polarCheckout, polarConfig } from '../../shared/polarSettings';
import { request, type WorkerRequest } from '../../shared/protocol';

export function LicenseSettings({ license }: { license: LicenseStatus | null }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pro = hasPro(license);

  async function perform(command: WorkerRequest, feedback: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await request<LicenseStatus | null>(command);
      setKey(''); setConfirm(false);
      setMessage(command.type === 'license-validate' && !hasPro(result) ? 'Polar did not grant Pro access.' : feedback);
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }

  function activate(event: FormEvent) {
    event.preventDefault();
    if (!polarConfig) return;
    void perform({ type: 'license-activate', key }, 'License activated.');
  }

  return <section className="card panel-section" id="license">
    <header className="section-head"><h2>Pro license</h2><span className="chip">{pro ? 'Pro active' : 'Free'}</span></header>
    <p className="empty">A $24 lifetime license unlocks extended history, unlimited notes, learning collections, custom topic rules, focus controls, and Wrapped PNG export.</p>
    {polarCheckout && !pro && <a className="button primary align-start" href={polarCheckout} target="_blank" rel="noreferrer">Open Polar checkout ↗</a>}
    {license ? <>
      <dl className="metric-list">
        <div><dt>License</dt><dd>{license.displayKey}</dd></div><div><dt>Last validated</dt><dd>{license.lastValidatedAt ? new Date(license.lastValidatedAt).toLocaleDateString() : 'Pending'}</dd></div>
        <div><dt>Offline access through</dt><dd>{license.lastValidatedAt ? new Date(Math.min(license.expiresAt ?? Infinity, license.lastValidatedAt + OFFLINE_GRACE)).toLocaleDateString() : '—'}</dd></div>
        <div><dt>Status</dt><dd>{license.status === 'granted' && !pro ? 'Validation required' : license.status}</dd></div>
      </dl>
      <div className="action-row">
        <button className="button secondary" disabled={busy} onClick={() => void perform({ type: 'license-validate' }, 'License status refreshed.')}>Validate now</button>
        {confirm ? <><button className="button danger" disabled={busy} onClick={() => void perform({ type: 'license-deactivate' }, 'Device deactivated.')}>Confirm deactivation</button>
          <button className="button secondary" onClick={() => setConfirm(false)}>Cancel</button></> :
          <button className="button secondary" disabled={busy} onClick={() => setConfirm(true)}>Deactivate this device</button>}
      </div>
    </> : polarConfig ? <form className="flex-form" onSubmit={activate}>
      <label>Polar license key<input value={key} required maxLength={512} type="password" autoComplete="off" onChange={event => setKey(event.target.value)} /></label>
      <button className="button primary" disabled={busy || !key.trim()}>Activate license</button>
    </form> : <p className="empty">Pro activation becomes available when the publisher configures Polar for this build.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="success" role="status">{message}</p>}
  </section>;
}
