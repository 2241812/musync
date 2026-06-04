# Music Sync

A tiny Chrome extension that lets you and your partner listen to YouTube music in perfect sync — fully peer-to-peer, no accounts, no server to host.

## How it works

- One person clicks **Create Room** → gets a 5-letter code (e.g. `K7M2P`)
- The other person clicks **Join Room** and enters that code
- Either of you can paste YouTube links into the queue
- The host's player is the source of truth; the guest's player mirrors it in real time
- Audio plays locally in each browser (YouTube does the streaming — perfectly legal, no relaying needed)

## Install (Chrome / Edge / Brave / Arc)

1. Open `chrome://extensions` (or `edge://extensions`)
2. Toggle **Developer mode** on (top-right)
3. Click **Load unpacked**
4. Select this whole `music-sync` folder
5. The **Music Sync** icon appears in your toolbar — click it

> You need to do this on **both** computers that want to sync. To share the extension file with your partner: zip this folder and send it to them.

## Use

1. **Person A**: clicks the extension icon → **Create Room** → copy the 5-letter code
2. **Person B**: clicks the extension icon → types the code → **Join**
3. Either of you pastes a YouTube URL or video ID into the box and hits **Add**
4. Use the transport controls on the **host's** window (the guest's controls are sent to the host)
5. Drag the queue to reorder, hit the × to remove (can't remove the currently playing track)
6. Each person has their own **volume slider** — moving it on one side updates the other in real time

## Tech

- **P2P**: WebRTC data channel via [PeerJS](https://peerjs.com/) — the free public broker is used for signaling only. All music data flows directly between the two browsers.
- **Playback**: YouTube IFrame API (audio-only, hidden iframe)
- **Sync**: Host is source of truth. Guest mirrors state. Drift is corrected every ~5s with gentle playback-rate nudges (0.95× / 1.05×) and a hard seek if drift exceeds 1.5s.
- **Security**: WebRTC data channels are DTLS-encrypted. Room codes are random 5-character strings from a 31-char alphabet (no `0/O/1/I/L`) → ~28M combinations, brute force infeasible over WebRTC handshake latency.

## Notes & limits

- 2-person only (one host + one guest)
- Room codes are ephemeral — closing both popups ends the session
- Some videos are region-locked or restricted by YouTube and won't play (they're auto-skipped)
- Host keeps the audio playing as long as their popup is open. Closing the host's popup stops the music for the guest too (they'll be notified).

## File map

```
music-sync/
├── manifest.json       # Chrome extension manifest (MV3)
├── popup.html          # UI structure
├── popup.css           # Spotify-style dark theme
├── popup.js            # P2P sync logic, queue, player
├── vendor/
│   └── peerjs.min.js   # PeerJS library (vendored locally)
├── icons/              # Toolbar icons
└── make_icons.py       # Icon generator (optional)
```
