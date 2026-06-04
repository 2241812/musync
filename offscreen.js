(() => {
  'use strict';

  let peer = null;
  let connection = null;
  let isHost = false;
  let roomCode = null;
  let queue = [];
  let currentTrackIndex = -1;
  let volume = 80;
  let syncIntervalId = null;
  let playerState = { playing: false, currentTime: 0 };

  const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  function genCode() { let c=''; for(let i=0;i<5;i++) c+=ROOM_CHARS[Math.floor(Math.random()*ROOM_CHARS.length)]; return c; }

  function log(...args) { console.log('[Offscreen]', ...args); }

  function sendToPopup(msg) { chrome.runtime.sendMessage(msg).catch(() => {}); }

  function sendToPeer(msg) { if (connection && connection.open) connection.send(msg); }

  function getRoomState() {
    return { isHost, roomCode, queue, currentTrackIndex, volume,
      isConnected: !!(connection && connection.open),
      playerState };
  }

  // =================== PEERJS ===================

  function createPeer(id) {
    cleanup();
    log('create peer' + (id ? ' as ' + id : ''));
    peer = new Peer(id, {
      debug: 0,
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });

    peer.on('open', (id) => {
      log('peer open: ' + id);
      if (isHost) roomCode = id;
      else connectToHost(roomCode);
      sendToPopup({ type: 'room-state', state: getRoomState() });
    });

    peer.on('connection', (conn) => {
      log('incoming: ' + conn.peer);
      connection = conn;
      setupDataChannel(conn);
    });

    peer.on('error', (err) => {
      log('peer err: ' + err.type + ' ' + err.message);
      if (err.type === 'unavailable-id') {
        sendToPopup({ type: 'room-state', state: getRoomState(), error: 'Room code taken' });
      } else if (err.type === 'peer-unavailable') {
        sendToPopup({ type: 'room-state', state: getRoomState(), error: 'Room not found' });
      }
    });

    peer.on('disconnected', () => {
      log('peer disconnected from broker');
      if (peer && !peer.destroyed) setTimeout(() => { if (peer && peer.disconnected) peer.reconnect(); }, 3000);
    });

    return peer;
  }

  function connectToHost(hostId) {
    log('connecting to ' + hostId);
    const conn = peer.connect(hostId, { reliable: true });
    connection = conn;
    setupDataChannel(conn);
  }

  function setupDataChannel(conn) {
    conn.on('open', () => {
      log('data channel open: ' + conn.peer);
      sendToPopup({ type: 'room-state', state: getRoomState() });
      if (isHost) {
        broadcastState();
        startSyncInterval();
      }
    });

    conn.on('data', (data) => {
      if (!data || !data.type) return;
      switch (data.type) {
        case 'sync':
          handleSync(data);
          break;
        case 'command':
          handleRemoteCommand(data.command, data.args);
          break;
      }
    });

    conn.on('close', () => {
      log('data channel closed');
      connection = null;
      stopSyncInterval();
      sendToPopup({ type: 'room-state', state: getRoomState() });
    });

    conn.on('error', (e) => log('data err: ' + e.message));
  }

  // =================== SYNC ===================

  function broadcastState() {
    if (!isHost || !connection || !connection.open) return;
    sendToPeer({
      type: 'sync',
      playing: playerState.playing,
      currentTime: playerState.currentTime,
      trackIndex: currentTrackIndex,
      queue: queue,
      volume: volume
    });
  }

  function startSyncInterval() {
    stopSyncInterval();
    syncIntervalId = setInterval(broadcastState, 4000);
  }

  function stopSyncInterval() {
    if (syncIntervalId) { clearInterval(syncIntervalId); syncIntervalId = null; }
  }

  function handleSync(data) {
    // Forward to popup for execution
    sendToPopup({ type: 'remote-sync', data });
  }

  function handleRemoteCommand(cmd, args) {
    // Forward to popup for execution
    sendToPopup({ type: 'remote-command', command: cmd, args });
  }

  // =================== CLEANUP ===================

  function cleanup() {
    stopSyncInterval();
    if (connection) { try { connection.close(); } catch(e) {} connection = null; }
    if (peer) { try { peer.destroy(); } catch(e) {} peer = null; }
    isHost = false;
    roomCode = null;
    queue = [];
    currentTrackIndex = -1;
    playerState = { playing: false, currentTime: 0 };
  }

  function leaveRoom() {
    log('leaving room');
    cleanup();
    sendToPopup({ type: 'room-state', state: getRoomState() });
  }

  // =================== MESSAGE HANDLER ===================

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      switch (msg.type) {
        case 'ping-offscreen':
          sendResponse({ ok: true });
          break;

        case 'create-room':
          log('create-room');
          isHost = true;
          roomCode = msg.code || genCode();
          createPeer(roomCode);
          sendResponse({ ok: true, roomCode });
          break;

        case 'join-room':
          log('join-room: ' + msg.code);
          isHost = false;
          roomCode = msg.code;
          createPeer();
          sendResponse({ ok: true });
          break;

        case 'leave-room':
          leaveRoom();
          sendResponse({ ok: true });
          break;

        case 'get-room-state':
          sendResponse({ state: getRoomState() });
          break;

        case 'update-player-state':
          playerState = { playing: msg.playing, currentTime: msg.currentTime };
          sendResponse({ ok: true });
          break;

        case 'update-volume':
          volume = msg.volume;
          if (isHost) broadcastState();
          else sendToPeer({ type: 'command', command: 'volume', args: { volume } });
          sendResponse({ ok: true });
          break;

        case 'add-track':
          queue.push({ id: msg.id, title: msg.title });
          log('added track:', msg.title);
          if (isHost) {
            if (queue.length === 1 && currentTrackIndex === -1) {
              // Will be handled by popup starting playback
            }
            broadcastState();
          } else {
            sendToPeer({ type: 'command', command: 'add-track', args: { id: msg.id } });
          }
          sendToPopup({ type: 'room-state', state: getRoomState() });
          sendResponse({ ok: true });
          break;

        case 'remove-track':
          if (msg.index >= 0 && msg.index < queue.length) {
            queue.splice(msg.index, 1);
            if (msg.index < currentTrackIndex) currentTrackIndex--;
            else if (msg.index === currentTrackIndex) currentTrackIndex = -1;
            if (isHost) broadcastState();
            else sendToPeer({ type: 'command', command: 'remove-track', args: { index: msg.index } });
            sendToPopup({ type: 'room-state', state: getRoomState() });
          }
          sendResponse({ ok: true });
          break;

        case 'move-track':
          if (msg.from >= 0 && msg.from < queue.length && msg.to >= 0 && msg.to < queue.length && msg.from !== msg.to) {
            const [item] = queue.splice(msg.from, 1);
            queue.splice(msg.to, 0, item);
            if (currentTrackIndex === msg.from) currentTrackIndex = msg.to;
            else if (msg.from < currentTrackIndex && msg.to >= currentTrackIndex) currentTrackIndex--;
            else if (msg.from > currentTrackIndex && msg.to <= currentTrackIndex) currentTrackIndex++;
            if (isHost) broadcastState();
            else sendToPeer({ type: 'command', command: 'move-track', args: { from: msg.from, to: msg.to } });
            sendToPopup({ type: 'room-state', state: getRoomState() });
          }
          sendResponse({ ok: true });
          break;

        case 'set-current-track':
          currentTrackIndex = msg.index;
          if (isHost) broadcastState();
          sendToPopup({ type: 'room-state', state: getRoomState() });
          sendResponse({ ok: true });
          break;

        case 'send-command':
          sendToPeer({ type: 'command', command: msg.command, args: msg.args });
          sendResponse({ ok: true });
          break;

        case 'player-state':
          playerState = { playing: msg.state.playing, currentTime: msg.state.currentTime };
          break;
      }
    } catch(e) {
      log('handler error:', e.message);
      sendResponse({ ok: false, error: e.message });
    }
    return true;
  });

  log('offscreen ready');
})();
