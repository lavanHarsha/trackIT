import { importTakeout, parseBackup, parseTakeout, readImport, replaceBackup, RESTORED_SETTINGS } from '../db/backup';
import { db } from '../db/schema';
import { defaultSettings, SETTINGS_KEY, type Settings } from '../types/analytics';

export async function finishRestoredSettings() {
  const pending = await db.privateState.get(RESTORED_SETTINGS);
  if (!pending) return;
  const current = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] as Settings;
  const preferences = pending.value as Partial<Settings>;
  await chrome.storage.local.set({
    [SETTINGS_KEY]: { ...defaultSettings, ...current, ...preferences, paused: true },
  });
  await db.privateState.delete(RESTORED_SETTINGS);
}

export async function restoreImport(jobId: string, format: 'backup' | 'takeout', settings: Settings) {
  const job = await db.restoreQueue.get(jobId);
  if (!job) throw new Error('Choose your file again.');
  try {
    const raw = await readImport(job.file);
    if (format === 'takeout') return { imported: await importTakeout(parseTakeout(raw)) };
    const data = parseBackup(raw);
    const paused = { ...settings, paused: true, generation: crypto.randomUUID() };
    await chrome.storage.local.set({ [SETTINGS_KEY]: paused });
    await replaceBackup(data);
    await finishRestoredSettings();
    return { imported: data.viewingSegments.length };
  } finally {
    await db.restoreQueue.delete(jobId);
  }
}
