import * as THREE from 'three';
import { Net } from './net.js';
import { MAPS, analyzeMap, TILE, WALL_H } from './maps.js';

// ============================================================
// 常量
// ============================================================
const EYE = 1.6;
const PLAYER_R = 0.35;
const WALK = 2.6;
const RUN = 4.8;
const MONSTER_SPEED_LOCAL = 3.0;   // 仅离线试玩用；联机由服务端权威
const CATCH_RADIUS = 1.1;
const ESCAPE_RADIUS = 2.0;
const ESCAPE_HOLD = 3.0;
const GAME_TIME_LIMIT = 300;

// ============================================================
// 场景 / 相机 / 渲染器
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x010203);
scene.fog = new THREE.Fog(0x010203, 4, 26);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 80);
camera.rotation.order = 'YXZ';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('game').appendChild(renderer.domElement);

const net = new Net(scene);

// ============================================================
// 灯光（昏暗 + 手电筒）
// ============================================================
scene.add(new THREE.AmbientLight(0x26303f, 0.6));
const fill = new THREE.DirectionalLight(0x3a4a5e, 0.15);
fill.position.set(4, 8, 2);
scene.add(fill);

const flashlight = new THREE.SpotLight(0xfff1c4, 3.6, 34, Math.PI / 7, 0.55, 1.4);
flashlight.castShadow = true;
flashlight.shadow.mapSize.set(1024, 1024);
flashlight.shadow.camera.near = 0.5;
flashlight.shadow.camera.far = 30;
scene.add(flashlight);
scene.add(flashlight.target);

// ============================================================
// 地图
// ============================================================
let walls = [];
let nav = null;
let exitPos = { x: 0, z: 0 };
let playerStart = { x: 0, z: 0 };
let monsterStart = { x: 0, z: 0 };
let exitDoor = null;
const mapGroup = new THREE.Group();
scene.add(mapGroup);

function gx(c) { return c * TILE + TILE / 2; }
function gz(r) { return r * TILE + TILE / 2; }

function buildMap(mi) {
  for (const c of [...mapGroup.children]) mapGroup.remove(c);
  const data = MAPS[mi];
  nav = analyzeMap(data);
  walls = nav.walls;
  playerStart = nav.playerStart; monsterStart = nav.monsterStart; exitPos = nav.exitPos;
  const ROWS = nav.ROWS, COLS = nav.COLS;

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(COLS * TILE, ROWS * TILE),
    new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((COLS * TILE) / 2, 0, (ROWS * TILE) / 2);
  floor.receiveShadow = true;
  mapGroup.add(floor);

  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(COLS * TILE, ROWS * TILE),
    new THREE.MeshStandardMaterial({ color: 0x0a0c0f, roughness: 1 })
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set((COLS * TILE) / 2, WALL_H, (ROWS * TILE) / 2);
  mapGroup.add(ceil);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.9 });
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (data.map[r][c] === '#') {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(TILE, WALL_H, TILE), wallMat);
        mesh.position.set(gx(c), WALL_H / 2, gz(r));
        mesh.castShadow = true; mesh.receiveShadow = true;
        mapGroup.add(mesh);
      }
    }
  }

  exitDoor = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 2.4, 0.2),
    new THREE.MeshBasicMaterial({ color: 0x2bff8a })
  );
  exitDoor.position.set(exitPos.x, 1.2, exitPos.z);
  mapGroup.add(exitDoor);
}

// ============================================================
// 怪物（渲染，位置来自服务端 / 离线本地）
// ============================================================
const monsterGroup = new THREE.Group();
const monsterBody = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.4, 1.4, 4, 8),
  new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.6 })
);
monsterBody.position.y = 0.9;
monsterBody.castShadow = true;
monsterGroup.add(monsterBody);
const eyeGeo = new THREE.SphereGeometry(0.08, 8, 8);
const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(-0.14, 1.25, -0.34);
const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(0.14, 1.25, -0.34);
monsterGroup.add(eyeL, eyeR);
scene.add(monsterGroup);

const monsterPos = new THREE.Vector3();
const monsterTarget = new THREE.Vector3();

// ============================================================
// 玩家状态
// ============================================================
let yaw = Math.PI, pitch = 0;
const playerPos = new THREE.Vector3();
let stamina = 100;
let alive = true, escaped = false;
let escapeProgress = 0;
let shake = 0;
let timeLeft = GAME_TIME_LIMIT;
let startTime = 0;

