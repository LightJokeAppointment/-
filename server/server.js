// ============================================================
// 暗夜逃生 · 联机服务器（Node.js + ws，权威）
// - 同时提供静态网页托管 + WebSocket 联机
// - 10 人硬上限、房间码、命名身份、断线重连、房主转移
// - 服务端权威：怪物 AI（A*）+ 胜负判定（逃生 / 全灭 / 限时生存）
// 启动：node server.js
// ============================================================
import { createServer } from 'http';
import { readFile } from 'fs/promises';
import { extname, join, normalize } from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { MAPS, analyzeMap, TILE, worldToCell } from '../maps.js';

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 10;             // 硬性上限：第 11 人无法进入
const TICK_MS = 50;                 // 20Hz 状态广播
const RECONNECT_TIMEOUT_MS = 30000; // 断线重连窗口
const MONSTER_SPEED = 3.2;          // 介于走(2.6)与跑(4.8)之间
const CATCH_RADIUS = 1.1;           // 怪物抓人距离
const ESCAPE_RADIUS = 2.0;          // 逃生门判定距离
const GAME_TIME_LIMIT = 300;        // 限时生存秒数；0 = 不限时

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ---- 静态文件服务（托管前端网页） ----
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};
const httpServer = createServer(async (req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  const safe = normalize(url).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(ROOT, safe);
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

const wss = new WebSocketServer({ server: httpServer });

// ---- 房间 / 玩家 ----
const rooms = new Map();
let nextPlayerId = 1;
let nextRoom = 100000;

const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const broadcast = (room, obj, except) => {
  for (const p of room.players.values()) if (p.connected && p.ws !== except) send(p.ws, obj);
};
function newRoomId() { nextRoom += 1; return String(nextRoom % 1000000).padStart(6, '0'); }
function newToken() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function playerSummary(p) {
  return { id: p.id, name: p.name, alive: p.alive, escaped: p.escaped, connected: p.connected };
}

wss.on('connection', (ws) => {
  ws.player = null;   // 指向当前房间里的玩家对象

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case 'create': handleCreate(ws, msg); break;
      case 'join': handleJoin(ws, msg); break;
      case 'reconnect': handleReconnect(ws, msg); break;
      case 'start': handleStart(ws); break;
      case 'move': handleMove(ws, msg); break;
      case 'escape': handleEscape(ws); break;
      case 'chat': handleChat(ws, msg); break;
      case 'leave': handleLeave(ws); break;
      case 'close_room': handleCloseRoom(ws); break;
    }
  });

  ws.on('close', () => handleDisconnect(ws));
});

// ---- 消息处理 ----
function makePlayer(ws, name) {
  return {
    id: 'p' + (nextPlayerId++),
    name: sanitizeName(name),
    ws,
    connected: true,
    token: newToken(),
    x: 0, z: 0, yaw: 0,
    alive: true,
    escaped: false,
    isHost: false,
    disconnectTimer: null,
  };
}
function sanitizeName(name) {
  const s = String(name || '').trim().slice(0, 12);
  return s || '玩家' + Math.floor(Math.random() * 1000);
}

function handleCreate(ws, msg) {
  if (ws.player) return;
  const mapIndex = clamp(parseInt(msg.mapIndex, 10) || 0, 0, MAPS.length - 1);
  const room = {
    id: newRoomId(),
    mapIndex,
    nav: analyzeMap(MAPS[mapIndex]),
    players: new Map(),
    started: false,
    over: false,
    timeLeft: GAME_TIME_LIMIT,
    monster: { x: 0, z: 0, path: [], repathAt: 0 },
  };
  const p = makePlayer(ws, msg.name);
  p.isHost = true;
  room.players.set(p.id, p);
  ws.player = p;
  rooms.set(room.id, room);
  send(ws, { type: 'joined', roomId: room.id, self: p.id, host: p.id, token: p.token, max: MAX_PLAYERS, players: [...room.players.values()].map(playerSummary) });
}

