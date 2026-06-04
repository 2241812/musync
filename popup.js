(() => {
  'use strict';

  // =================== LOGGER ===================
  const Log = {
    _out: null, _count: 0, _maxLines: 200,
    init() { this._out = document.getElementById('debug-output'); },
    _log(cls, prefix, args) {
      const msg = Array.from(args).map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
      const line = '[' + new Date().toISOString().slice(11, 23) + '] ' + prefix + ' ' + msg;
      console.log('[MusicSync]', prefix, ...args);
      if (this._out) {
        const el = document.createElement('div');
        el.className = 'log-line log-' + cls;
        el.textContent = line;
        this._out.appendChild(el);
        this._count++;
        if (this._count > this._maxLines) { this._out.removeChild(this._out.firstChild); this._count--; }
        this._out.scrollTop = this._out.scrollHeight;
      }
    },
    info(...args) { this._log('info', 'i', args); },
    success(...args) { this._log('success', 'OK', args); },
    warn(...args) { this._log('warn', '!!', args); },
    error(...args) { this._log('error', 'ERR', args); },
    muted(...args) { this._log('muted', '-', args); },
  };

  function setYTStatus(state, text) {
    const dot = document.getElementById('yt-status-dot');
    const txt = document.getElementById('yt-status-text');
    const dbg = document.getElementById('yt-debug');
    dbg.classList.remove('hidden');
    dot.className = 'yt-status-dot ' + state;
    txt.textContent = 'YouTube: ' + text;
  }

  function formatTime(s) {
    if (!s || isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  // =================== PLAYER (YouTube control via background) ===================
  const player = {
    _ready: false, _time: 0, _duration: 0, _playerState: -1,
    _playStartWall: 0, _playStartPos: 0, _playing: false,
    _listeners: {},

    init() {
      setYTStatus('off', 'Waiting');
      chrome.runtime.onMessage.addListener((msg) => {
        switch (msg.type) {
          case 'player-state': this._handleStateUpdate(msg.state); break;
          case 'player-ready': Log.success('YT player tab ready'); this._ready = true; this._emit('ready'); break;
          case 'player-closed': Log.warn('YT player tab closed'); this._ready = false; this._playing = false; this._playerState = -1; this._time = 0; this._duration = 0; this._playStartWall = 0; break;
          case 'player-error': Log.error('YT player:', msg.message); setYTStatus('error', msg.message); break;
        }
      });

      setInterval(() => this._tick(), 250);
      setInterval(() => this._sendStateToOffscreen(), 2000);

      Log.info('YT tab player init');
      return chrome.runtime.sendMessage({ type: 'get-state' }).then((s) => {
        if (s) {
          if (s.playerTabId) this._ready = s.playerReady;
          if (s.state) this._handleStateUpdate(s.state);
        }
      });
    },

    _tick() {
      document.getElementById('current-time').textContent = formatTime(this._getEstimatedTime());
      document.getElementById('duration').textContent = formatTime(this._duration);
    },

    _sendStateToOffscreen() {
      chrome.runtime.sendMessage({
        type: 'update-player-state',
        playing: this.getPlayerState() === 1,
        currentTime: this._getEstimatedTime()
      }).catch(() => {});
    },

    _handleStateUpdate(state) {
      this._playerState = state.playerState;
      this._playing = state.playing;
      this._duration = state.duration || 0;
      if (state.playing) { this._playStartWall = Date.now(); this._playStartPos = state.currentTime || 0; }
      else { this._time = state.currentTime || 0; this._playStartWall = 0; }
      const names = {'-1':'unstarted','0':'ended','1':'playing','2':'paused','3':'buffering','5':'cued'};
      Log.muted('YT state:', names[state.playerState] || state.playerState, 't:', state.currentTime?.toFixed(1));
      if (state.playerState === 1) setYTStatus('ready', 'Playing');
      else if (state.playerState === 2) setYTStatus('ready', 'Paused');
      else if (state.playerState === 0) setYTStatus('ready', 'Ended');
      else if (state.playerState === 3) setYTStatus('loading', 'Buffering');
      this._emit('stateChange', { state: state.playerState });
    },

    _getEstimatedTime() {
      if (this._playStartWall > 0) return this._playStartPos + (Date.now() - this._playStartWall) / 1000;
      return this._time;
    },

    loadVideoById(vid, start) {
      this._time = start || 0; this._playStartPos = start || 0; this._playStartWall = 0;
      this._playerState = -1; this._playing = false;
      Log.info('Loading video:', vid, start ? 'at '+start+'s' : '');
      setYTStatus('loading', 'Loading');
      chrome.runtime.sendMessage({ type: 'open-player', videoId: vid, startTime: start || 0 });
    },

    playVideo() {
      Log.info('YT: play');
      this._playing = true; this._playStartWall = Date.now(); this._playStartPos = this._time;
      chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'play' } });
      const v = parseInt(document.getElementById('volume-slider').value);
      setTimeout(() => chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'volume', volume: v } }), 500);
    },

    pauseVideo() {
      Log.info('YT: pause');
      this._playing = false; this._time = this._getEstimatedTime(); this._playStartWall = 0;
      chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'pause' } });
    },

    seekTo(t) {
      Log.info('YT: seek to', t.toFixed(1)+'s');
      this._time = t; this._playStartPos = t; this._playStartWall = this._playing ? Date.now() : 0;
      chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'seek', time: t } });
    },

    stopVideo() {
      Log.info('YT: stop');
      this._time = 0; this._playStartWall = 0; this._playStartPos = 0; this._playing = false;
      chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'pause' } });
    },

    setVolume(v) { chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'volume', volume: v } }); },
    setPlaybackRate(r) { Log.info('YT rate:', r); chrome.runtime.sendMessage({ type: 'player-command', command: { action: 'rate', rate: r } }); },
    getCurrentTime() { return this._getEstimatedTime(); },
    getDuration() { return this._duration; },
    getPlayerState() { return this._playing ? 1 : this._playerState; },
    isReady() { return this._ready; },
    on(e, fn) { if (!this._listeners[e]) this._listeners[e] = []; this._listeners[e].push(fn); },
    off(e, fn) { const a = this._listeners[e]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    _emit(e, d) { (this._listeners[e] || []).slice().forEach(fn => fn(d)); },
  };

  // =================== ROOM STATE (shadow of offscreen) ===================
  const state = {
    isHost: false, roomCode: null, isConnected: false,
    queue: [], currentTrackIndex: -1,
  };

  // =================== DOM REFS ===================
  const $ = id => document.getElementById(id);
  const dom = {
    disconnectedView: $('disconnected-view'), connectedView: $('connected-view'),
    createBtn: $('create-room'), joinBtn: $('join-room'), joinInput: $('join-code'),
    errorEl: $('disconnect-error'), roleLabel: $('role-label'), roomCodeDisplay: $('room-code-display'),
    copyBtn: $('copy-code'), leaveBtn: $('leave-room'), npTitle: $('np-title'),
    currentTime: $('current-time'), duration: $('duration'), prevBtn: $('prev-btn'),
    playPauseBtn: $('play-pause-btn'), nextBtn: $('next-btn'), volumeSlider: $('volume-slider'),
    volumeValue: $('volume-value'), ytInput: $('yt-input'), addBtn: $('add-btn'),
    queueList: $('queue-list'), queueCount: $('queue-count'), queueEmpty: $('queue-empty'),
    connStatus: $('connection-status'), debugToggle: $('debug-toggle'), debugPanel: $('debug-panel'),
    debugCopy: $('debug-copy'), debugClear: $('debug-clear'), debugOutput: $('debug-output'),
    videoThumbnail: $('video-thumbnail'), videoSection: $('video-section'), videoToggle: $('video-toggle-btn'),
  };

  // =================== HELPERS ===================
  const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  function genCode() { let c=''; for(let i=0;i<5;i++) c+=ROOM_CHARS[Math.floor(Math.random()*ROOM_CHARS.length)]; return c; }

  function extractVideoId(input) {
    if (!input) return null;
    const s = input.trim();
    if (/^[a-zA-Z0-9_\-]{11}$/.test(s)) { Log.info('Parsed bare ID:', s); return s; }
    for (const r of [/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_\-]{11})/, /[?&]v=([a-zA-Z0-9_\-]{11})/]) {
      const m = s.match(r); if (m) { Log.info('Extracted ID:', m[1]); return m[1]; }
    }
    Log.warn('No ID in:', s); return null;
  }

  async function fetchTitle(vid) {
    try {
      Log.info('Fetch title:', vid);
      const r = await fetch('https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v='+vid+'&format=json');
      if (!r.ok) { Log.warn('oEmbed:', r.status); return 'Video '+vid; }
      const d = await r.json(); Log.info('Title:', d.title); return d.title || 'Video '+vid;
    } catch(e) { Log.error('Title err:', e.message); return 'Video '+vid; }
  }

  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  // =================== OFFSCREEN COMMUNICATION ===================
  async function offscreenSend(msg, retries = 10) {
    for (let i = 0; i < retries; i++) {
      try {
        const resp = await chrome.runtime.sendMessage(msg);
        if (resp !== undefined) return resp;
      } catch (e) {}
      await new Promise(r => setTimeout(r, 300));
    }
    return null;
  }

  // =================== ROOM ===================
  async function handleCreateRoom() {
    Log.info('Creating room...');
    dom.errorEl.classList.add('hidden');
    showConnected();
    dom.roleLabel.textContent = 'Host';
    dom.connStatus.textContent = 'Creating...';
    dom.connStatus.className = 'connecting';
    const resp = await offscreenSend({ type: 'create-room', code: genCode() });
    if (resp && resp.roomCode) {
      dom.roomCodeDisplay.textContent = resp.roomCode;
      state.roomCode = resp.roomCode;
      state.isHost = true;
      dom.connStatus.textContent = 'Waiting for peer...';
    } else {
      Log.error('Create room failed');
      dom.errorEl.textContent = 'Failed to create room';
      dom.errorEl.classList.remove('hidden');
    }
  }

  async function handleJoinRoom() {
    const code = dom.joinInput.value.trim().toUpperCase();
    if (!code || code.length < 4) {
      dom.errorEl.textContent = 'Enter a valid room code';
      dom.errorEl.classList.remove('hidden');
      return;
    }
    Log.info('Joining ' + code);
    dom.errorEl.classList.add('hidden');
    showConnected();
    dom.roleLabel.textContent = 'Guest';
    dom.roomCodeDisplay.textContent = code;
    dom.connStatus.textContent = 'Connecting...';
    dom.connStatus.className = 'connecting';
    const resp = await offscreenSend({ type: 'join-room', code });
    if (!resp) { Log.error('Join room failed'); dom.connStatus.textContent = 'Failed'; dom.connStatus.className = 'disconnected'; }
  }

  function leaveRoom() {
    Log.info('Leaving room');
    offscreenSend({ type: 'leave-room' });
    state.queue = []; state.currentTrackIndex = -1; state.isHost = false; state.roomCode = null; state.isConnected = false;
    dom.connStatus.textContent = 'Disconnected';
    dom.connStatus.className = 'disconnected';
    renderQueue();
    showDisconnected();
  }

  function handleLeave() { leaveRoom(); }

  async function handleCopyCode() {
    if (!state.roomCode) return;
    try {
      await navigator.clipboard.writeText(state.roomCode);
      dom.copyBtn.textContent = 'Copied!';
      setTimeout(() => { dom.copyBtn.textContent = 'Copy'; }, 2000);
    } catch (e) { Log.error('Copy failed: ' + e.message); }
  }

  // =================== QUEUE ===================
  function renderQueue() {
    const list = dom.queueList, empty = dom.queueEmpty, count = dom.queueCount;
    if (state.queue.length === 0) {
      list.innerHTML = ''; count.textContent = '0'; empty.classList.remove('hidden'); return;
    }
    empty.classList.add('hidden');
    count.textContent = state.queue.length;
    let html = '';
    state.queue.forEach((item, i) => {
      const active = i === state.currentTrackIndex ? ' active' : '';
      html += '<li class="queue-item' + active + '" draggable="true" data-index="' + i + '">';
      html += '<span class="queue-idx">' + (i + 1) + '</span>';
      html += '<div class="queue-info"><div class="queue-title">' + escapeHtml(item.title || ('Video ' + item.id)) + '</div>';
      html += '<div class="queue-meta">' + item.id + '</div></div>';
      html += '<div class="queue-actions">';
      if (i !== state.currentTrackIndex) html += '<button class="queue-play" data-action="play" title="Play now">\u25B6</button>';
      html += '<button class="queue-remove" data-action="remove" title="Remove">\u2715</button>';
      html += '</div></li>';
    });
    list.innerHTML = html;

    list.querySelectorAll('.queue-item').forEach((li) => {
      const idx = parseInt(li.dataset.index);
      li.addEventListener('dragstart', (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', idx); li.classList.add('dragging'); });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      li.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; });
      li.addEventListener('drop', (e) => { e.preventDefault(); const from = parseInt(e.dataTransfer.getData('text/plain')); if (!isNaN(from) && from !== idx) moveTrack(from, idx); });
    });
    list.querySelectorAll('[data-action="play"]').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); const li = btn.closest('.queue-item'); playTrack(parseInt(li.dataset.index)); });
    });
    list.querySelectorAll('[data-action="remove"]').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); const li = btn.closest('.queue-item'); removeTrack(parseInt(li.dataset.index)); });
    });
  }

  async function addTrack(url) {
    const id = extractVideoId(url);
    if (!id) { Log.warn('Invalid:', url); return; }
    if (state.queue.some(t => t.id === id)) { Log.warn('Duplicate:', id); return; }
    const title = await fetchTitle(id);
    state.queue.push({ id, title });
    Log.info('Added to queue:', title);
    offscreenSend({ type: 'add-track', id, title });
    if (state.isHost && state.queue.length === 1 && player.getPlayerState() === -1) playTrack(0);
    renderQueue();
  }

  function removeTrack(index) {
    if (index < 0 || index >= state.queue.length) return;
    const wasCurrent = index === state.currentTrackIndex;
    state.queue.splice(index, 1);
    if (wasCurrent) { state.currentTrackIndex = -1; player.stopVideo(); if (index < state.queue.length) playTrack(index); else if (state.queue.length > 0) playTrack(state.queue.length - 1); }
    else if (index < state.currentTrackIndex) state.currentTrackIndex--;
    offscreenSend({ type: 'remove-track', index });
    renderQueue();
  }

  function moveTrack(from, to) {
    if (from === to) return;
    const [item] = state.queue.splice(from, 1);
    state.queue.splice(to, 0, item);
    if (state.currentTrackIndex === from) state.currentTrackIndex = to;
    else if (from < state.currentTrackIndex && to >= state.currentTrackIndex) state.currentTrackIndex--;
    else if (from > state.currentTrackIndex && to <= state.currentTrackIndex) state.currentTrackIndex++;
    offscreenSend({ type: 'move-track', from, to });
    renderQueue();
  }

  function playTrack(index) {
    if (index < 0 || index >= state.queue.length) return;
    state.currentTrackIndex = index;
    const track = state.queue[index];
    Log.info('Playing:', track.title);
    dom.npTitle.textContent = track.title || ('Video ' + track.id);
    showVideoDisplay(track.id);
    player.loadVideoById(track.id, 0);
    setTimeout(() => player.playVideo(), 1500);
    offscreenSend({ type: 'set-current-track', index });
    if (state.isHost) offscreenSend({ type: 'send-command', command: 'play-track', args: { index } });
    renderQueue();
  }

  function playNext() {
    if (state.currentTrackIndex < state.queue.length - 1) playTrack(state.currentTrackIndex + 1);
    else { Log.info('End of queue'); state.currentTrackIndex = -1; renderQueue(); }
  }

  // =================== VIDEO DISPLAY ===================
  function showVideoDisplay(id) {
    dom.videoSection.classList.remove('hidden');
    dom.videoThumbnail.src = 'https://img.youtube.com/vi/' + id + '/maxresdefault.jpg';
    dom.videoThumbnail.onerror = () => { dom.videoThumbnail.src = 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg'; };
  }

  function hideVideoDisplay() { dom.videoSection.classList.add('hidden'); dom.videoThumbnail.src = ''; }

  // =================== VOLUME ===================
  function handleVolumeChange(val) {
    const v = parseInt(val);
    dom.volumeSlider.value = v;
    dom.volumeValue.textContent = v;
    player.setVolume(v);
    offscreenSend({ type: 'update-volume', volume: v });
  }

  // =================== HANDLE REMOTE SYNC (from offscreen) ===================
  function handleRemoteSync(data) {
    if (data.queue) { state.queue = data.queue; renderQueue(); }
    if (data.volume !== undefined) { dom.volumeSlider.value = data.volume; dom.volumeValue.textContent = data.volume; player.setVolume(data.volume); }

    const hostTrackIdx = data.trackIndex;
    if (hostTrackIdx !== undefined && hostTrackIdx !== state.currentTrackIndex) {
      if (hostTrackIdx >= 0 && hostTrackIdx < state.queue.length) {
        state.currentTrackIndex = hostTrackIdx;
        const track = state.queue[hostTrackIdx];
        dom.npTitle.textContent = track.title || ('Video ' + track.id);
        showVideoDisplay(track.id);
        player.loadVideoById(track.id, data.currentTime || 0);
        if (data.playing) setTimeout(() => player.playVideo(), 1500);
      }
      renderQueue();
      return;
    }

    if (data.playing && player.getPlayerState() !== 1) player.playVideo();
    else if (!data.playing && player.getPlayerState() === 1) player.pauseVideo();

    const hostTime = data.currentTime || 0;
    const local = player.getCurrentTime();
    const drift = hostTime - local;

    if (Math.abs(drift) > 1.5) { Log.info('Seek: drift=' + drift.toFixed(2) + 's'); player.seekTo(hostTime); }
    else if (Math.abs(drift) > 0.4) { const rate = 1.0 + Math.sign(drift) * 0.05; Log.info('Nudge: drift=' + drift.toFixed(2) + 's rate=' + rate.toFixed(3)); player.setPlaybackRate(rate); }
    else { if (player.getPlayerState() === 1) player.setPlaybackRate(1.0); }
  }

  // =================== HANDLE REMOTE COMMAND (from offscreen) ===================
  function handleRemoteCommand(cmd, args) {
    Log.info('Remote cmd: ' + cmd);
    switch (cmd) {
      case 'add-track':
        (async () => {
          if (state.queue.some(t => t.id === args.id)) return;
          const title = await fetchTitle(args.id);
          state.queue.push({ id: args.id, title });
          if (state.isHost && state.queue.length === 1 && player.getPlayerState() === -1) playTrack(0);
          renderQueue();
        })();
        break;
      case 'remove-track': removeTrack(args.index); break;
      case 'move-track': moveTrack(args.from, args.to); break;
      case 'play-track': playTrack(args.index); break;
      case 'play': player.playVideo(); break;
      case 'pause': player.pauseVideo(); break;
      case 'volume': dom.volumeSlider.value = args.volume; dom.volumeValue.textContent = args.volume; player.setVolume(args.volume); break;
    }
  }

  // =================== HANDLE ROOM STATE (from offscreen) ===================
  function applyRoomState(rs) {
    state.isHost = rs.isHost;
    state.roomCode = rs.roomCode;
    state.isConnected = rs.isConnected;
    state.queue = rs.queue || [];
    state.currentTrackIndex = rs.currentTrackIndex;

    dom.roleLabel.textContent = rs.isHost ? 'Host' : 'Guest';
    dom.roomCodeDisplay.textContent = rs.roomCode || '------';
    dom.connStatus.textContent = rs.isConnected ? 'Connected' : 'Disconnected';
    dom.connStatus.className = rs.isConnected ? 'connected' : 'disconnected';
    renderQueue();
  }

  // =================== UI ===================
  function showConnected() { dom.disconnectedView.classList.add('hidden'); dom.connectedView.classList.remove('hidden'); }
  function showDisconnected() { dom.disconnectedView.classList.remove('hidden'); dom.connectedView.classList.add('hidden'); }

  function handleAddToQueue() { const url = dom.ytInput.value.trim(); if (!url) return; dom.ytInput.value = ''; addTrack(url); }
  function handleAddKeydown(e) { if (e.key === 'Enter') handleAddToQueue(); }
  function handleJoinKeydown(e) { if (e.key === 'Enter') handleJoinRoom(); }

  function handlePlayPause() {
    const s = player.getPlayerState();
    if (s === 1) { player.pauseVideo(); offscreenSend({ type: 'send-command', command: 'pause' }); }
    else { player.playVideo(); offscreenSend({ type: 'send-command', command: 'play' }); }
  }

  function handleNext() { playNext(); }
  function handlePrev() { if (state.currentTrackIndex > 0) playTrack(state.currentTrackIndex - 1); }

  // =================== MESSAGE ROUTER ===================
  chrome.runtime.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'room-state':
        if (msg.error) { dom.errorEl.textContent = msg.error; dom.errorEl.classList.remove('hidden'); }
        applyRoomState(msg.state);
        break;
      case 'remote-sync':
        handleRemoteSync(msg.data);
        break;
      case 'remote-command':
        handleRemoteCommand(msg.command, msg.args);
        break;
    }
  });

  // =================== INIT ===================
  function setupUI() {
    dom.createBtn.addEventListener('click', handleCreateRoom);
    dom.joinBtn.addEventListener('click', handleJoinRoom);
    dom.leaveBtn.addEventListener('click', handleLeave);
    dom.copyBtn.addEventListener('click', handleCopyCode);
    dom.addBtn.addEventListener('click', handleAddToQueue);
    dom.playPauseBtn.addEventListener('click', handlePlayPause);
    dom.nextBtn.addEventListener('click', handleNext);
    dom.prevBtn.addEventListener('click', handlePrev);
    dom.volumeSlider.addEventListener('input', (e) => handleVolumeChange(e.target.value));

    dom.debugToggle.addEventListener('click', () => {
      const h = dom.debugPanel.classList.toggle('hidden');
      dom.debugToggle.textContent = h ? 'Debug' : 'Hide Debug';
    });

    dom.debugCopy.addEventListener('click', () => {
      const lines = Array.from(dom.debugOutput.querySelectorAll('.log-line')).map(el => el.textContent).join('\n');
      navigator.clipboard.writeText(lines).catch(() => {});
    });

    dom.debugClear.addEventListener('click', () => { dom.debugOutput.innerHTML = ''; Log._count = 0; });

    document.getElementById('debug-dump-bg').addEventListener('click', async () => {
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'dump-logs' });
        if (resp && resp.logs) {
          const text = resp.logs.map(l => '[' + new Date(l.ts).toISOString().slice(11, 23) + '] ' + l.msg).join('\n');
          Log.info('BG logs: ' + resp.logs.length + ' entries, copied');
          await navigator.clipboard.writeText(text);
        }
      } catch(e) { Log.error('dump-logs err: ' + e.message); }
    });

    dom.joinInput.addEventListener('keydown', handleJoinKeydown);
    dom.ytInput.addEventListener('keydown', handleAddKeydown);
    dom.videoToggle.addEventListener('click', () => {
      const h = dom.videoSection.classList.toggle('hidden');
      dom.videoToggle.textContent = h ? '+' : '−';
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    Log.init();
    Log.info('MusicSync v0.3');
    setupUI();
    await player.init();
    Log.info('Player ready');

    // Request initial room state from offscreen (reconnect scenarios)
    chrome.runtime.sendMessage({ type: 'get-room-state' }).then((resp) => {
      if (resp && resp.state) applyRoomState(resp.state);
    }).catch(() => {});

    player.on('stateChange', (d) => {
      const btn = dom.playPauseBtn;
      if (d.state === 1) { btn.textContent = '\u23F8'; btn.classList.add('playing'); }
      else { btn.textContent = '\u25B6'; btn.classList.remove('playing'); }
      if (d.state === 0 && state.isHost) setTimeout(playNext, 500);
    });

    showDisconnected();
  });
})();
