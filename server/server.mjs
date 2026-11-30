// Serveur du VPS : sert le build Vite (dist/), tient les tops 10 partagés entre tous les joueurs et relaie les
// parties de duo en ligne (WebSocket sur /ws). Aucune dépendance : node:http + un fichier JSON sur un volume (/data).
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT) || 8080;
const ROOT = process.env.DIST || new URL('../dist', import.meta.url).pathname;
const DATA = process.env.DATA_DIR || '/data';
const FILE = join(DATA, 'scores.json');
const MAX = 10; // = MAX_SCORES de src/storage/schema.ts

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const ZIP = new Set(['.html', '.js', '.css', '.json', '.svg']);

// Même validation que parseScores côté client : ce qui arrive du réseau n'est pas fiable.
const valid = (e) => e && typeof e === 'object' && Number.isFinite(e.score) && e.score > 0 && e.score < 1e12 && typeof e.date === 'string' && e.date.length <= 40 && !Number.isNaN(Date.parse(e.date));
const clean = (e) => ({ score: Math.floor(e.score), date: e.date, wave: Number.isInteger(e.wave) && e.wave > 0 && e.wave < 1e6 ? e.wave : undefined, name: typeof e.name === 'string' && /^[A-Z0-9]{3}$/.test(e.name) ? e.name : undefined });

// Fusion : une partie = (date, score). L'entrée entrante gagne pour le trigramme (renommage au Game Over).
// shortcut: un client resté ouvert avec un vieux trigramme peut le remettre ; il faudrait un id de partie si ça gêne.
function merge(list, incoming) {
  const map = new Map(list.map((e) => [e.date + '|' + e.score, e]));
  for (const e of Array.isArray(incoming) ? incoming.slice(0, MAX * 2) : []) {
    if (!valid(e)) continue;
    const c = clean(e);
    const k = c.date + '|' + c.score;
    map.set(k, { ...map.get(k), ...c, name: c.name ?? map.get(k)?.name });
  }
  return [...map.values()].sort((a, b) => b.score - a.score).slice(0, MAX);
}

let db = { scores: [], coopScores: [] };
try {
  const d = JSON.parse(await readFile(FILE, 'utf8'));
  db = { scores: merge([], d.scores), coopScores: merge([], d.coopScores) };
} catch {
  // premier démarrage ou fichier illisible : on repart de zéro
}
await mkdir(DATA, { recursive: true });

let saving = Promise.resolve();
const save = () => (saving = saving.then(async () => {
  await writeFile(FILE + '.tmp', JSON.stringify(db));
  await rename(FILE + '.tmp', FILE); // écriture atomique : un crash ne laisse jamais un fichier à moitié écrit
}).catch((err) => console.error('scores non sauvegardés', err)));

const cache = new Map();
async function file(path) {
  if (!cache.has(path)) {
    const body = await readFile(path);
    cache.set(path, { body, gz: ZIP.has(extname(path)) ? gzipSync(body) : null });
  }
  return cache.get(path);
}

function json(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/hub') return json(res, 200, { url: process.env.HUB_URL || '' }); // hub des comptes (VPS seulement)
  if (url.pathname === '/api/scores') {
    if (req.method === 'GET') return json(res, 200, db);
    if (req.method !== 'POST') return json(res, 405, { error: 'méthode' });
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 20000) return json(res, 413, { error: 'trop gros' });
    }
    let d;
    try {
      d = JSON.parse(body);
    } catch {
      return json(res, 400, { error: 'json' });
    }
    db = { scores: merge(db.scores, d?.scores), coopScores: merge(db.coopScores, d?.coopScores) };
    save();
    return json(res, 200, db);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'méthode' });
  // Fichier statique ; tout chemin inconnu retombe sur index.html. normalize + préfixe : pas de sortie de dist/.
  let path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  if (!path.startsWith(normalize(ROOT))) return json(res, 403, { error: 'interdit' });
  let f;
  try {
    f = await file(path);
  } catch {
    path = join(ROOT, 'index.html');
    f = await file(path).catch(() => null);
    if (!f) return json(res, 404, { error: 'introuvable' });
  }
  const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, {
    'content-type': TYPES[extname(path)] || 'application/octet-stream',
    'cache-control': path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(gz ? { 'content-encoding': 'gzip' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : gz ? f.gz : f.body);
});
server.on('upgrade', upgrade);
server.listen(PORT, () => console.log(`Flash Fury sur :${PORT}, scores dans ${FILE}`));

// ---- Duo en ligne : salons de deux joueurs, le serveur relaie tel quel ce que l'un envoie à l'autre. ----
// Client → serveur : {t:'create'} | {t:'join', room} | {t:'rejoin', room, role, token} | {t:'leave'} ; tout le reste
// est relayé à l'autre joueur. Serveur → client : {t:'room', room, role, token}, {t:'peer', on, gone?}, {t:'error', msg}.
// Une place libérée par une coupure reste réservée GRACE ms (reconnexion avec le jeton), puis le salon l'oublie.
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O, qui se confondent avec 1 et 0
const MAX_MSG = 4096;
const MAX_ROOMS = 500;
const GRACE = 30_000;
const rooms = new Map(); // code → { clients: [c|null, c|null], tokens: [t|null, t|null], timers: [] }

function upgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (new URL(req.url, 'http://x').pathname !== '/ws' || req.headers.upgrade?.toLowerCase() !== 'websocket' || !key) return socket.destroy();
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
  socket.setNoDelay(true);
  const c = { socket, room: null, role: -1, alive: true, buf: Buffer.alloc(0) };
  socket.on('data', (d) => frames(c, d));
  socket.on('close', () => detach(c));
  socket.on('error', () => socket.destroy());
}

// Trames WebSocket (RFC 6455) : texte seul, non fragmenté, masqué (côté client) ; ping/pong/close.
function frames(c, data) {
  c.buf = Buffer.concat([c.buf, data]);
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const op = b[0] & 0x0f;
    let len = b[1] & 0x7f;
    let at = 2;
    if (len === 126) {
      if (b.length < 4) return;
      len = b.readUInt16BE(2);
      at = 4;
    } else if (len === 127) return close(c); // jamais aussi gros chez nous
    if (!(b[1] & 0x80) || len > MAX_MSG || !(b[0] & 0x80)) return close(c);
    if (b.length < at + 4 + len) return;
    const mask = b.subarray(at, at + 4);
    const payload = Buffer.from(b.subarray(at + 4, at + 4 + len));
    for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
    c.buf = b.subarray(at + 4 + len);
    if (op === 1) onText(c, payload.toString('utf8'));
    else if (op === 8) return close(c);
    else if (op === 9) frame(c, 10, payload);
    else if (op === 10) c.alive = true;
    else return close(c);
  }
}

function frame(c, op, payload) {
  if (c.socket.destroyed) return;
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
  c.socket.write(Buffer.concat([head, payload]));
}
const send = (c, text) => c && frame(c, 1, Buffer.from(text));
const tell = (c, msg) => send(c, JSON.stringify(msg));
function close(c) {
  frame(c, 8, Buffer.alloc(0));
  c.socket.end();
  c.socket.destroySoon?.();
}

function onText(c, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  const room = c.room && rooms.get(c.room);
  if (m?.t === 'create' && !room) {
    if (rooms.size >= MAX_ROOMS) return tell(c, { t: 'error', msg: 'Serveur plein' });
    let code;
    do code = Array.from(randomBytes(4), (x) => LETTERS[x % LETTERS.length]).join('');
    while (rooms.has(code));
    rooms.set(code, { clients: [null, null], tokens: [null, null], timers: [] });
    return seat(c, code, 0);
  }
  if (m?.t === 'join' && !room) {
    const code = String(m.room ?? '').toUpperCase();
    const r = rooms.get(code);
    if (!r) return tell(c, { t: 'error', msg: 'Salon introuvable' });
    if (r.tokens[1]) return tell(c, { t: 'error', msg: 'Salon complet' });
    return seat(c, code, 1);
  }
  if (m?.t === 'rejoin' && !room) {
    const r = rooms.get(String(m.room ?? ''));
    const role = m.role === 1 ? 1 : 0;
    if (!r || !r.tokens[role] || r.tokens[role] !== m.token || r.clients[role]) return tell(c, { t: 'error', msg: 'Partie perdue' });
    return seat(c, m.room, role, m.token);
  }
  if (!room) return;
  if (m?.t === 'leave') {
    room.tokens[c.role] = null; // place rendue : on ne revient plus
    tell(room.clients[1 - c.role], { t: 'peer', on: false, gone: true });
    return close(c);
  }
  send(room.clients[1 - c.role], text); // relais
}

function seat(c, code, role, token = randomBytes(12).toString('hex')) {
  const r = rooms.get(code);
  clearTimeout(r.timers[role]);
  r.clients[role] = c;
  r.tokens[role] = token;
  c.room = code;
  c.role = role;
  tell(c, { t: 'room', room: code, role, token });
  const other = r.clients[1 - role];
  if (other) {
    tell(other, { t: 'peer', on: true });
    tell(c, { t: 'peer', on: true });
  }
}

function detach(c) {
  const r = c.room && rooms.get(c.room);
  if (!r || r.clients[c.role] !== c) return;
  r.clients[c.role] = null;
  tell(r.clients[1 - c.role], { t: 'peer', on: false });
  const code = c.room;
  const role = c.role;
  r.timers[role] = setTimeout(() => {
    if (r.clients[role]) return;
    if (r.tokens[role]) tell(r.clients[1 - role], { t: 'peer', on: false, gone: true });
    r.tokens[role] = null;
    if (!r.clients[0] && !r.clients[1]) rooms.delete(code);
  }, GRACE);
}

// Battement : un ping toutes les 20 s garde la connexion ouverte à travers les proxys ; sans pong, elle est morte.
setInterval(() => {
  for (const r of rooms.values()) {
    for (const c of r.clients) {
      if (!c) continue;
      if (!c.alive) c.socket.destroy();
      c.alive = false;
      frame(c, 9, Buffer.alloc(0));
    }
  }
}, 20_000).unref();