function handleJoin(ws, msg) {
  if (ws.player) return;
  const room = rooms.get(String(msg.roomId || '').trim());
  if (!room) return send(ws, { type: 'error', msg: '房间不存在' });
  if (room.started) return send(ws, { type: 'error', msg: '游戏已开始，禁止中途加入' });
  if (room.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', code: 'room_full', msg: '房间已满（10 人）' });
  const p = makePlayer(ws, msg.name);
  room.players.set(p.id, p);
  ws.player = p;
  send(ws, { type: 'joined', roomId: room.id, self: p.id, host: hostId(room), token: p.token, max: MAX_PLAYERS, players: [...room.players.values()].map(playerSummary) });
  broadcast(room, { type: 'playerJoined', player: playerSummary(p) }, p.ws);
  broadcastPlayers(room);
}

// 辅助：房间当前房主 id
function hostId(room) {
  for (const p of room.players.values()) if (p.isHost) return p.id;
  return null;
}

function handleReconnect(ws, msg) {
  const room = rooms.get(String(msg.roomId || '').trim());
  if (!room) return send(ws, { type: 'error', msg: '房间不存在或已关闭' });
  const p = room.players.get(String(msg.playerId || ''));
  if (!p || p.token !== msg.token) return send(ws, { type: 'error', msg: '重连凭证无效' });
  if (p.connected) return send(ws, { type: 'error', msg: '该身份已在线' });
  // 恢复连接
  if (p.disconnectTimer) { clearTimeout(p.disconnectTimer); p.disconnectTimer = null; }
  p.ws = ws;
  p.connected = true;
  ws.player = p;
  send(ws, {
    type: 'rejoined',
    roomId: room.id, self: p.id, host: hostId(room), token: p.token, max: MAX_PLAYERS,
    players: [...room.players.values()].map(playerSummary),
    started: room.started, mapIndex: room.mapIndex, timeLeft: room.timeLeft,
    selfState: { x: p.x, z: p.z, yaw: p.yaw, alive: p.alive, escaped: p.escaped },
  });
  broadcast(room, { type: 'playerJoined', player: playerSummary(p) }, p.ws);
  broadcastPlayers(room);
}

function handleStart(ws) {
  const p = ws.player; if (!p) return;
  const room = roomOf(p); if (!room) return;
  if (!p.isHost) return send(ws, { type: 'error', msg: '只有房主能开始游戏' });
  if (room.started) return;
  const nav = room.nav;
  room.started = true;
  room.over = false;
  room.timeLeft = GAME_TIME_LIMIT;
  // 重置所有玩家
  for (const pl of room.players.values()) {
    pl.alive = true; pl.escaped = false;
    pl.x = nav.playerStart.x; pl.z = nav.playerStart.z; pl.yaw = Math.PI;
  }
  room.monster.x = nav.monsterStart.x; room.monster.z = nav.monsterStart.z;
  room.monster.path = [];
  broadcast(room, { type: 'start', mapIndex: room.mapIndex, timeLimit: GAME_TIME_LIMIT, spawn: nav.playerStart, monster: { x: room.monster.x, z: room.monster.z } });
}

function handleMove(ws, msg) {
  const p = ws.player; if (!p) return;
  const room = roomOf(p); if (!room || !room.started || !p.alive || p.escaped) return;
  if (typeof msg.x === 'number' && typeof msg.z === 'number') {
    p.x = msg.x; p.z = msg.z;
    if (typeof msg.yaw === 'number') p.yaw = msg.yaw;
  }
}

function handleEscape(ws) {
  const p = ws.player; if (!p) return;
  const room = roomOf(p); if (!room || !room.started || !p.alive || p.escaped) return;
  const ex = room.nav.exitPos.x, ez = room.nav.exitPos.z;
  if (Math.hypot(p.x - ex, p.z - ez) <= ESCAPE_RADIUS) {
    p.escaped = true;
    broadcast(room, { type: 'playerEscaped', id: p.id });
    broadcastPlayers(room);
    checkEnd(room);
  }
}

function handleChat(ws, msg) {
  const p = ws.player; if (!p) return;
  const room = roomOf(p); if (!room) return;
  broadcast(room, { type: 'chat', id: p.id, name: p.name, text: String(msg.text || '').slice(0, 200) });
}

function handleLeave(ws) {
  const p = ws.player; if (!p) return;
  removePlayer(p, 'leave');
}

function handleCloseRoom(ws) {
  const p = ws.player; if (!p) return;
  const room = roomOf(p); if (!room) return;
  if (!p.isHost) return;
  broadcast(room, { type: 'room_closed', reason: '房主关闭了房间' });
  for (const pl of room.players.values()) { if (pl.ws) { try { pl.ws.player = null; pl.ws.close(); } catch {} } }
  rooms.delete(room.id);
}

// 玩家对象 -> 所属房间
function roomOf(p) {
  for (const [, room] of rooms) if (room.players.get(p.id) === p) return room;
  return null;
}

function handleDisconnect(ws) {
  const p = ws.player;
  if (!p) return;
  const room = roomOf(p);
  if (!room) return;
  p.connected = false;
  p.ws = null;
  p.disconnectTimer = setTimeout(() => removePlayer(p, 'timeout'), RECONNECT_TIMEOUT_MS);
  if (p.isHost) transferHost(room, p);
  broadcast(room, { type: 'playerLeft', id: p.id, temporary: true });
  broadcastPlayers(room);
}

function removePlayer(p, reason) {
  const room = roomOf(p);
  if (!room) return;
  if (p.disconnectTimer) { clearTimeout(p.disconnectTimer); p.disconnectTimer = null; }
  const wasHost = p.isHost;
  room.players.delete(p.id);
  if (p.ws) { p.ws.player = null; }
  if (room.players.size === 0) {
    rooms.delete(room.id);
    return;
  }
  if (wasHost) transferHost(room, null);
  broadcast(room, { type: 'playerLeft', id: p.id });
  broadcastPlayers(room);
  checkEnd(room);
}

function transferHost(room, leaving) {
  // 找到第一个仍连接且非 leaving 的玩家作为新房主
  let next = null;
  for (const p of room.players.values()) {
    if (p === leaving) continue;
    if (p.connected) { next = p; break; }
  }
  if (!next) for (const p of room.players.values()) { if (p !== leaving) { next = p; break; } }
  for (const p of room.players.values()) p.isHost = (p === next);
  if (next) broadcast(room, { type: 'hostChanged', host: next.id });
}

function broadcastPlayers(room) {
  const players = [...room.players.values()].map(playerSummary);
  broadcast(room, { type: 'players', players, host: hostId(room), count: players.length, max: MAX_PLAYERS });
}

// ---- 怪物 AI（服务端权威，A* 寻路追逐最近存活玩家） ----
function updateMonster(room, dt) {
  const m = room.monster;
  const alive = [...room.players.values()].filter(p => p.alive && !p.escaped && p.connected);
  if (alive.length === 0) return;

  // 选最近目标
  let target = null, best = Infinity;
  for (const p of alive) {
    const d = (p.x - m.x) ** 2 + (p.z - m.z) ** 2;
    if (d < best) { best = d; target = p; }
  }
  if (!target) return;

  const now = Date.now();
  if (now >= m.repathAt) {
    m.path = findPath(room.nav, m.x, m.z, target.x, target.z);
    m.repathAt = now + 300;
  }

  let dx, dz;
  if (m.path && m.path.length) {
    const wp = m.path[0];
    dx = wp.x - m.x; dz = wp.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) { m.path.shift(); return; }
    const step = Math.min(MONSTER_SPEED * dt, d);
    m.x += (dx / d) * step; m.z += (dz / d) * step;
  } else {
    dx = target.x - m.x; dz = target.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.001) return;
    const step = Math.min(MONSTER_SPEED * dt, d);
    m.x += (dx / d) * step; m.z += (dz / d) * step;
  }
}

