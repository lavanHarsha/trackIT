import { isYouTube } from './foregroundLease';

export const livePage = 'src/sidepanel/index.html';

export function openLivePanel(windowId: number): Promise<unknown> {
  async function openTab() {
    const [tab] = await chrome.tabs.query({ windowId, active: true });
    const tabId = tab?.id !== undefined && isYouTube(tab.url) ? tab.id : -1;
    return chrome.tabs.create({ windowId, url: chrome.runtime.getURL(livePage) + '?tabId=' + tabId });
  }

  // Chromium requires this call to run directly in the user gesture.
  return typeof chrome.sidePanel?.open === 'function' ? chrome.sidePanel.open({ windowId }).catch(openTab) : openTab();
}
