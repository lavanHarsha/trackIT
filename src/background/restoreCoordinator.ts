import { importTakeout, parseBackup, parseTakeout, readImport, replaceBackup, RESTORED_SETTINGS } from '../db/backup';
import { db } from '../db/schema';
import { getSettings, saveSettings } from '../db/settingsStorage';
import { defaultSettings, type Settings } from '../types/analytics';

export async function finishRestoredSettings() {
  const pending = await db.privateState.get(RESTORED_SETTINGS);
  if (!pending) return;
  const current = await getSettings();
  const preferences = pending.value as Partial<Settings>;
  await saveSettings({ ...defaultSettings, ...current, ...preferences, paused: true });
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
    await saveSettings(paused);
    await replaceBackup(data);
    await finishRestoredSettings();
    return { imported: data.viewingSegments.length };
  } finally {
    await db.restoreQueue.delete(jobId);
  }
}