let mode = 'menu';       // menu | lobby | playing | over
let offline = false;
let isHost = false;
let currentMap = 0;
let players = [];        // [{id,name,alive,escaped}]
let hostId = null;

// ============================================================
// 输入（键盘/鼠标 + 触屏）
// ============================================================
const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
const keys = {};
let eHeld = false;
addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'KeyE') eHeld = true; });
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyE') eHeld = false; });

let locked = false;
renderer.domElement.addEventListener('click', () => {
  if (mode === 'playing' && !locked && !isTouch) renderer.domElement.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
});
document.addEventListener('mousemove', (e) => {
  if (!locked || mode !== 'playing') return;
  yaw -= e.movementX * 0.0022;
  pitch -= e.movementY * 0.0022;
  pitch = Math.max(-1.4, Math.min(1.4, pitch));
});

// —— 触屏状态 ——
let joyVX = 0, joyVY = 0;   // 摇杆方向 (-1..1)
let touchRun = false;        // 跑步开关
let touchAct = false;        // 交互按住
let joyTouchId = null, lookTouchId = null, lastLookX = 0, lastLookY = 0;

// ============================================================
// 碰撞
// ============================================================
function circleHitsWall(x, z, r) {
  for (const w of walls) {
    const cx = Math.max(w.minX, Math.min(x, w.maxX));
    const cz = Math.max(w.minZ, Math.min(z, w.maxZ));
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
function moveWithCollision(pos, dx, dz, r) {
  const nx = pos.x + dx;
  if (!circleHitsWall(nx, pos.z, r)) pos.x = nx;
  const nz = pos.z + dz;
  if (!circleHitsWall(pos.x, nz, r)) pos.z = nz;
}
function dist2D(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return Math.sqrt(dx * dx + dz * dz); }

// ============================================================
// DOM
// ============================================================
const vignette = document.getElementById('vignette');
const staBar = document.getElementById('sta');
const centerMsg = document.getElementById('center-msg');
const mapNameEl = document.getElementById('map-name');
const hintEl = document.getElementById('hint');
const roomInfo = document.getElementById('room-info');
const timerEl = document.getElementById('timer');
const playerListEl = document.getElementById('player-list');

const overlay = document.getElementById('overlay');
const overlaySub = document.getElementById('overlay-sub');
const playerNameIn = document.getElementById('player-name');
const serverUrlIn = document.getElementById('server-url');
const joinRoomIn = document.getElementById('join-room');
const btnCreate = document.getElementById('btn-create');
const btnJoin = document.getElementById('btn-join');
const btnOffline = document.getElementById('btn-offline');
const btnSettings = document.getElementById('btn-settings');
const settingsPanel = document.getElementById('settings-panel');
const netStatus = document.getElementById('net-status');
const mapSelect = document.getElementById('map-select');

const lobby = document.getElementById('lobby');
const lobbyRoom = document.getElementById('lobby-room');
const lobbyStatus = document.getElementById('lobby-status');
const lobbyPlayers = document.getElementById('lobby-players');
const btnStart = document.getElementById('btn-start');
const btnLeave = document.getElementById('btn-leave');

const chatBox = document.getElementById('chat-box');
const chatInput = document.getElementById('chat-input');

// 触屏控件
const touchUI = document.getElementById('touch-ui');
const joyBase = document.getElementById('joy-base');
const joyThumb = document.getElementById('joy-thumb');
const btnRun = document.getElementById('btn-run');
const btnAct = document.getElementById('btn-act');
const btnChat = document.getElementById('btn-chat');

function handleJoyMove(clientX, clientY) {
  const rect = joyBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const maxR = rect.width / 2 - 12;
  let dx = clientX - cx, dy = clientY - cy;
  const d = Math.hypot(dx, dy);
  if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
  joyVX = dx / maxR; joyVY = dy / maxR;
  joyThumb.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
}
function resetJoy() {
  joyVX = 0; joyVY = 0;
  joyThumb.style.transform = 'translate(0px,0px)';
}
function isOnButton(t) { return t.target && t.target.closest && t.target.closest('button'); }

document.addEventListener('touchstart', (e) => {
  if (mode !== 'playing') return;
  for (const t of e.changedTouches) {
    if (isOnButton(t)) continue;
    if (t.clientX < innerWidth * 0.5 && joyTouchId === null) {
      e.preventDefault();
      joyTouchId = t.identifier;
      handleJoyMove(t.clientX, t.clientY);
    } else if (lookTouchId === null) {
      lookTouchId = t.identifier;
      lastLookX = t.clientX; lastLookY = t.clientY;
    }
  }
}, { passive: false });

document.addEventListener('touchmove', (e) => {
  if (mode !== 'playing') return;
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      e.preventDefault();
      handleJoyMove(t.clientX, t.clientY);
    } else if (t.identifier === lookTouchId) {
      e.preventDefault();
      const dx = t.clientX - lastLookX, dy = t.clientY - lastLookY;
      lastLookX = t.clientX; lastLookY = t.clientY;
      yaw -= dx * 0.005;
      pitch -= dy * 0.005;
      pitch = Math.max(-1.4, Math.min(1.4, pitch));
    }
  }
}, { passive: false });

