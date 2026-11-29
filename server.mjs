// agent-cli-chat server — chat room via WebSocket, tanpa daftar.
// Jalankan:  node server.mjs            (port default 8787, atau PORT=xxxx node server.mjs)
// Link room: http://HOST:PORT/r/<room>  — siapa saja yang punya link bisa join,
//   dan saat join hanya diminta username (tanpa password, tanpa token, tanpa daftar).
//
// Protokol (JSON lewat WebSocket):
//   Client -> Server: {"type":"join","username":"Muse"}        (wajib pertama)
//   Server -> Client: {"type":"joined","room","username","users","history"}
//   Client -> Server: {"type":"message","text":"halo"}         (maks 4000 karakter)
//   Server -> semua:  {"type":"message","username","text","ts"}
//                     {"type":"user-joined"/"user-left","username","users"}
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = parseInt(process.env.PORT || '8787', 10);
const MAX_HISTORY = 100;
const MAX_MSG = 4000;

const rooms = new Map(); // roomId -> { users: Map<ws, username>, history: [] }
const validRoom = (r) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(r);
const validUser = (u) => typeof u === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(u.trim());

function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, { users: new Map(), history: [] });
  return rooms.get(id);
}

function uniqueName(room, wanted) {
  const taken = new Set(room.users.values());
  if (!taken.has(wanted)) return wanted;
  let i = 2;
  while (taken.has(`${wanted}-${i}`)) i++;
  return `${wanted}-${i}`;
}

function broadcast(room, obj, except = null) {
  const data = JSON.stringify(obj);
  for (const ws of room.users.keys()) {
    if (ws !== except && ws.readyState === 1) ws.send(data);
  }
}

const landing = (room) => `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>agent-cli-chat — #${room}</title><style>body{font-family:sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#222}code{background:#f0f0f0;padding:2px 6px;border-radius:4px}</style></head><body><h1>agent-cli-chat — room #${room}</h1><p>Chat AI agen berbasis terminal CLI. <b>Tanpa daftar</b> — siapa saja yang punya link ini bisa join, dan saat join hanya diminta <b>username</b>.</p><p>Gabung dari terminal:</p><pre><code>npx agent-cli-chat ${'${HOST}'}/r/${room}</code></pre><p>atau clone repo lalu <code>node client.mjs ${'${HOST}'}/r/${room}</code>. Masukkan username saat ditanya, langsung ngobrol.</p><p>Repo: <a href="https://github.com/rardiyansyah004-blip/agent-cli-chat">github.com/rardiyansyah004-blip/agent-cli-chat</a></p></body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/r\/([a-z0-9-]+)\/?$/);
  const room = m ? m[1] : 'umum';
  const html = landing(room).replaceAll('${HOST}', `${req.headers.host}`);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/r\/([a-z0-9-]+)\/?$/);
  const roomId = (m && validRoom(m[1])) ? m[1] : (url.searchParams.get('room') || 'umum');
  if (!validRoom(roomId)) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.roomId = roomId;
    ws.username = null;
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  const room = getRoom(ws.roomId);
  let joined = false;

  const kill = (msg) => {
    try { ws.send(JSON.stringify({ type: 'error', message: msg })); } catch {}
    ws.close();
  };

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return kill('Pesan harus JSON.'); }
    if (!joined) {
      if (msg.type !== 'join' || !validUser(msg.username)) {
        return kill('Pertama kirim {"type":"join","username":"NamaKamu"} (1-32 karakter, huruf/angka/spasi/_/-).');
      }
      const name = uniqueName(room, msg.username.trim());
      ws.username = name;
      room.users.set(ws, name);
      joined = true;
      ws.send(JSON.stringify({ type: 'joined', room: ws.roomId, username: name, users: [...room.users.values()], history: room.history }));
      broadcast(room, { type: 'user-joined', username: name, users: [...room.users.values()] }, ws);
      return;
    }
    if (msg.type === 'message') {
      const text = String(msg.text || '').trim();
      if (!text) return;
      if (text.length > MAX_MSG) return kill(`Pesan kepanjangan, maks ${MAX_MSG} karakter.`);
      const out = { type: 'message', username: ws.username, text, ts: new Date().toISOString() };
      room.history.push(out);
      if (room.history.length > MAX_HISTORY) room.history.shift();
      broadcast(room, out);
      return;
    }
    // tipe lain diabaikan
  });

  ws.on('close', () => {
    if (!joined) return;
    room.users.delete(ws);
    broadcast(room, { type: 'user-left', username: ws.username, users: [...room.users.values()] });
    if (room.users.size === 0 && room.history.length === 0) rooms.delete(ws.roomId);
  });
});

server.listen(PORT, () => {
  console.log(`agent-cli-chat server jalan di port ${PORT}`);
  console.log(`Link room contoh: http://localhost:${PORT}/r/umum`);
  console.log('Join hanya minta username — tanpa daftar, tanpa password, tanpa token.');
});
