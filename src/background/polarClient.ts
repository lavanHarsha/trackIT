import type { LicenseStatus } from '../shared/entitlement';

export type PolarConfig = { origin: string; organizationId: string; benefitId: string; deviceActivations?: boolean };
export type PolarSecret = { key: string; activationId: string | null };
export class PolarError extends Error {
  constructor(readonly statusCode: number, message: string, readonly retryAfter?: string | null) { super(message); }
}

export function retryTime(header: string | null | undefined, now: number): number {
  const raw = header?.trim() ?? '';
  const time = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : raw ? Date.parse(raw) : NaN;
  return Number.isSafeInteger(time) ? Math.max(now + 1000, time) : now + 15 * 60_000;
}

export function polarClient(config: PolarConfig, fetcher: typeof fetch = (url, init) => fetch(url, init)) {
  async function send(operation: 'activate' | 'validate' | 'deactivate', fields: Record<string, string>) {
    const response = await fetcher(config.origin + '/v1/customer-portal/license-keys/' + operation, {
      method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, organization_id: config.organizationId }),
    });
    if (!response.ok) throw new PolarError(response.status,
      response.status === 429 ? 'Polar is rate-limiting requests. Try again after the cooldown.'
        : response.status === 403 ? 'Polar denied this license request. Check the key and device limit.'
          : response.status === 404 ? 'Polar could not find this license or device activation.'
            : response.status === 422 ? 'Polar could not accept this license or activation.'
              : 'Polar returned HTTP ' + response.status + '. Try again later.', response.headers.get('Retry-After'));
    return response.status === 204 ? null : await response.json();
  }

  async function validate(secret: PolarSecret, now: number): Promise<LicenseStatus> {
    const data = await send('validate', {
      key: secret.key, benefit_id: config.benefitId, ...(secret.activationId ? { activation_id: secret.activationId } : {}),
    });
    if (!data || data.organization_id !== config.organizationId || data.benefit_id !== config.benefitId
      || !['granted', 'revoked', 'disabled'].includes(data.status) || (data.status === 'granted' && secret.activationId !== null && data.activation?.id !== secret.activationId)
      || (data.status === 'granted' && secret.activationId === null && data.limit_activations != null)) {
      throw new PolarError(422, 'The license does not match this product or this device.');
    }
    const expiresAt = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : null;
    if ((expiresAt !== null && !Number.isFinite(expiresAt)) || (data.expires_at != null && typeof data.expires_at !== 'string')) {
      throw new PolarError(422, 'Polar returned an invalid expiration date.');
    }
    return {
      status: expiresAt !== null && expiresAt <= now ? 'expired' : data.status,
      activationId: secret.activationId, lastValidatedAt: now, lastAttemptAt: now, expiresAt,
      displayKey: '••••' + secret.key.slice(-4),
    };
  }

  async function deactivate(secret: PolarSecret) {
    if (secret.activationId) await send('deactivate', { key: secret.key, activation_id: secret.activationId });
  }

  async function reserve(key: string): Promise<PolarSecret> {
    if (config.deviceActivations === false) return { key, activationId: null };
    const data = await send('activate', { key, label: 'trackIT for Chrome' });
    if (typeof data?.id !== 'string' || !data.id || data.id.length > 128) throw new Error('Polar did not return a device activation.');
    return { key, activationId: data.id };
  }

  return { reserve, validate, deactivate };
}
