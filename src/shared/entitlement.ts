export const LICENSE_CACHE_KEY = 'licenseStatus';
export const FREE_HISTORY_DAYS = 30;
export const DAY_MS = 86_400_000;
export const VALIDATION_PERIOD = 7 * DAY_MS;
export const OFFLINE_GRACE = 14 * DAY_MS;

export type LicenseStatus = {
  status: 'granted' | 'revoked' | 'disabled' | 'expired' | 'pending';
  scope?: string;
  nextAttemptAt?: number;
  activationId: string | null;
  lastValidatedAt: number;
  lastAttemptAt: number;
  expiresAt: number | null;
  displayKey: string;
};

export function hasPro(state: LicenseStatus | null | undefined, now = Date.now()): boolean {
  return Boolean(state?.status === 'granted' && state.lastValidatedAt > 0 && now >= state.lastValidatedAt
    && now - state.lastValidatedAt <= OFFLINE_GRACE && (state.expiresAt === null || now < state.expiresAt));
}

export function validationDue(state: LicenseStatus, now: number): boolean {
  return now >= (state.nextAttemptAt ?? 0) && (state.status === 'pending' || state.status === 'granted' && now - state.lastValidatedAt >= VALIDATION_PERIOD)
    && now - state.lastAttemptAt >= 12 * 3_600_000;
}
