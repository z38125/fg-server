// 《森林守護者》全球房間列表 & 在線人數後端伺服器 (Zero-Dependency Node.js)
// 部署至 Render / Railway / Fly.io / Zeabur 皆可直接執行: node fg_backend_server.js
// 預設監聽 process.env.PORT || 3000

'use strict';

const http = require('http');
const PORT = Number(process.env.PORT) || 3000;
const TTL_MS = 12000; // 12 秒未收到心跳自動視為離線/關房

const rooms = new Map();   // code -> { code, host, players, maxPlayers, ts }
const players = new Map(); // id   -> { id, name, charId, status, ts }

function pruneExpired() {
  const now = Date.now();
  for (const [k, v] of rooms.entries()) {
    if (now - v.ts > TTL_MS) rooms.delete(k);
  }
  for (const [k, v] of players.entries()) {
    if (now - v.ts > TTL_MS) players.delete(k);
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function cleanStr(val, maxLen = 24) {
  return String(val || '').replace(/[<>&]/g, '').trim().slice(0, maxLen);
}

const server = http.createServer(async (req, res) => {
  pruneExpired();
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const path = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  // 健康檢查
  if (req.method === 'GET' && (path === '/' || path === '/health')) {
    return sendJson(res, 200, { ok: true, rooms: rooms.size, online: players.size });
  }

  // 取得全球房間列表與在線人數
  if (req.method === 'GET' && path === '/rooms') {
    return sendJson(res, 200, {
      rooms: Array.from(rooms.values()).map(r => ({
        code: r.code, host: r.host, players: r.players, maxPlayers: r.maxPlayers, ts: r.ts
      })),
      players: Array.from(players.values()),
      onlineCount: players.size
    });
  }

  // 房間心跳註冊／更新
  if (req.method === 'POST' && path === '/rooms/heartbeat') {
    const body = await readJson(req);
    const code = cleanStr(body.code, 12).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) return sendJson(res, 400, { ok: false, error: 'Missing room code' });
    const entry = {
      code,
      host: cleanStr(body.host, 16) || '房主',
      players: Math.max(1, Math.min(4, Number(body.players) || 1)),
      maxPlayers: Math.max(1, Math.min(4, Number(body.maxPlayers) || 4)),
      ts: Date.now()
    };
    rooms.set(code, entry);
    return sendJson(res, 200, { ok: true, room: entry });
  }

  // 房主關閉房間
  if (req.method === 'DELETE' && path.startsWith('/rooms/')) {
    const code = decodeURIComponent(path.slice('/rooms/'.length)).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    rooms.delete(code);
    return sendJson(res, 200, { ok: true, deleted: code });
  }

  // 玩家在線心跳
  if (req.method === 'POST' && path === '/presence') {
    const body = await readJson(req);
    const id = cleanStr(body.id, 64);
    if (!id) return sendJson(res, 400, { ok: false, error: 'Missing player id' });
    players.set(id, {
      id,
      name: cleanStr(body.name, 16) || '森林守護者',
      charId: cleanStr(body.charId, 16) || 'female',
      status: cleanStr(body.status, 24) || '待機中',
      ts: Date.now()
    });
    return sendJson(res, 200, { ok: true, onlineCount: players.size });
  }

  // 玩家離開
  if (req.method === 'DELETE' && path.startsWith('/presence/')) {
    const id = decodeURIComponent(path.slice('/presence/'.length));
    players.delete(id);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { ok: false, error: 'Not found' });
});

setInterval(pruneExpired, 5000);
server.listen(PORT, () => {
  console.log(`[Forest Guardian Lobby Server] listening on http://0.0.0.0:${PORT}`);
});