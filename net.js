import * as THREE from 'three';

const COLORS = { alive: 0x4a6a9a, dead: 0x551111, escaped: 0x2f9e5f };

// ============================================================
// 联机客户端：连接服务器、房间管理、位置同步、渲染其他玩家
// ============================================================
export class Net {
  constructor(scene) {
    this.scene = scene;
    this.ws = null;
    this.connected = false;
    this.selfId = null;
    this.roomId = null;
    this.token = null;
    this.isHost = false;
    this.name = '玩家';
    this.others = new Map(); // id -> { group, bodyMat }
    this.lastSend = 0;

    // 回调
    this.onJoined = null;     // (msg) => {}
    this.onRejoined = null;   // (msg) => {}
    this.onError = null;      // (text) => {}
    this.onPlayers = null;    // (players, host) => {}
    this.onStart = null;      // (msg) => {}
    this.onState = null;      // (msg) => {}
    this.onPlayerDead = null; // (id) => {}
    this.onPlayerEscaped = null; // (id) => {}
    this.onGameEnd = null;    // (msg) => {}
    this.onHostChanged = null; // (hostId) => {}
    this.onRoomClosed = null; // (reason) => {}
    this.onChat = null;       // (msg) => {}
    this.onClose = null;      // () => {} 意外断开
  }

  connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.onopen = () => { this.ws = ws; this.connected = true; resolve(); };
      ws.onerror = () => reject(new Error('连接失败，检查服务器地址和端口'));
      ws.onclose = () => {
        const was = this.connected;
        this.connected = false;
        this._clearOthers();
        if (was && this.onClose) this.onClose();
      };
      ws.onmessage = (e) => { try { this._onMessage(JSON.parse(e.data)); } catch {} };
    });
  }

  createRoom(name, mapIndex) { this.name = name; this._send({ type: 'create', name, mapIndex }); }
  joinRoom(roomId, name) { this.name = name; this._send({ type: 'join', roomId, name }); }
  reconnect(roomId, playerId, token) { this._send({ type: 'reconnect', roomId, playerId, token }); }
  startGame() { this._send({ type: 'start' }); }
  chat(text) { this._send({ type: 'chat', text }); }
  sendEscape() { this._send({ type: 'escape' }); }
  closeRoom() { this._send({ type: 'close_room' }); }
  leave() { this._send({ type: 'leave' }); this.dispose(); }

  sendMove(x, z, yaw) {
    const now = performance.now();
    if (now - this.lastSend < 50) return; // 20Hz
    this.lastSend = now;
    this._send({ type: 'move', x, z, yaw });
  }

  _send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }

  _onMessage(msg) {
    switch (msg.type) {
      case 'joined':
        this.selfId = msg.self; this.roomId = msg.roomId; this.token = msg.token;
        this.isHost = (msg.host === msg.self);
        this._syncPlayers(msg.players);
        if (this.onJoined) this.onJoined(msg);
        break;
      case 'rejoined':
        this.selfId = msg.self; this.roomId = msg.roomId; this.token = msg.token;
        this.isHost = (msg.host === msg.self);
        this._syncPlayers(msg.players);
        if (this.onRejoined) this.onRejoined(msg);
        break;
      case 'players':
        this.isHost = (msg.host === this.selfId);
        this._syncPlayers(msg.players);
        if (this.onPlayers) this.onPlayers(msg.players, msg.host);
        break;
      case 'playerJoined':
        this._addOther(msg.player.id, msg.player.name);
        if (this.onPlayers) this.onPlayers(null, null);
        break;
      case 'playerLeft':
        this._removeOther(msg.id);
        break;
      case 'state':
        if (this.onState) this.onState(msg);
        break;
      case 'playerDead':
        this._setOtherState(msg.id, 'dead');
        if (this.onPlayerDead) this.onPlayerDead(msg.id);
        break;
      case 'playerEscaped':
        this._setOtherState(msg.id, 'escaped');
        if (this.onPlayerEscaped) this.onPlayerEscaped(msg.id);
        break;
      case 'hostChanged':
        this.isHost = (msg.host === this.selfId);
        if (this.onHostChanged) this.onHostChanged(msg.host);
        break;
      case 'start':
        if (this.onStart) this.onStart(msg);
        break;
      case 'game_end':
        if (this.onGameEnd) this.onGameEnd(msg);
        break;
      case 'room_closed':
        if (this.onRoomClosed) this.onRoomClosed(msg.reason);
        break;
      case 'chat':
        if (this.onChat) this.onChat(msg);
        break;
      case 'error':
        if (this.onError) this.onError(msg.msg);
        break;
    }
  }

  _syncPlayers(players) {
    if (!players) return;
    const ids = new Set();
    for (const p of players) {
      ids.add(p.id);
      if (p.id === this.selfId) continue;
      this._addOther(p.id, p.name);
      this._setOtherState(p.id, p.escaped ? 'escaped' : (p.alive ? 'alive' : 'dead'));
    }
    for (const id of [...this.others.keys()]) if (!ids.has(id)) this._removeOther(id);
  }

  _addOther(id, name) {
    if (this.others.has(id)) { this._updateLabel(id, name); return; }
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: COLORS.alive, roughness: 0.7 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.0, 4, 8), bodyMat);
    body.position.y = 0.9;
    body.castShadow = true;
    group.add(body);
    const label = this._makeLabel(name || id);
    label.position.y = 2.0;
    group.add(label);
    group.position.set(0, 0, 0);
    this.scene.add(group);
    this.others.set(id, { group, bodyMat, label });
  }

  _updateLabel(id, name) {
    const o = this.others.get(id);
    if (!o) return;
    const canvas = o.label.material.map.image;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff'; ctx.font = '30px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(name || id, 128, 42);
    o.label.material.map.needsUpdate = true;
  }

  _makeLabel(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.font = '30px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, 128, 42);
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex }));
    sprite.scale.set(1.8, 0.45, 1);
    return sprite;
  }

  _setOtherState(id, state) {
    const o = this.others.get(id);
    if (!o) return;
    o.bodyMat.color.setHex(COLORS[state] || COLORS.alive);
  }

  _moveOther(id, x, z, yaw) {
    let o = this.others.get(id);
    if (!o) { this._addOther(id, id); o = this.others.get(id); }
    o.group.position.set(x, 0, z);
    o.group.rotation.y = yaw || 0;
  }

  _removeOther(id) {
    const o = this.others.get(id);
    if (!o) return;
    this.scene.remove(o.group);
    this.others.delete(id);
  }

  _clearOthers() {
    for (const id of [...this.others.keys()]) this._removeOther(id);
  }

  dispose() {
    this._clearOthers();
    if (this.ws) { try { this.ws.close(); } catch {} }
    this.ws = null; this.connected = false;
  }
}
