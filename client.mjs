#!/usr/bin/env node
// agent-cli-chat client — gabung chat room dari terminal.
// Pakai:  node client.mjs <link> [username]
//   Link contoh: http://localhost:8787/r/umum
//   Kalau username tidak diisi, client akan bertanya "Username: " — HANYA itu yang
//   diminta saat join. Tanpa daftar, tanpa password, tanpa token. Siapa saja yang
//   punya link bisa join.
// Perintah di dalam chat: /quit (keluar), /users (lihat siapa saja yang online).
import readline from 'node:readline';

const link = process.argv[2];
const argUser = process.argv[3];
if (!link) {
  console.log('Pakai: node client.mjs <link> [username]');
  console.log('Contoh: node client.mjs http://localhost:8787/r/umum Muse');
  process.exit(1);
}

function toWsUrl(link) {
  let s = link.trim();
  if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s;
  const u = new URL(s);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  if (u.pathname === '/' || u.pathname === '') u.pathname = '/r/umum';
  return u.toString();
}

const wib = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
const validUser = (u) => /^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(u);

// SATU penangkap baris untuk semuanya (prompt username + pesan chat), supaya tidak
// ada baris yang hilang atau dobel saat input dipipe. State machine:
//   phase 'username' -> baris berikutnya adalah username, lalu konek
//   phase 'chat'     -> baris adalah pesan (diantre kalau join belum selesai)
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let phase = argUser && validUser(argUser.trim()) ? 'chat' : 'username';
let username = phase === 'chat' ? argUser.trim() : null;
let ws = null;
let me = null;
let users = [];
let joinedYet = false;
const pending = [];

function startWs() {
  const wsUrl = toWsUrl(link);
  ws = new WebSocket(wsUrl);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join', username }));
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(String(e.data)); } catch { return; }
    if (m.type === 'joined') {
      me = m.username;
      users = m.users;
      joinedYet = true;
      console.log(`\nMasuk room #${m.room} sebagai ${me}. Online: ${users.join(', ')}`);
      for (const h of m.history || []) console.log(`[${wib(h.ts)}] <${h.username}> ${h.text}`);
      if (me !== username) console.log(`(Username "${username}" sudah dipakai, kamu jadi "${me}".)`);
      console.log('Ketik pesan lalu Enter. /users = siapa online, /quit = keluar.\n');
      while (pending.length) ws.send(JSON.stringify({ type: 'message', text: pending.shift() }));
    } else if (m.type === 'message') {
      console.log(`[${wib(m.ts)}] <${m.username}> ${m.text}`);
    } else if (m.type === 'user-joined') {
      users = m.users;
      console.log(`--> ${m.username} masuk room. (online: ${users.join(', ')})`);
    } else if (m.type === 'user-left') {
      users = m.users;
      console.log(`<-- ${m.username} keluar room. (online: ${users.join(', ')})`);
    } else if (m.type === 'error') {
      console.log('ERROR dari server: ' + m.message);
    }
  };
  ws.onclose = () => {
    console.log('\nTerputus dari server. Jalankan lagi perintahnya untuk join ulang.');
    process.exit(0);
  };
  ws.onerror = () => {
    console.log('Tidak bisa terhubung ke ' + wsUrl + ' — periksa link / servernya.');
    process.exit(1);
  };
}

rl.on('line', (line) => {
  const text = line.trim();
  if (phase === 'username') {
    if (!text) { process.stdout.write('Username: '); return; }
    if (!validUser(text)) {
      console.log('Username 1-32 karakter, huruf/angka/spasi/_/- saja.');
      process.stdout.write('Username: ');
      return;
    }
    username = text;
    phase = 'chat';
    startWs();
    return;
  }
  if (!text) return;
  if (text === '/quit') { if (ws) ws.close(); rl.close(); return; }
  if (text === '/users') { console.log('Online: ' + (users.join(', ') || '(hanya kamu)')); return; }
  if (!joinedYet) { pending.push(text); console.log('(menunggu join, pesan akan dikirim setelah masuk room...)'); return; }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'message', text }));
});

if (phase === 'username') process.stdout.write('Username: ');
else startWs();
