import { db } from '../db/schema';
import { hasPro, LICENSE_CACHE_KEY, validationDue, type LicenseStatus } from '../shared/entitlement';
import { licenseScope, polarConfig } from '../shared/polarSettings';
import { polarClient, PolarError, retryTime, type PolarSecret } from './polarClient';

const secretKey = 'polar-device';
export const licenseAlarm = 'polar-validation';
export const LICENSE_RETRY_KEY = 'licenseRateLimit';
type RecordState = PolarSecret & { scope: string };
type RateLimit = { scope: string; until: number };
export type LicenseCommit = <T>(apply: () => Promise<T>) => Promise<T>;

type LicenseStorage = {
  readSecret: () => Promise<RecordState | undefined>;
  saveSecret: (secret: RecordState) => Promise<unknown>;
  deleteSecret: () => Promise<unknown>;
  readStatus: () => Promise<LicenseStatus | null>;
  saveStatus: (status: LicenseStatus) => Promise<unknown>;
  clearStatus: () => Promise<unknown>;
  readRetry: () => Promise<RateLimit | undefined>;
  saveRetry: (retry: RateLimit) => Promise<unknown>;
};

type Client = ReturnType<typeof polarClient>;
const invalid = (error: unknown) => error instanceof PolarError && [403, 404, 422].includes(error.statusCode);

export function createLicenseManager(client: Client, storage: LicenseStorage, scope: string, clock = Date.now) {
  async function activeCooldown() {
    const retry = await storage.readRetry();
    return retry?.scope === scope && retry.until > clock() ? retry.until : 0;
  }

  async function rememberRateLimit(reason: unknown, commit: LicenseCommit) {
    if (!(reason instanceof PolarError) || reason.statusCode !== 429) return 0;
    const until = retryTime(reason.retryAfter, clock());
    await commit(async () => storage.saveRetry({ scope, until }));
    return until;
  }

  async function validate(commit: LicenseCommit, force = false) {
    const [secret, cache, cooldown] = await Promise.all([storage.readSecret(), storage.readStatus(), activeCooldown()]);
    const now = clock();
    if (cooldown) {
      if (force) throw new Error('Polar is rate-limiting requests until ' + new Date(cooldown).toLocaleString() + '. Your cached access is unchanged.');
      return cache;
    }
    if (secret?.scope !== scope || !force && cache && !validationDue(cache, now)) return cache;
    let checked: LicenseStatus;
    try { checked = await client.validate(secret, now); }
    catch (reason) {
      const nextAttemptAt = await rememberRateLimit(reason, commit);
      if (cache) {
        const fallback = { ...cache, status: invalid(reason) ? 'revoked' as const : cache.status, lastAttemptAt: now, nextAttemptAt };
        await commit(async () => storage.saveStatus(fallback));
        if (force && !invalid(reason)) throw reason;
        return fallback;
      }
      if (force) throw reason;
      return null;
    }
    const status = { ...checked, scope };
    await commit(async () => storage.saveStatus(status));
    return status;
  }

  async function activate(rawKey: string, commit: LicenseCommit) {
    const key = rawKey.trim();
    if (!key || key.length > 512 || /^(?:polar_oat_|polar_pat_)/i.test(key)) throw new Error('Enter a customer license key from the Polar Customer Portal.');
    const cooldown = await activeCooldown();
    if (cooldown) throw new Error('Try again after ' + new Date(cooldown).toLocaleString() + '.');
    const previous = await storage.readSecret();
    const recognized = previous?.scope === scope;
    if (recognized && previous.key !== key && previous.activationId) throw new Error('Deactivate the current device license before replacing it.');
    let secret = recognized && previous.key === key ? previous : undefined;
    try {
      if (!secret) {
        secret = { ...await client.reserve(key), scope };
        const reserved = secret;
        await commit(async () => {
          await storage.clearStatus();
          await storage.saveSecret(reserved);
        }).catch(async reason => {
          await client.deactivate(reserved).catch(() => {});
          throw reason;
        });
      }
      const status = { ...await client.validate(secret, clock()), scope };
      await commit(async () => storage.saveStatus(status));
      if (!hasPro(status, clock())) throw new Error('Polar did not grant access for this license.');
      return status;
    } catch (reason) {
      await rememberRateLimit(reason, commit);
      if (secret && invalid(reason)) {
        const released = await client.deactivate(secret).then(() => true, error => error instanceof PolarError && error.statusCode === 404);
        const cached = await storage.readStatus();
        await commit(async () => {
          if (released) await storage.deleteSecret();
          await (cached && !released ? storage.saveStatus({ ...cached, status: 'revoked' }) : storage.clearStatus());
        });
      }
      throw reason;
    }
  }

  async function deactivate(commit: LicenseCommit) {
    const cooldown = await activeCooldown();
    if (cooldown) throw new Error('Try again after ' + new Date(cooldown).toLocaleString() + '.');
    const secret = await storage.readSecret();
    if (secret?.scope === scope) {
      try { await client.deactivate(secret); }
      catch (reason) {
        await rememberRateLimit(reason, commit);
        if (!(reason instanceof PolarError) || reason.statusCode !== 404) throw reason;
      }
    }
    await commit(async () => {
      await storage.clearStatus();
      await storage.deleteSecret();
    });
    return null;
  }

  return { activate, validate, deactivate };
}

export async function readLicense(): Promise<LicenseStatus | null> {
  const status = (await chrome.storage.local.get(LICENSE_CACHE_KEY))[LICENSE_CACHE_KEY] as LicenseStatus | undefined;
  return licenseScope && status?.scope === licenseScope ? status : null;
}

function manager() {
  if (!polarConfig) throw new Error('This build has no publisher license configuration.');
  return createLicenseManager(polarClient(polarConfig), {
    readSecret: async () => (await db.privateState.get(secretKey))?.value as RecordState | undefined,
    saveSecret: async value => {
      // Persist a locally recognizable pending activation before the next network request.
      await db.privateState.put({ key: secretKey, value });
      const pending: LicenseStatus = {
        scope: value.scope, status: 'pending', activationId: value.activationId,
        lastValidatedAt: 0, lastAttemptAt: 0, expiresAt: null, displayKey: '••••' + value.key.slice(-4),
      };
      await chrome.storage.local.set({ [LICENSE_CACHE_KEY]: pending });
    },
    deleteSecret: () => db.privateState.delete(secretKey),
    readStatus: readLicense,
    saveStatus: status => chrome.storage.local.set({ [LICENSE_CACHE_KEY]: status }),
    clearStatus: () => chrome.storage.local.remove(LICENSE_CACHE_KEY),
    readRetry: async () => (await chrome.storage.local.get(LICENSE_RETRY_KEY))[LICENSE_RETRY_KEY] as RateLimit | undefined,
    saveRetry: retry => chrome.storage.local.set({ [LICENSE_RETRY_KEY]: retry }),
  }, licenseScope);
}

export const activateLicense = (key: string, commit: LicenseCommit) => manager().activate(key, commit);
export const validateLicense = (commit: LicenseCommit, force = false) => polarConfig ? manager().validate(commit, force) : Promise.resolve(null);
export const deactivateLicense = (commit: LicenseCommit) => manager().deactivate(commit);