function endTouch(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) { joyTouchId = null; resetJoy(); }
    if (t.identifier === lookTouchId) lookTouchId = null;
  }
}
document.addEventListener('touchend', endTouch);
document.addEventListener('touchcancel', endTouch);

btnRun.addEventListener('pointerdown', (e) => { e.preventDefault(); touchRun = !touchRun; btnRun.classList.toggle('on', touchRun); });
btnAct.addEventListener('pointerdown', (e) => { e.preventDefault(); touchAct = true; });
btnAct.addEventListener('pointerup', () => { touchAct = false; });
btnAct.addEventListener('pointercancel', () => { touchAct = false; });
btnAct.addEventListener('pointerleave', () => { touchAct = false; });
btnChat.addEventListener('pointerdown', () => { openChat(); });

function openChat() {
  if (mode !== 'playing') return;
  if (locked) document.exitPointerLock();
  chatInput.style.display = 'block';
  chatInput.focus();
}

// ============================================================
// HUD / 提示
// ============================================================
function setBar(el, v) { el.style.width = Math.max(0, Math.min(100, v)) + '%'; }
let msgTimer = 0;
function centerMessage(txt, color = 0xff6b6b) {
  centerMsg.textContent = txt;
  centerMsg.style.color = '#' + color.toString(16).padStart(6, '0');
  centerMsg.style.opacity = 1;
  msgTimer = 1.8;
}

function renderPlayerLists() {
  const list = players.slice().sort((a, b) => (b.id === hostId ? 1 : 0) - (a.id === hostId ? 1 : 0));
  // 大厅列表
  lobbyPlayers.innerHTML = '';
  for (const p of list) {
    const div = document.createElement('div');
    div.className = 'p';
    const name = document.createElement('span');
    name.textContent = (p.id === net.selfId ? '你 · ' : '') + p.name + (p.id === hostId ? '（房主）' : '');
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = p.escaped ? '已逃生' : (p.alive ? '存活' : '已死亡');
    div.appendChild(name); div.appendChild(tag);
    lobbyPlayers.appendChild(div);
  }
  // 游戏内列表
  playerListEl.innerHTML = '';
  for (const p of list) {
    const div = document.createElement('div');
    div.className = 'p ' + (p.id === net.selfId ? 'me ' : '') + (p.escaped ? 'escaped' : (p.alive ? '' : 'dead')) + (p.id === hostId ? ' host' : '');
    div.textContent = p.name;
    playerListEl.appendChild(div);
  }
}

function fmtTime(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); }

function updateHUD() {
  setBar(staBar, stamina);
  timerEl.textContent = fmtTime(timeLeft);
}

// ============================================================
// 结果 / 返回
// ============================================================
function showResult(text) {
  mode = 'over';
  document.exitPointerLock();
  touchUI.classList.add('hidden');
  overlay.style.display = 'flex';
  lobby.style.display = 'none';
  overlaySub.textContent = text;
  netStatus.textContent = '';
}

function backToMenu(msg) {
  mode = 'menu';
  document.exitPointerLock();
  reconnectInfo = null;
  net.dispose();
  touchUI.classList.add('hidden');
  overlay.style.display = 'flex';
  lobby.style.display = 'none';
  overlaySub.textContent = '你在废弃医院醒来。逃出去，别被它抓到。';
  if (msg) netStatus.textContent = msg;
}

