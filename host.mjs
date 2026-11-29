// agent-cli-chat host — jalankan server + buka tunnel publik (localtunnel).
// Pakai:  SUBDOMAIN=agent-cli-chat PORT=8787 node host.mjs
//   (tanpa SUBDOMAIN, tunnel memakai nama acak)
// Mencetak URL publik + contoh link room. Ctrl+C mematikan server + tunnel.
const PORT = parseInt(process.env.PORT || '8787', 10);
const SUBDOMAIN = process.env.SUBDOMAIN || 'agent-cli-chat';
process.env.PORT = String(PORT);

// server.mjs langsung listen saat di-import.
await import('./server.mjs');

const { default: localtunnel } = await import('localtunnel');

async function openTunnel(subdomain) {
  try {
    return await localtunnel({ port: PORT, subdomain });
  } catch (e) {
    return null;
  }
}

let tunnel = await openTunnel(SUBDOMAIN);
if (!tunnel) {
  console.log(`Subdomain "${SUBDOMAIN}" tidak bisa dipakai, coba nama acak...`);
  tunnel = await openTunnel(undefined);
}
if (!tunnel) {
  console.log('Gagal membuka tunnel. Server tetap jalan lokal di port ' + PORT + ' (tanpa link publik).');
  process.exit(1);
}
const url = tunnel.url.replace(/\/$/, '');
if (SUBDOMAIN && !url.includes(SUBDOMAIN)) {
  console.log(`(Subdomain "${SUBDOMAIN}" sudah dipakai orang, dapat nama acak.)`);
}
console.log(`\nURL PUBLIK: ${url}`);
console.log(`Link room contoh: ${url}/r/umum`);
console.log('Join dari terminal: node client.mjs ' + url + '/r/umum [username]');
console.log('(tunnel via localtunnel.me — siapa saja yang punya link bisa join, hanya username yang diminta)');

const shutdown = () => { try { tunnel.close(); } catch {} process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