// ---- A* 网格寻路 ----
function heuristic(c1, r1, c2, r2) { return Math.abs(c1 - c2) + Math.abs(r1 - r2); }

function findPath(nav, x, z, tx, tz) {
  const { walkable, ROWS, COLS } = nav;
  const s = worldToCell(x, z);
  const t = worldToCell(tx, tz);
  const sc = clamp(s.c, 0, COLS - 1), sr = clamp(s.r, 0, ROWS - 1);
  const tc = clamp(t.c, 0, COLS - 1), tr = clamp(t.r, 0, ROWS - 1);
  if (!walkable[sr][sc] || !walkable[tr][tc]) return null;
  const start = sr * COLS + sc, goal = tr * COLS + tc;
  if (start === goal) return null;

  const gScore = new Map([[start, 0]]);
  const cameFrom = new Map();
  const open = [{ k: start, f: heuristic(sc, sr, tc, tr) }];
  const closed = new Set();

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.k === goal) break;
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    const c = cur.k % COLS, r = Math.floor(cur.k / COLS);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      if (!walkable[nr][nc]) continue;
      const nk = nr * COLS + nc;
      if (closed.has(nk)) continue;
      const ng = gScore.get(cur.k) + 1;
      if (!gScore.has(nk) || ng < gScore.get(nk)) {
        gScore.set(nk, ng);
        cameFrom.set(nk, cur.k);
        open.push({ k: nk, f: ng + heuristic(nc, nr, tc, tr) });
      }
    }
  }

  if (!cameFrom.has(goal)) return null; // 无路径（地图不连通等情况）
  const cells = [];
  let cur = goal;
  while (cur !== start) {
    cells.push(cur);
    const prev = cameFrom.get(cur);
    if (prev === undefined) break;
    cur = prev;
  }
  cells.reverse();
  return cells.map(k => {
    const c = k % COLS, r = Math.floor(k / COLS);
    return { x: c * TILE + TILE / 2, z: r * TILE + TILE / 2 };
  });
}