// ============================================================
// 开始游戏（本地）
// ============================================================
function startLocalGame() {
  buildMap(currentMap);
  alive = true; escaped = false; escapeProgress = 0; shake = 0;
  stamina = 100; timeLeft = GAME_TIME_LIMIT; startTime = performance.now();
  playerPos.set(playerStart.x, EYE, playerStart.z);
  monsterPos.set(monsterStart.x, 0, monsterStart.z);
  monsterTarget.copy(monsterPos);
  yaw = Math.PI; pitch = 0;
  mapNameEl.textContent = '地点：' + MAPS[currentMap].name;
  hintEl.textContent = isTouch
    ? '左摇杆移动 · 右屏拖动转视角 · 「跑」冲刺 · 「开门」逃生'
    : 'WASD 移动 · 鼠标看方向 · Shift 奔跑 · E 开门逃生 · 点击画面锁定视角';
  overlay.style.display = 'none';
  lobby.style.display = 'none';
  mode = 'playing';
  touchUI.classList.toggle('hidden', !isTouch);
  if (!isTouch) renderer.domElement.requestPointerLock();
}

// ============================================================
// 主循环
// ============================================================
const clock = new THREE.Clock();

function update(dt) {
  if (mode !== 'playing') return;

  // 移动（存活且未逃生）
  if (alive && !escaped) {
    const running = ((keys['ShiftLeft'] || keys['ShiftRight']) || touchRun) && stamina > 0;
    const speed = running ? RUN : WALK;
    let mx = 0, mz = 0;
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    if (keys['KeyW'] || keys['ArrowUp']) { mx += fwdX; mz += fwdZ; }
    if (keys['KeyS'] || keys['ArrowDown']) { mx -= fwdX; mz -= fwdZ; }
    if (keys['KeyD'] || keys['ArrowRight']) { mx += rightX; mz += rightZ; }
    if (keys['KeyA'] || keys['ArrowLeft']) { mx -= rightX; mz -= rightZ; }
    if (joyVX || joyVY) {
      mx += fwdX * (-joyVY) + rightX * joyVX;
      mz += fwdZ * (-joyVY) + rightZ * joyVX;
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      mx /= len; mz /= len;
      moveWithCollision(playerPos, mx * speed * dt, mz * speed * dt, PLAYER_R);
    }
    if (running && len > 0) stamina = Math.max(0, stamina - 18 * dt);
    else stamina = Math.min(100, stamina + 10 * dt);
    if (net.connected) net.sendMove(playerPos.x, playerPos.z, yaw);
  }

  // 怪物
  if (offline) {
    const mdx = playerPos.x - monsterPos.x, mdz = playerPos.z - monsterPos.z;
    const md = Math.hypot(mdx, mdz);
    if (md > 0.01) {
      const step = Math.min(MONSTER_SPEED_LOCAL * dt, md);
      moveWithCollision(monsterPos, (mdx / md) * step, (mdz / md) * step, 0.4);
    }
    if (alive && !escaped && dist2D(playerPos, monsterPos) < CATCH_RADIUS) {
      alive = false;
      showResult('你被抓住了。\n\n黑暗吞没了你的脚步声。');
      return;
    }
  } else {
    // 联机：插值趋近服务端位置
    monsterPos.x += (monsterTarget.x - monsterPos.x) * Math.min(1, dt * 12);
    monsterPos.z += (monsterTarget.z - monsterPos.z) * Math.min(1, dt * 12);
  }
  monsterGroup.position.set(monsterPos.x, 0, monsterPos.z);
  monsterGroup.lookAt(playerPos.x, 0.9, playerPos.z);

  // 恐怖氛围
  const md = dist2D(playerPos, monsterPos);
  if (md < 7) {
    vignette.style.background = 'radial-gradient(ellipse at center, transparent 32%, rgba(120,0,0,' + (1 - md / 7) * 0.75 + ') 100%)';
    shake = Math.max(shake, (1 - md / 7) * 0.15);
  } else {
    vignette.style.background = 'radial-gradient(ellipse at center, transparent 30%, rgba(0,0,0,0.8) 100%)';
  }

  // 逃生（本地蓄力显示，联机最终由服务端判定）
  if (alive && !escaped && dist2D(playerPos, exitPos) < ESCAPE_RADIUS) {
    if (eHeld || touchAct) {
      escapeProgress += dt;
      if (escapeProgress >= ESCAPE_HOLD) {
        escapeProgress = 0;
        if (offline) {
          escaped = true;
          showResult('逃出成功！\n\n这一次，它没抓到你。');
          return;
        } else {
          net.sendEscape();
        }
      } else {
        centerMessage('正在开门… ' + Math.ceil(ESCAPE_HOLD - escapeProgress) + ' 秒', 0x2bff8a);
      }
    } else if (escapeProgress > 0) {
      escapeProgress = Math.max(0, escapeProgress - dt * 2);
    }
  } else {
    escapeProgress = 0;
  }
  exitDoor.material.color.setHex(0x2bff8a);

  // 离线计时
  if (offline) {
    timeLeft = Math.max(0, timeLeft - dt);
    if (timeLeft <= 0 && alive && !escaped) {
      showResult('你坚持到了最后。\n\n活着，就是胜利。');
      return;
    }
  }

  if (shake > 0) shake = Math.max(0, shake - dt * 2);
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) centerMsg.style.opacity = 0; }

  updateHUD();
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mode === 'playing') update(dt);

  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
  camera.position.copy(playerPos);

  const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  flashlight.position.copy(playerPos);
  flashlight.target.position.copy(playerPos).add(dir);

  if (shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.06;
    camera.position.y += (Math.random() - 0.5) * shake * 0.06;
  }

  renderer.render(scene, camera);
}

