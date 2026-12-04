import { recoverUnfinalizedSegments, saveCheckpoint, saveNote, wipeDatabase } from '../db/repositories';
import { getSettings, saveSettings } from '../db/settingsStorage';
import { db } from '../db/schema';
import { checkFocus } from './focusCoordinator';
import { activateLicense, deactivateLicense, licenseAlarm, LICENSE_RETRY_KEY, readLicense, validateLicense, type LicenseCommit } from './licenseManager';
import { finishRestoredSettings, restoreImport } from './restoreCoordinator';
import { openLivePanel } from '../shared/openLivePanel';
import { isYouTube, nextForegroundLease, type ForegroundLease } from '../shared/foregroundLease';
import { budgetId } from '../engine/budgetEnforcer';
import { hasPro, LICENSE_CACHE_KEY } from '../shared/entitlement';
import { defaultSettings, LEASE_KEY, SETTINGS_KEY } from '../types/analytics';
import { requestPlayer, type Checkpoint, type LiveActivity, type Reply, type WorkerRequest } from '../shared/protocol';

const recoveryAlarm = 'recover-playback';
const ERASURE_KEY = 'localErasurePending';
const LICENSE_EPOCH_KEY = 'licenseDataEpoch';
let work: Promise<unknown> = Promise.resolve();
let focusWork: Promise<unknown> = Promise.resolve();
let licenseWork: Promise<unknown> = Promise.resolve();

async function licenseEpoch() {
  return (await chrome.storage.local.get(LICENSE_EPOCH_KEY))[LICENSE_EPOCH_KEY] as string | undefined;
}

function issueLicense<T>(run: (commit: LicenseCommit) => Promise<T>): Promise<T> {
  const invoked = licenseEpoch();
  const result = licenseWork.then(async () => {
    const generation = await invoked;
    const commit: LicenseCommit = apply => serialize(async () => {
      if ((await licenseEpoch()) !== generation) throw new Error('Local data changed during licensing. Try again.');
      return apply();
    });
    if ((await licenseEpoch()) !== generation) throw new Error('Local data changed during licensing. Try again.');
    return run(commit);
  });
  licenseWork = result.catch(() => {});
  return result;
}

function reportWorkerError(): void {
  if (import.meta.env.DEV) console.warn('A background operation failed.');
}

function serialize<T>(run: () => Promise<T>): Promise<T> {
  const result = work.then(async () => {
    await finishPendingErasure();
    await finishRestoredSettings();
    return run();
  });
  work = result.catch(() => {});
  return result;
}

async function finishPendingErasure(): Promise<void> {
  if (!(await chrome.storage.local.get(ERASURE_KEY))[ERASURE_KEY]) return;
  await wipeDatabase();
  await chrome.storage.local.remove([ERASURE_KEY, LICENSE_CACHE_KEY, LICENSE_RETRY_KEY]);
  await chrome.storage.session.clear();
}

async function refreshLease(): Promise<ForegroundLease> {
  const result = focusWork.then(async () => {
    const settings = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] ?? defaultSettings;
    const [tab] = settings.consent && !settings.paused ? await chrome.tabs.query({ active: true, lastFocusedWindow: true }) : [];
    const window = tab?.windowId === undefined ? null : await chrome.windows.get(tab.windowId).catch(() => null);
    const stored: unknown = (await chrome.storage.local.get(LEASE_KEY))[LEASE_KEY];
    const current = stored && typeof stored === 'object' ? stored as ForegroundLease : undefined;
    const lease = nextForegroundLease(tab, Boolean(window?.focused), current, Date.now());
    if (current !== lease) await chrome.storage.local.set({ [LEASE_KEY]: lease });
    return lease;
  });
  focusWork = result.catch(() => {});
  return result;
}

function pauseSnapshot(tabId: number) {
  const deadline = AbortSignal.timeout(1500);
  return Promise.race([
    requestPlayer<Checkpoint>(tabId, { type: 'pause-capture' }),
    new Promise<undefined>(resolve => deadline.addEventListener('abort', () => resolve(undefined), { once: true })),
  ]);
}

