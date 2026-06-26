// src/background.js — trigger plumbing only. No DOM knowledge.
// Registers context menu, relays menu clicks + keyboard command to the active tab.

(function () {
  const MENU_ID = 'mediascope-open';
  const MENU_MD = 'mediascope-save-md';

  // Register menus. Firefox MV3 background scripts are non-persistent: they may be
  // suspended and resumed, and there's a known bug where context menus can disappear
  // (https://discourse.mozilla.org/t/missing-context-menus-mv3/133132).
  // Defense: register in BOTH onInstalled AND onStartup AND at top-level script load.
  // browser.menus.create() with an existing ID updates the item (no error), so
  // calling it multiple times is safe and idempotent.
  function registerMenus() {
    browser.menus.create({
      id: MENU_ID,
      title: 'Open in MediaScope (fullscreen)',
      contexts: ['image', 'video'],
    });
    browser.menus.create({
      id: MENU_MD,
      title: 'Save page as Markdown',
      contexts: ['all'],
    });
  }

  registerMenus();                                  // runs on every background start
  browser.runtime.onInstalled.addListener(registerMenus);  // runs on install/upgrade
  browser.runtime.onStartup.addListener(registerMenus);    // runs on browser launch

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
  // Firefox's downloads API silently fails on data: URLs, so we build a Blob object URL here.
  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'mediascope-download-md') {
      try {
        const blob = new Blob([msg.text], { type: 'text/markdown;charset=utf-8' });
        const objectUrl = URL.createObjectURL(blob);
        browser.downloads.download({
          url: objectUrl,
          filename: msg.filename,
          saveAs: true,
          conflictAction: 'uniquify',
        }).then((id) => {
          // Revoke after the download completes.
          browser.downloads.onChanged.addListener(function onChanged(delta) {
            if (delta.id === id && delta.state?.current === 'complete') {
              URL.revokeObjectURL(objectUrl);
              browser.downloads.onChanged.removeListener(onChanged);
            }
          });
        }).catch((e) => console.error('MediaScope: download failed', e));
      } catch (e) {
        console.error('MediaScope: download setup failed', e);
      }
    }
  });
})();
