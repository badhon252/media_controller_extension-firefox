// src/background.js — trigger plumbing only. No DOM knowledge.
// Registers context menu, relays menu clicks + keyboard command to the active tab.

(function () {
  const MENU_ID = 'mediascope-open';

  browser.runtime.onInstalled.addListener(() => {
    browser.menus.create({
      id: MENU_ID,
      title: 'Open in MediaScope (fullscreen)',
      contexts: ['image', 'video'],
    });
  });

  // R1(a): right-click on image/video -> send open with the element id.
  browser.menus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID || !tab?.id) return;
    browser.tabs.sendMessage(tab.id, {
      type: 'mediascope-open',
      targetElementId: info.targetElementId,
    }).catch(() => { /* tab may have no content script (about: page) — ignore */ });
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
})();
