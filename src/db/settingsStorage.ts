import { db, type IntelligenceDatabase } from './schema';
import { defaultSettings, SETTINGS_KEY, type Settings } from '../types/analytics';

export type StoredSettings = Partial<Settings> & { budgetBox?: string; hasBudgets?: boolean };
const budgetLabel = new TextEncoder().encode('trackit-budget-settings-v1');

async function deviceKey(store: IntelligenceDatabase): Promise<CryptoKey> {
  const device = await store.table('archiveKeys').get('profile');
  if (!device) throw new Error('The profile key is unavailable.');
  return device.wrapping;
}

export async function encodeSettings(settings: Settings, store = db): Promise<StoredSettings> {
  const { budgets, ...publicSettings } = settings;
  if (!budgets.length) return publicSettings;
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encoded = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: budgetLabel },
    await deviceKey(store), new TextEncoder().encode(JSON.stringify(budgets)));
  const bytes = new Uint8Array(nonce.length + encoded.byteLength);
  bytes.set(nonce);
  bytes.set(new Uint8Array(encoded), nonce.length);
  return { ...publicSettings, hasBudgets: budgets.some(budget => budget.enabled),
    budgetBox: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) };
}

export async function decodeSettings(stored?: StoredSettings, store = db): Promise<Settings> {
  const { budgetBox, hasBudgets: _hint, ...settings } = stored ?? {};
  if (!budgetBox) return { ...defaultSettings, ...settings };
  const bytes = Uint8Array.from(atob(budgetBox), char => char.charCodeAt(0));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: budgetLabel },
    await deviceKey(store), bytes.subarray(12));
  return { ...defaultSettings, ...settings, budgets: JSON.parse(new TextDecoder().decode(data)) };
}

export async function getSettings() {
  return decodeSettings((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]);
}

export async function saveSettings(settings: Settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: await encodeSettings(settings) });
}
