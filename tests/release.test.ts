import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { polarClient, PolarError } from '../src/background/polarClient';
import { hasPro, DAY_MS, validationDue, type LicenseStatus } from '../src/shared/entitlement';
import { freeHistoryStart, calendarDays } from '../src/dashboard/dateRanges';
import { backupTables, importTakeout, parseBackup, parseTakeout, replaceBackup } from '../src/db/backup';
import { newVideo, saveNote } from '../src/db/repositories';
import { localDay } from '../src/db/rollups';
import { IntelligenceDatabase } from '../src/db/schema';

const previous = new Date(2026, 0, 2).getTime();
const video = newVideo({ videoId: 'dQw4w9WgXcQ', title: 'Example', channelTitle: '', channelId: '', videoType: 'regular', durationSec: 0 });
const license: LicenseStatus = {
  status: 'granted', activationId: 'device', lastValidatedAt: previous, lastAttemptAt: previous, expiresAt: null, displayKey: '••••demo',
};
const config = { origin: 'https://api.polar.sh', organizationId: 'org', benefitId: 'benefit' };
const testKey = 'key-for-testing';
function makeBackup() {
  return Object.fromEntries([['schemaVersion', 1], ['settings', { idleGapMin: 25 }],
    ...backupTables.filter(name => name !== 'importedHistory').map(name => [name, name === 'videos' ? [video] : []])]);
}

describe('license integration', () => {
  it('activates, validates product and activation, then deactivates using the Polar public endpoints', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_input, _init) => new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ id: 'device' }))
      .mockResolvedValueOnce(Response.json({ activation: { id: 'device' }, organization_id: 'org', benefit_id: 'benefit', status: 'granted', expires_at: null }));
    const client = polarClient(config, fetcher);
    const secret = await client.reserve(testKey);
    expect(await client.validate(secret, previous)).toEqual({ ...license, displayKey: '••••ting' });
    await client.deactivate(secret);
    const calls = fetcher.mock.calls.map(([url, init]) => [String(url), JSON.parse(String(init?.body))]);
    expect(calls).toEqual([
      [config.origin + '/v1/customer-portal/license-keys/activate', { key: testKey, label: 'trackIT for Chrome', organization_id: 'org' }],
      [config.origin + '/v1/customer-portal/license-keys/validate', { key: testKey, activation_id: 'device', benefit_id: 'benefit', organization_id: 'org' }],
      [config.origin + '/v1/customer-portal/license-keys/deactivate', { key: testKey, activation_id: 'device', organization_id: 'org' }],
    ]);
  });

  it('rejects another product and handles a missing or expired license', async () => {
    const denied = polarClient(config, async () => new Response(null, { status: 404 }));
    await expect(denied.validate({ key: testKey, activationId: 'device' }, previous)).rejects.toBeInstanceOf(PolarError);
    const mismatch = polarClient(config, async () => Response.json({ organization_id: 'org', benefit_id: 'other' }));
    await expect(mismatch.validate({ key: testKey, activationId: 'device' }, previous)).rejects.toThrow('does not match');
    const expired = polarClient(config, async () => Response.json({ organization_id: 'org', benefit_id: 'benefit', status: 'granted',
      activation: { id: 'device' }, expires_at: new Date(previous - 1).toISOString() }));
    expect((await expired.validate({ key: testKey, activationId: 'device' }, previous)).status).toBe('expired');
  });

  it('checks the seven-day cadence, 14-day offline expiry, revocation and free-history boundary', () => {
    expect(validationDue(license, previous + 7 * DAY_MS - 1)).toBe(false);
    expect(validationDue(license, previous + 7 * DAY_MS)).toBe(true);
    expect(hasPro(license, previous + 14 * DAY_MS)).toBe(true);
    expect(hasPro(license, previous + 14 * DAY_MS + 1)).toBe(false);
    expect(hasPro({ ...license, status: 'revoked' }, previous)).toBe(false);
    expect(hasPro({ ...license, expiresAt: previous + 1 }, previous + 1)).toBe(false);
    expect(calendarDays({ start: freeHistoryStart(previous), end: localDay(previous).end })).toBe(30);
  });
});

describe('restore and imports', () => {
  it('restores v1 records transactionally and aborts a duplicate backup without losing existing data', async () => {
    const store = new IntelligenceDatabase(crypto.randomUUID());
    try {
      const valid = parseBackup(makeBackup());
      expect(valid.importedHistory).toEqual([]);
      await store.privateState.put({ key: 'test-secret', value: 'persist locally' });
      await replaceBackup(valid, store);
      expect(await store.videos.get(video.videoId)).toMatchObject({ title: 'Example' });
      expect(await store.privateState.get('test-secret')).toMatchObject({ value: 'persist locally' });
      await expect(replaceBackup({ ...valid, videos: [video, video] }, store)).rejects.toThrow();
      expect(await store.videos.count()).toBe(1);
      expect(backupTables).not.toContain('privateState');
      expect(() => parseBackup({ ...makeBackup(), notes: [{ noteId: 7 }] })).toThrow('notes');
    } finally { await store.delete(); }
  });

  it('deduplicates Takeout events and keeps imported viewing separate from measured data', async () => {
    const row = { title: 'Watched An Example', titleUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      time: '2026-01-01T12:00:00.000Z', subtitles: [{ name: 'Channel', url: 'https://www.youtube.com/@channel' }] };
    const store = new IntelligenceDatabase(crypto.randomUUID());
    try {
      const parsed = parseTakeout([row, row, { ...row, time: '2026-01-02T12:00:00.000Z' }, { ...row, titleUrl: 'https://youtube.com.evil.test' }]);
      expect(parsed).toHaveLength(2);
      expect(await importTakeout(parsed, store)).toBe(2);
      expect(await importTakeout(parsed, store)).toBe(0);
      expect(await store.viewingSegments.count()).toBe(0);
      expect(await store.dailyRollups.count()).toBe(0);
      expect(await store.videos.get(video.videoId)).toMatchObject({ watchCount: 0, totalWatchMs: 0, title: 'An Example' });
    } finally { await store.delete(); }
  });

  it('allows unlimited Pro notes and keeps the free 25-slot limit', async () => {
    const store = new IntelligenceDatabase(crypto.randomUUID());
    const base = { videoId: video.videoId, timestampSec: 1, content: 'Test note', tags: [], createdTs: previous, updatedTs: previous, kind: 'note' as const };
    try {
      await store.notes.bulkAdd(Array.from({ length: 25 }, (_, index) => ({ ...base, noteId: 'n' + index })));
      await expect(saveNote({ ...base, noteId: 'next' }, video, store)).rejects.toThrow('25 free timestamp slots');
      await saveNote({ ...base, noteId: 'next' }, video, store, true);
      expect(await store.notes.count()).toBe(26);
    } finally { await store.delete(); }
  });
});
