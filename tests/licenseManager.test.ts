import { describe, expect, it, vi } from 'vitest';
import { createLicenseManager, type LicenseCommit } from '../src/background/licenseManager';
import { polarClient, retryTime } from '../src/background/polarClient';
import { DAY_MS, hasPro, type LicenseStatus } from '../src/shared/entitlement';

const commit: LicenseCommit = apply => apply();
const origin = 'https://api.polar.sh';
const scope = 'test-product-scope';
const config = { origin, organizationId: 'test-org', benefitId: 'test-benefit' };
const key = 'unit-license-input';
const start = Date.UTC(2026, 10, 1);
const valid = { status: 'granted', organization_id: 'test-org', benefit_id: 'test-benefit', activation: { id: 'test-seat' }, expires_at: null };

function harness(fetcher: typeof fetch, devices = true) {
  type Storage = Parameters<typeof createLicenseManager>[1];
  let status: LicenseStatus | null = null;
  let secret: Awaited<ReturnType<Storage['readSecret']>>;
  let retry: Awaited<ReturnType<Storage['readRetry']>>;
  let now = start;
  const storage: Storage = {
    readSecret: async () => secret, saveSecret: async value => { secret = value; }, deleteSecret: async () => { secret = undefined; },
    readStatus: async () => status, saveStatus: async value => { status = value; }, clearStatus: async () => { status = null; },
    readRetry: async () => retry, saveRetry: async value => { retry = value; },
  };
  const manager = createLicenseManager(polarClient({ ...config, deviceActivations: devices }, fetcher), storage, scope, () => now);
  return { ...manager, storage, setTime: (time: number) => { now = time; } };
}

describe('production license handling', () => {
  it('reserves one device, verifies the benefit and device, then releases it', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: 'test-seat' })).mockResolvedValueOnce(Response.json(valid))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const service = harness(fetcher);
    const status = await service.activate(key, commit);
    expect(hasPro(status, start)).toBe(true);
    expect(status.displayKey).toBe('••••nput');
    await service.deactivate(commit);
    expect(fetcher.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual(['activate', 'validate', 'deactivate']);
    expect(await service.storage.readStatus()).toBeNull();
  });

  it('uses validate alone when device activations are off', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...valid, activation: null, limit_activations: null }));
    const service = harness(fetcher, false);
    const status = await service.activate(key, commit);
    expect(status.activationId).toBeNull();
    expect(String(fetcher.mock.calls[0]?.[0])).toMatch(/\/validate$/);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).not.toHaveProperty('activation_id');
    await service.deactivate(commit);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('revokes cached access when Polar confirms another benefit', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: 'test-seat' })).mockResolvedValueOnce(Response.json(valid))
      .mockResolvedValueOnce(Response.json({ ...valid, benefit_id: 'other-benefit' }));
    const service = harness(fetcher);
    await service.activate(key, commit);
    service.setTime(start + 7 * DAY_MS);
    expect(await service.validate(commit)).toMatchObject({ status: 'revoked' });
  });

  it('honors revocation and can regain access after Polar restores the benefit', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: 'test-seat' }))
      .mockResolvedValueOnce(Response.json(valid))
      .mockResolvedValueOnce(Response.json({ ...valid, status: 'revoked' }))
      .mockResolvedValueOnce(Response.json(valid));
    const service = harness(fetcher);
    await service.activate(key, commit);
    service.setTime(start + 7 * DAY_MS);
    expect(await service.validate(commit)).toMatchObject({ status: 'revoked' });
    service.setTime(start + 14 * DAY_MS);
    expect(hasPro(await service.validate(commit), start + 14 * DAY_MS)).toBe(true);
    expect(fetcher.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual(['activate', 'validate', 'validate', 'validate']);
  });

  it('honors 429 cooldown without extending the validation or offline window', async () => {
    const limited = new Response(null, { status: 429, headers: { 'Retry-After': '7200' } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: 'test-seat' }))
      .mockResolvedValueOnce(Response.json(valid)).mockResolvedValueOnce(limited).mockRejectedValue(new TypeError('offline'));
    const service = harness(fetcher);
    await service.activate(key, commit);
    const retry = start + 7 * DAY_MS;
    service.setTime(retry);
    await service.validate(commit);
    const status = await service.storage.readStatus();
    expect(status?.nextAttemptAt).toBe(retry + 7_200_000);
    expect(status?.lastValidatedAt).toBe(start);
    await expect(service.validate(commit, true)).rejects.toThrow('rate-limiting');
    expect(fetcher).toHaveBeenCalledTimes(3);
    service.setTime(start + 14 * DAY_MS + 1);
    expect(hasPro(await service.validate(commit), start + 14 * DAY_MS + 1)).toBe(false);
    expect(retryTime(undefined, start)).toBe(start + 900_000);
    expect(retryTime(new Date(start + 600_000).toUTCString(), start)).toBe(start + 600_000);
  });

  it('keeps a reserved device when the first validation is rate-limited and retries validation without a second reservation', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: 'test-seat' }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(Response.json(valid));
    const service = harness(fetcher);
    await expect(service.activate(key, commit)).rejects.toThrow('rate-limiting');
    await expect(service.activate(key, commit)).rejects.toThrow('Try again after');
    service.setTime(start + 2_000);
    expect(await service.activate(key, commit)).toMatchObject({ status: 'granted', scope });
    expect(fetcher.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual(['activate', 'validate', 'validate']);
  });
});