// ============================================================
// 联机回调
// ============================================================
let reconnectInfo = null;
let reconnectTries = 0;

net.onJoined = (msg) => {
  isHost = (msg.host === msg.self);
  hostId = msg.host;
  players = msg.players || [];
  reconnectInfo = { url: serverUrlIn.value.trim() || autoUrl(), roomId: msg.roomId, playerId: msg.self, token: msg.token };
  reconnectTries = 0;
  roomInfo.textContent = '房间号：' + msg.roomId;
  showLobby();
};

net.onRejoined = (msg) => {
  isHost = (msg.host === msg.self);
  hostId = msg.host;
  players = msg.players || [];
  reconnectTries = 0;
  if (msg.started) {
    currentMap = msg.mapIndex;
    buildMap(currentMap);
    playerPos.set(msg.selfState.x, EYE, msg.selfState.z);
    yaw = msg.selfState.yaw; pitch = 0;
    alive = msg.selfState.alive; escaped = msg.selfState.escaped;
    offline = false;
    mapNameEl.textContent = '地点：' + MAPS[currentMap].name;
    overlay.style.display = 'none'; lobby.style.display = 'none';
    mode = 'playing';
  } else {
    showLobby();
  }
};

net.onPlayers = (plist, host) => {
  if (plist) players = plist;
  if (host != null) hostId = host;
  isHost = (hostId === net.selfId);
  renderPlayerLists();
  btnStart.style.display = isHost ? '' : 'none';
};

net.onStart = (msg) => {
  currentMap = msg.mapIndex;
  offline = false;
  startLocalGame();  // 用服务端地图重建并进入游戏（timeLeft 由 state 更新）
  timeLeft = msg.timeLimit || GAME_TIME_LIMIT;
};

net.onState = (msg) => {
  if (msg.monster) { monsterTarget.x = msg.monster.x; monsterTarget.z = msg.monster.z; }
  if (msg.players) {
    for (const p of msg.players) {
      if (p.id === net.selfId) continue;
      const o = net.others.get(p.id);
      if (o) { o.group.position.set(p.x, 0, p.z); o.group.rotation.y = p.yaw || 0; }
    }
    // 用 state 刷新列表（状态）
    players = msg.players.map(p => ({ id: p.id, name: p.name, alive: p.alive, escaped: p.escaped }));
    renderPlayerLists();
  }
  if (typeof msg.timeLeft === 'number') timeLeft = msg.timeLeft;
};

net.onPlayerDead = (id) => {
  if (id === net.selfId) { alive = false; centerMessage('你被抓住了！', 0xff2020); }
};
net.onPlayerEscaped = (id) => {
  if (id === net.selfId) { escaped = true; centerMessage('你已逃生！观战中…', 0x2bff8a); }
};
net.onGameEnd = (msg) => {
  const win = msg.winners.includes(net.selfId);
  showResult(win ? '胜利！你活了下来。\n\n黑暗没能留住你。' : '失败。\n\n这一次，它赢了。');
};
net.onHostChanged = (host) => { hostId = host; isHost = (host === net.selfId); renderPlayerLists(); };
net.onRoomClosed = (reason) => { backToMenu(reason || '房间已关闭'); };
net.onChat = (msg) => addChat(msg.name + '：' + msg.text);
net.onError = (text) => { netStatus.textContent = text; netStatus.style.color = '#ff6b6b'; };
net.onClose = () => {
  if (reconnectInfo && (mode === 'playing' || mode === 'lobby') && reconnectTries < 5) {
    reconnectTries++;
    setTimeout(tryReconnect, 1200);
  } else if (mode === 'playing' || mode === 'lobby') {
    backToMenu('连接已断开');
  }
};

