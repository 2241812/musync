(() => {
  'use strict';

  let monitor = null;
  let videoFound = false;

  function findVideo() {
    return document.querySelector('video');
  }

  function getPlayerState(v) {
    if (!v || v.readyState === 0) return -1;
    if (v.ended) return 0;
    if (!v.paused) return 1;
    return 2;
  }

  function sendState() {
    const v = findVideo();
    if (!v) return;
    chrome.runtime.sendMessage({
      type: 'player-state',
      state: {
        playing: !v.paused,
        playerState: getPlayerState(v),
        currentTime: v.currentTime || 0,
        duration: v.duration || 0
      }
    });
  }

  function startMonitor() {
    if (monitor) return;
    monitor = setInterval(sendState, 1000);
  }

  function setupVideoListeners(v) {
    v.addEventListener('error', () => {
      chrome.runtime.sendMessage({ type: 'player-error', message: 'Video error: ' + (v.error ? v.error.code : 'unknown') });
    });
    v.addEventListener('play', sendState);
    v.addEventListener('pause', sendState);
    v.addEventListener('ended', sendState);
  }

  function tryPlay() {
    const v = findVideo();
    if (!v) return;
    v.muted = true;
    if (v.readyState >= 2) {
      v.play().catch(() => {});
    } else {
      v.addEventListener('canplay', () => v.play().catch(() => {}), { once: true });
    }
  }

  function init() {
    const v = findVideo();
    if (v) {
      videoFound = true;
      setupVideoListeners(v);
      startMonitor();
      chrome.runtime.sendMessage({ type: 'player-ready' });
      tryPlay();
      return;
    }
    const obs = new MutationObserver(() => {
      if (findVideo()) {
        videoFound = true;
        setupVideoListeners(findVideo());
        obs.disconnect();
        startMonitor();
        chrome.runtime.sendMessage({ type: 'player-ready' });
        tryPlay();
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => {
      obs.disconnect();
      if (!videoFound) {
        chrome.runtime.sendMessage({ type: 'player-ready' });
      }
    }, 10000);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type !== 'player-command') return;
    const v = findVideo();
    if (!v) { sendResponse({ ok: false }); return; }
    const cmd = msg.command;
    switch (cmd.action) {
      case 'play':
        v.muted = false;
        v.play().catch(() => {});
        break;
      case 'pause':
        v.pause();
        break;
      case 'seek':
        v.currentTime = cmd.time;
        break;
      case 'volume':
        v.muted = false;
        v.volume = Math.max(0, Math.min(1, cmd.volume / 100));
        break;
      case 'rate':
        v.playbackRate = cmd.rate || 1;
        break;
    }
    sendResponse({ ok: true });
    return true;
  });

  init();
})();
