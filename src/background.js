// src/background.js — trigger plumbing only. No DOM knowledge.
// Registers context menu, relays menu clicks + keyboard command to the active tab.

(function () {
  const MENU_ID = 'mediascope-open';
  const MENU_MD = 'mediascope-save-md';

  // Register menus at script load time (not inside onInstalled).
  // Temporary add-ons reload the background script but don't re-fire onInstalled,
  // so menus must be created here to survive reload.
  browser.menus.removeAll().then(() => {
    browser.menus.create({
      id: MENU_ID,
      title: 'Open in MediaScope (fullscreen)',
      contexts: ['image', 'video'],
    });
    browser.menus.create({
      id: MENU_MD,
      title: 'Save page as Markdown',
      contexts: ['page'],
    });
  });

  // R1(a): right-click on image/video -> send open with the element id.
  browser.menus.onClicked.addListener((info, tab) => {
    if (!tab?.id) return;
    if (info.menuItemId === MENU_ID) {
      browser.tabs.sendMessage(tab.id, {
        type: 'mediascope-open',
        targetElementId: info.targetElementId,
      }).catch(() => {});
    } else if (info.menuItemId === MENU_MD) {
      browser.tabs.sendMessage(tab.id, { type: 'mediascope-save-md', url: info.pageUrl, title: tab.title })
        .catch(() => {});
    }
  });

  // R1(b): Alt+F -> send open-hovered to the active tab.
  browser.commands.onCommand.addListener((cmd) => {
    if (cmd !== 'open-fullscreen') return;
    browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs[0];
      if (!tab?.id) return;
      browser.tabs.sendMessage(tab.id, { type: 'mediascope-open-hovered' })
        .catch(() => { /* ignore pages without a content script */ });
    });
  });

  // Handle markdown download requests from content scripts (downloads API = background only).
  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'mediascope-download-md') {
      browser.downloads.download({
        url: msg.url,
        filename: msg.filename,
        saveAs: true,
        conflictAction: 'uniquify',
      }).catch((e) => console.error('MediaScope: download failed', e));
    }
  });
})();
