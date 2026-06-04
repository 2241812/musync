let playerTabId = null;
let playerReady = false;
let commandQueue = [];
let latestPlayerState = null;

function bgLog(...args) {
  console.log('[MusicSync BG]', ...args);
  chrome.storage.session.get({ logs: [] }).then((data) => {
    const logs = data.logs;
    logs.push({ ts: Date.now(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') });
    if (logs.length > 500) logs.splice(0, logs.length - 500);
    chrome.storage.session.set({ logs });
  }).catch(() => {});
}

// =================== OFFSCREEN DOCUMENT ===================

async function ensureOffscreen() {
  try {
    const exists = await chrome.offscreen.hasDocument();
    if (!exists) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['DOM_SCRAPING'],
        justification: 'P2P WebRTC connection for music sync'
      });
      bgLog('offscreen created');
    }
  } catch (e) {
    bgLog('offscreen error:', e.message);
  }
}

chrome.runtime.onStartup?.addListener(() => ensureOffscreen());
ensureOffscreen();

// =================== PLAYER TAB MANAGEMENT ===================

function openPlayerTab(videoId, startTime) {
  const url = 'https://www.youtube.com/watch?v=' + videoId + '&autoplay=1' +
    (startTime ? '&t=' + Math.floor(startTime) + 's' : '');
  bgLog('open player tab:', videoId);
  playerReady = false;
  commandQueue = [];
  if (playerTabId !== null) {
    chrome.tabs.get(playerTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        playerTabId = null;
        chrome.tabs.create({ url, active: false }, (t) => { playerTabId = t.id; bgLog('tab created:', t.id); });
      } else {
        chrome.tabs.update(playerTabId, { url, active: false });
      }
    });
  } else {
    chrome.tabs.create({ url, active: false }, (t) => { playerTabId = t.id; bgLog('tab created:', t.id); });
  }
}

function flushQueue() {
  const q = commandQueue.slice();
  commandQueue = [];
  q.forEach((msg) => {
    if (playerTabId) chrome.tabs.sendMessage(playerTabId, msg).catch(() => {});
  });
}

// =================== MESSAGE RELAY ===================

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  try {
    if (msg.type === 'open-player') {
      bgLog('open-player:', msg.videoId, 'start:', msg.startTime);
      openPlayerTab(msg.videoId, msg.startTime);
      sendResponse({ ok: true });
    } else if (msg.type === 'player-command') {
      if (playerReady && playerTabId) chrome.tabs.sendMessage(playerTabId, msg).catch(() => {});
      else if (playerTabId) commandQueue.push(msg);
      sendResponse({ ok: true });
    } else if (msg.type === 'get-state') {
      sendResponse({ playerTabId, playerReady, state: latestPlayerState });
    } else if (msg.type === 'player-ready') {
      bgLog('player ready'); playerReady = true; flushQueue();
      chrome.runtime.sendMessage({ type: 'player-ready' }).catch(() => {});
    } else if (msg.type === 'player-state') {
      latestPlayerState = msg.state;
      chrome.runtime.sendMessage({ type: 'player-state', state: msg.state }).catch(() => {});
    } else if (msg.type === 'player-error') {
      bgLog('player-error:', msg.message);
      chrome.runtime.sendMessage({ type: 'player-error', message: msg.message }).catch(() => {});
    } else if (msg.type === 'dump-logs') {
      chrome.storage.session.get({ logs: [] }).then((data) => { sendResponse({ logs: data.logs }); });
      return true;
    } else if (msg.type === 'clear-logs') {
      chrome.storage.session.set({ logs: [] }).catch(() => {});
      sendResponse({ ok: true });
    }
  } catch (e) { bgLog('handler error:', e.message); }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === playerTabId) {
    bgLog('player tab closed');
    playerTabId = null;
    playerReady = false;
    commandQueue = [];
    latestPlayerState = null;
    chrome.runtime.sendMessage({ type: 'player-closed' }).catch(() => {});
  }
});