function handle(message: WorkerRequest, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (message.type === 'observer-ready' || message.type === 'observer-focus' || message.type === 'checkpoint' || message.type === 'focus-check') {
    if (sender.tab?.id === undefined || sender.frameId !== 0 || !isYouTube(sender.url)) {
      return Promise.reject(new Error('The sender is outside a YouTube tab.'));
    }
    if (message.type === 'observer-focus') return refreshLease();
    if (message.type === 'observer-ready') {
      const tabId = sender.tab.id;
      return serialize(async () => {
        const [settings, lease] = await Promise.all([getSettings(), refreshLease(), recoverUnfinalizedSegments()]);
        return { settings, tabId, lease };
      });
    }
    if (message.type === 'focus-check') return Promise.all([getSettings(), readLicense()]).then(([settings, license]) => hasPro(license) ? checkFocus(message, settings) : []);
    return serialize(async () => {
      const settings = await getSettings();
      if (settings.consent && !settings.paused && settings.generation === message.generation) {
        await saveCheckpoint(message.segments, message.videos, message.transitions, settings);
      }
      return null;
    });
  }

  if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
    return Promise.reject(new Error('Open an extension page to use this control.'));
  }

  if (message.type === 'get-note') {
    return serialize(async () => {
      const settings = await getSettings();
      if (!settings.consent || settings.paused) throw new Error('Resume tracking to save a timestamp.');
      const activity = await requestPlayer<LiveActivity>(message.tabId, { type: 'live-activity' });
      if (!activity?.video || activity.video.videoId !== message.videoId || activity.generation !== settings.generation) {
        throw new Error('The video changed. Open the video and try again.');
      }
      const now = Date.now();
      await saveNote({
        noteId: crypto.randomUUID(), videoId: message.videoId, timestampSec: activity.position,
        content: message.content.trim(), tags: message.tags, kind: message.kind, createdTs: now, updatedTs: now,
      }, activity.video, db, hasPro(await readLicense()));
    });
  }
  if (message.type === 'remove-note') return serialize(() => db.notes.delete(message.noteId));
  if (message.type === 'license-activate') return issueLicense(commit => activateLicense(message.key, commit));
  if (message.type === 'license-validate') return issueLicense(commit => validateLicense(commit, true));
  if (message.type === 'license-deactivate') return issueLicense(deactivateLicense);
  if (message.type === 'restore-import') return serialize(async () => restoreImport(message.jobId, message.format, await getSettings()));
  if (message.type === 'update-settings') {
    return serialize(async () => {
      const current = await getSettings();
      if (message.settings.budgets && !hasPro(await readLicense())) {
        const previous = new Map(current.budgets.map(budget => [budgetId(budget), JSON.stringify(budget)]));
        const advanced = message.settings.budgets?.some(budget => (budget.period === 'weekly' || budget.goal === 'minimum' || budget.category.startsWith('channel:') || budget.enforcement !== 'progress')
          && previous.get(budgetId(budget)) !== JSON.stringify(budget));
        if (advanced) throw new Error('Activate Pro to use advanced goals and focus controls.');
      }
      if (message.settings.paused === true && !current.paused && current.consent) {
        const tabs = await chrome.tabs.query({ url: 'https://*.youtube.com/*' });
        const captures = await Promise.allSettled(tabs.flatMap(tab => tab.id === undefined ? []
          : [pauseSnapshot(tab.id)]));
        const live = captures.flatMap(result => result.status === 'fulfilled' && result.value
          && result.value.generation === current.generation ? [result.value] : []);
        await saveCheckpoint(live.flatMap(item => item.segments), live.flatMap(item => item.videos),
          live.flatMap(item => item.transitions), current);
      }
      const next = { ...current, ...message.settings };
      if (next.paused !== current.paused || next.consent !== current.consent) next.generation = crypto.randomUUID();
      await saveSettings(next);
      if (next.generation !== current.generation) leaseChanged();
      return next;
    });
  }
  if (message.type === 'wipe-data') {
    return serialize(async () => {
      const reset = { ...defaultSettings, paused: true, generation: crypto.randomUUID() };
      await chrome.storage.local.set({ [SETTINGS_KEY]: reset, [LICENSE_EPOCH_KEY]: crypto.randomUUID(), [ERASURE_KEY]: true });
      await finishPendingErasure();
      leaseChanged();
      return reset;
    });
  }
  return Promise.reject(new Error('Unknown extension request.'));
}

chrome.runtime.onMessage.addListener((message: WorkerRequest, sender, respond: (reply: Reply<unknown>) => void) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') return;
  void handle(message, sender).then(
    value => respond({ ok: true, value }),
    error => respond({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
  return true;
});

function leaseChanged(): void {
  void refreshLease().catch(reportWorkerError);
}

function initialize(): void {
  leaseChanged();
  void serialize(() => recoverUnfinalizedSegments()).catch(reportWorkerError);
  void chrome.alarms.create(recoveryAlarm, { periodInMinutes: 1 });
  void chrome.alarms.create(licenseAlarm, { periodInMinutes: 1440 });
  void serialize(async () => {
    const legacy = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY];
    if (legacy?.budgets?.length) await saveSettings({ ...defaultSettings, ...legacy });
    await db.restoreQueue.where('createdTs').below(Date.now() - 3_600_000).delete();
  }).catch(reportWorkerError);
  void issueLicense(validateLicense).catch(reportWorkerError);
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === licenseAlarm) void issueLicense(validateLicense).catch(reportWorkerError);
  if (alarm.name === recoveryAlarm) void serialize(() => recoverUnfinalizedSegments()).catch(reportWorkerError);
});
chrome.tabs.onActivated.addListener(leaseChanged);
chrome.tabs.onRemoved.addListener(leaseChanged);
chrome.tabs.onReplaced.addListener(leaseChanged);
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (tab.active && (change.url || change.status === 'complete')) leaseChanged();
});
chrome.windows.onFocusChanged.addListener(leaseChanged);
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-live-panel' && tab?.windowId !== undefined) {
    void openLivePanel(tab.windowId).catch(reportWorkerError);
  }
});