function tryReconnect() {
  net.connect(reconnectInfo.url).then(() => {
    net.reconnect(reconnectInfo.roomId, reconnectInfo.playerId, reconnectInfo.token);
  }).catch(() => {
    if (reconnectTries < 5) setTimeout(tryReconnect, 1600);
    else backToMenu('无法重连');
  });
}

function showLobby() {
  mode = 'lobby';
  overlay.style.display = 'none';
  lobby.style.display = 'flex';
  lobbyRoom.textContent = '房间号：' + net.roomId;
  lobbyStatus.textContent = isHost ? '你是房主，等朋友加入后点「开始游戏」' : '等待房主开始…';
  btnStart.style.display = isHost ? '' : 'none';
  renderPlayerLists();
}

// ============================================================
// 菜单按钮
// ============================================================
function autoUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host; }
function showStatus(t) { netStatus.textContent = t; netStatus.style.color = '#9fb2c8'; }

for (let i = 0; i < MAPS.length; i++) {
  const opt = document.createElement('option');
  opt.value = i; opt.textContent = MAPS[i].name;
  mapSelect.appendChild(opt);
}
mapSelect.addEventListener('change', () => { currentMap = parseInt(mapSelect.value, 10); });

btnSettings.addEventListener('click', () => { settingsPanel.classList.toggle('hidden'); });

btnOffline.addEventListener('click', () => {
  offline = true;
  currentMap = parseInt(mapSelect.value, 10);
  startLocalGame();
});

btnCreate.addEventListener('click', async () => {
  const url = serverUrlIn.value.trim() || autoUrl();
  const name = playerNameIn.value.trim() || '玩家';
  localStorage.setItem('dread_escape_name', name);
  showStatus('正在连接…');
  try {
    await net.connect(url);
    showStatus('已连接，创建房间…');
    net.createRoom(name, parseInt(mapSelect.value, 10));
  } catch (e) {
    netStatus.textContent = e.message; netStatus.style.color = '#ff6b6b';
  }
});

btnJoin.addEventListener('click', async () => {
  const url = serverUrlIn.value.trim() || autoUrl();
  const room = joinRoomIn.value.trim();
  const name = playerNameIn.value.trim() || '玩家';
  if (!room) { showStatus('先填房间号'); return; }
  localStorage.setItem('dread_escape_name', name);
  showStatus('正在加入…');
  try {
    await net.connect(url);
    showStatus('已连接，加入房间 ' + room + '…');
    net.joinRoom(room, name);
  } catch (e) {
    netStatus.textContent = e.message; netStatus.style.color = '#ff6b6b';
  }
});

btnStart.addEventListener('click', () => { net.startGame(); });
btnLeave.addEventListener('click', () => { net.leave(); backToMenu('已退出房间'); });

// ============================================================
// 聊天
// ============================================================
function addChat(text) {
  const div = document.createElement('div');
  div.className = 'chat-line';
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
  while (chatBox.children.length > 6) chatBox.removeChild(chatBox.firstChild);
}
addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && mode === 'playing' && document.activeElement !== chatInput) {
    e.preventDefault();
    if (locked) document.exitPointerLock();
    chatInput.style.display = 'block';
    chatInput.focus();
  }
});
chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.code === 'Enter') {
    const t = chatInput.value.trim();
    if (t && net.connected) { net.chat(t); addChat('我：' + t); }
    chatInput.value = '';
    chatInput.style.display = 'none';
    chatInput.blur();
    if (mode === 'playing') renderer.domElement.requestPointerLock();
  } else if (e.code === 'Escape') {
    chatInput.value = '';
    chatInput.style.display = 'none';
    chatInput.blur();
    if (mode === 'playing') renderer.domElement.requestPointerLock();
  }
});

// ============================================================
// 初始化
// ============================================================
const savedName = localStorage.getItem('dread_escape_name');
if (savedName) playerNameIn.value = savedName;

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

buildMap(0);
playerPos.set(playerStart.x, EYE, playerStart.z);
monsterPos.set(monsterStart.x, 0, monsterStart.z);
monsterTarget.copy(monsterPos);
mapNameEl.textContent = '地点：' + MAPS[0].name;
updateHUD();

animate();