// ---- 胜负判定 ----
function checkEnd(room) {
  if (room.over || !room.started) return;
  const players = [...room.players.values()];
  const stillPlaying = players.filter(p => p.alive && !p.escaped);
  if (stillPlaying.length === 0 || room.timeLeft <= 0) {
    room.over = true;
    room.started = false;
    const reason = stillPlaying.length === 0 ? 'all_dead' : 'time';
    const winners = players.filter(p => p.escaped || (p.alive && !p.escaped)).map(p => p.id);
    broadcast(room, { type: 'game_end', winners, reason });
    broadcastPlayers(room);
  }
}

// ---- 20Hz 主循环 ----
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastTick = now;
  for (const [, room] of rooms) {
    if (!room.started || room.over) continue;
    updateMonster(room, dt);

    // 抓人判定
    for (const p of room.players.values()) {
      if (!p.alive || p.escaped || !p.connected) continue;
      if (Math.hypot(p.x - room.monster.x, p.z - room.monster.z) < CATCH_RADIUS) {
        p.alive = false;
        broadcast(room, { type: 'playerDead', id: p.id });
        broadcastPlayers(room);
      }
    }

    // 计时
    if (GAME_TIME_LIMIT > 0) {
      room.timeLeft = Math.max(0, room.timeLeft - dt);
    }
    checkEnd(room);

    // 广播状态
    const state = {
      type: 'state',
      players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, alive: p.alive, escaped: p.escaped })),
      monster: { x: room.monster.x, z: room.monster.z },
      timeLeft: Math.ceil(room.timeLeft),
    };
    broadcast(room, state);
  }
}, TICK_MS);

httpServer.listen(PORT, () => {
  console.log('暗夜逃生 · 联机服务器已启动');
  console.log('  网页入口：http://服务器IP:' + PORT);
  console.log('  每房上限：' + MAX_PLAYERS + ' 人（第 ' + (MAX_PLAYERS + 1) + ' 人会被拒绝）');
  console.log('  怪物 AI：服务端权威 A* 追逐');
});
