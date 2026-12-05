import { sfx } from './audio.js';
import { applyAction, cleanName, createMatch, homeFacing } from './engine.js';
import { createNet } from './net.js';
import { createBoard } from './render.js';
import { APP_VERSION } from './version.js';
import { projectView, screenDir, worldDirFromScreen } from './view.js';

const $ = (sel) => document.querySelector(sel);
const SESSION_KEY = 'fujin-session-v1';
const NAME_KEY = 'fujin-name';

const app = {
  mode: 'title',
  role: null,
  net: null,
  match: null,
  view: null,
  viewSeat: 0,
  roster: [],
  lobby: [],
  busy: false,
  announced: false,
};

const ui = {
  mode: 'move',
  dir: 0,
  ghost: null,
};

const board = createBoard($('#board'));
board.setHandlers({
  onCell: (cell) => onCell(cell),
  onWall: (edge) => onWall(edge),
});

new ResizeObserver(() => {
  if (!$('#screen-game').hidden) board.resize();
}).observe($('.board-frame'));

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function showScreen(id) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = true;
  document.getElementById(id).hidden = false;
}

function setStatus(sel, msg, kind = 'info') {
  const el = $(sel);
  if (!el) return;
  el.textContent = msg || '';
  el.dataset.kind = kind || 'info';
}

function curtainOpen() {
  return !$('#curtain').hidden;
}

function showCurtain(title, detail, button, onOk) {
  $('#curtain-title').textContent = title;
  $('#curtain-detail').textContent = detail || '';
  $('#curtain-go').textContent = button;
  $('#curtain').hidden = false;
  $('#curtain-go').onclick = () => {
    $('#curtain').hidden = true;
    onOk?.();
  };
}

function readSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}

function writeSession(data) {
  try {
    if (!data) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch { /* ignore */ }
}

function savedName() {
  try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
}

function rememberName(name) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
}

function showRules(show) {
  $('#rules').hidden = !show;
}

function syncMute() {
  $('#btn-mute').textContent = sfx.muted ? '音なし' : '音あり';
}

function noteViewChange(prev, next) {
  if (!prev) return;
  if (prev.phase !== 'over' && next.phase === 'over') sfx.win();
  if (prev.you !== next.you) {
    if (prev.phase !== 'play' && next.phase === 'play') sfx.start();
    return;
  }
  const walls = (v) => v.walls.v.length + v.walls.h.length;
  if (walls(next) > walls(prev)) sfx.wall();
  else if (next.self.x !== prev.self.x || next.self.y !== prev.self.y) sfx.move();
  else if (next.self.dir !== prev.self.dir && next.self.x != null) sfx.rot();
  else if (
    next.opponent.seen && prev.opponent.x != null
    && (next.opponent.x !== prev.opponent.x || next.opponent.y !== prev.opponent.y)
  ) sfx.move();
  if (prev.phase !== 'play' && next.phase === 'play') sfx.start();
}

function showView(view) {
  const prev = app.view;
  app.view = view;
  noteViewChange(prev, view);
  if (view.phase !== 'deploy' || view.self.deployed) {
    ui.ghost = null;
    board.setGhost(null);
  } else {
    board.setGhost(ui.ghost);
  }
  if (ui.mode === 'wall' && !view.canWall) ui.mode = 'move';
  board.setMode(ui.mode);
  board.setView(view);
  paint(view);
  if (prev && prev.phase === 'deploy' && view.phase === 'play') {
    const name = view.first === view.you ? view.self.name : view.opponent.name;
    toast(`先攻は${name}`);
  }
}

function paint(view) {
  $('#hint').textContent = view.hint;
  $('#you-card').dataset.seat = String(view.you);
  $('#opp-card').dataset.seat = String(view.you ^ 1);
  $('#you-card [data-name]').textContent = view.self.name;
  $('#opp-card [data-name]').textContent = view.opponent.name;
  $('#opp-card [data-sub]').textContent = opponentSub(view);
  $('#turn-flag').textContent = view.phase === 'play'
    ? (view.yourTurn ? 'あなたの手番' : '相手の手番')
    : (view.phase === 'deploy' ? '配置' : '終局');
  $('#deploy-controls').hidden = view.phase !== 'deploy';
  $('#play-controls').hidden = view.phase !== 'play';
  $('#result').hidden = view.phase !== 'over';
  if (view.phase === 'over') {
    const win = view.winner === view.you;
    $('#result-title').textContent = win ? '封鎖' : '封鎖された';
    $('#result-sub').textContent = view.hint;
  }
  $('#btn-swap-view').hidden = !(app.mode === 'hotseat' && view.phase === 'over');
  $('#btn-again').hidden = app.mode === 'guest';
  $('#btn-undo-over').hidden = !view.canUndo || view.phase !== 'over';
  const waiting = view.phase === 'deploy' && view.self.deployed;
  for (const btn of document.querySelectorAll('[data-screen-dir]')) {
    const dir = Number(btn.dataset.screenDir);
    btn.setAttribute('aria-pressed', screenDir(view.you, ui.dir) === dir ? 'true' : 'false');
    btn.disabled = waiting;
  }
  $('#btn-confirm').disabled = waiting || !ui.ghost;
  $('#btn-undeploy').disabled = !view.self.deployed;
  $('#btn-tool-wall').disabled = !view.canWall;
  $('#btn-tool-wall').setAttribute('aria-pressed', ui.mode === 'wall' ? 'true' : 'false');
  $('#btn-rot-l').disabled = !view.canRot;
  $('#btn-rot-r').disabled = !view.canRot;
  $('#btn-move').disabled = !view.canMove;
  $('#btn-undo').disabled = !view.canUndo;
  $('#btn-end').disabled = !view.canEnd;
  $('#tool-note').textContent = ui.mode === 'wall'
    ? '黄色い境目を押すと壁を置きます。届かない場所は赤くなります。'
    : '緑のマスが前進先です。壁を置くときは「壁を置く」を押してから境目を選びます。';
  const log = $('#log');
  log.replaceChildren();
  for (const line of view.log) {
    const li = document.createElement('li');
    li.textContent = line.text;
    log.appendChild(li);
  }
  const pill = app.mode === 'hotseat'
    ? '同じ画面'
    : (app.net?.roomCode ? `部屋 ${app.net.roomCode}` : 'オンライン');
  $('#room-pill').textContent = pill;
}

function opponentSub(view) {
  if (view.phase === 'deploy') return view.opponent.deployed ? '配置済み' : '配置中';
  if (view.opponent.seen) return '視界にとらえている';
  return '見えていない';
}

function onCell(cell) {
  const view = app.view;
  if (!view || curtainOpen()) return;
  if (view.phase === 'deploy') {
    if (view.self.deployed) return;
    if (cell.y < view.home.minY || cell.y > view.home.maxY) {
      toast('手前5行に置いてください');
      sfx.deny();
      return;
    }
    ui.ghost = { x: cell.x, y: cell.y, dir: ui.dir };
    board.setGhost(ui.ghost);
    $('#btn-confirm').disabled = false;
    return;
  }
  if (
    view.phase === 'play'
    && ui.mode !== 'wall'
    && view.canMove
    && view.forward
    && cell.x === view.forward.x
    && cell.y === view.forward.y
  ) {
    act({ type: 'move' });
  }
}

function onWall(edge) {
  const view = app.view;
  if (!view || curtainOpen() || view.phase !== 'play' || ui.mode !== 'wall') return;
  act({ type: 'wall', orient: edge.orient, x: edge.x, y: edge.y });
}

function act(action) {
  if (curtainOpen()) return;
  if (app.mode === 'hotseat') return localAct(action);
  if (app.mode === 'host') return hostAct(action);
  if (app.mode === 'guest') return sendAction(action);
}

function hostAct(action) {
  if (!app.match) return;
  const result = applyAction(app.match, 0, action);
  if (!result.ok) {
    toast(result.error);
    sfx.deny();
    return;
  }
  publish();
}

function sendAction(action) {
  if (app.busy) return;
  if (!app.net?.connected) {
    toast('ホストに届きませんでした。再接続を試してください');
    return;
  }
  app.busy = true;
  clearTimeout(app.busyTimer);
  app.busyTimer = setTimeout(() => { app.busy = false; }, 4000);
  const sent = app.net.sendToHost({ type: 'action', action });
  if (!sent) {
    app.busy = false;
    toast('ホストに届きませんでした。再接続を試してください');
  }
}

function localAct(action) {
  const seat = app.viewSeat;
  const result = applyAction(app.match, seat, action);
  if (!result.ok) {
    toast(result.error);
    sfx.deny();
    return;
  }
  if (result.events?.includes('start')) {
    const first = app.match.players[app.match.first];
    showCurtain(`${first.name}の先攻です`, '端末を渡してから盤面を開いてください。', '盤面を開く', () => {
      app.viewSeat = app.match.first;
      ui.dir = app.match.players[app.viewSeat].dir;
      ui.ghost = null;
      showView(projectView(app.match, app.viewSeat));
    });
    return;
  }
  if (action.type === 'deploy' && app.match.phase === 'deploy') {
    const other = seat ^ 1;
    const name = app.match.players[other].name;
    showCurtain(`${name}の配置です`, '相手に端末を渡してから開いてください。位置は見えないままです。', '配置する', () => {
      app.viewSeat = other;
      ui.dir = homeFacing(other);
      ui.ghost = null;
      showView(projectView(app.match, other));
    });
    return;
  }
  if (action.type === 'end' && app.match.phase === 'play' && app.match.current !== seat) {
    const name = app.match.players[app.match.current].name;
    showCurtain(`${name}のターンです`, '端末を渡してから盤面を開いてください。', '盤面を開く', () => {
      app.viewSeat = app.match.current;
      ui.dir = app.match.players[app.viewSeat].dir;
      ui.ghost = null;
      showView(projectView(app.match, app.viewSeat));
    });
    return;
  }
  showView(projectView(app.match, app.viewSeat));
}

function publish() {
  if (!app.match || app.mode !== 'host') return;
  const mine = projectView(app.match, 0);
  const theirs = projectView(app.match, 1);
  showView(mine);
  const peerId = app.roster[1]?.peerId;
  if (peerId && app.net) app.net.sendTo(peerId, { type: 'state', view: theirs });
  saveHostSession();
}

function saveHostSession() {
  if (app.mode !== 'host' || !app.net) return;
  writeSession({
    role: 'host',
    room: app.net.roomCode,
    name: app.roster[0]?.name || '',
    match: app.match,
    roster: app.roster,
    lobby: app.lobby,
  });
}

function saveGuestSession() {
  if (app.mode !== 'guest' || !app.net) return;
  writeSession({
    role: 'guest',
    room: app.net.roomCode,
    name: app.roster[1]?.name || app.view?.self?.name || '',
    seat: 1,
  });
}

function startHotseat(name0, name1) {
  app.mode = 'hotseat';
  app.match = createMatch({ names: [name0, name1] });
  app.viewSeat = 0;
  ui.dir = homeFacing(0);
  ui.ghost = null;
  ui.mode = 'move';
  app.announced = false;
  showScreen('screen-game');
  $('#net-status').textContent = '';
  requestAnimationFrame(() => board.resize());
  showCurtain(
    `${app.match.players[0].name}の配置です`,
    '手前5行のマスを選び、向きを決めて確定します。',
    '配置する',
    () => showView(projectView(app.match, 0)),
  );
}

async function openLobby(role) {
  app.role = role;
  app.mode = role;
  showScreen('screen-lobby');
  $('#lobby-heading').textContent = role === 'host' ? '部屋を作る' : '部屋に入る';
  $('#lobby-lead').textContent = role === 'host'
    ? '部屋コードを相手に渡してください。2人そろったら配置を始めます。'
    : '相手の部屋コードを入れて接続します。配置が始まるまでここで待ちます。';
  $('#lobby-room-label').hidden = role === 'host';
  $('#btn-lobby-connect').textContent = role === 'host' ? '部屋作成' : '接続';
  $('#btn-lobby-start').hidden = role !== 'host';
  $('#btn-lobby-reconnect').hidden = role !== 'guest';
  $('#btn-lobby-dismantle').hidden = true;
  $('#code-box').hidden = true;
  const name = savedName();
  if (name) $('#lobby-name').value = name;
  renderLobby();
}

function renderLobby() {
  const list = $('#lobby-players');
  list.replaceChildren();
  for (const p of app.lobby) {
    const li = document.createElement('li');
    const dot = document.createElement('i');
    const span = document.createElement('span');
    span.textContent = `${p.name}${p.isHost ? '（ホスト）' : ''}`;
    li.append(dot, span);
    list.appendChild(li);
  }
  const start = $('#btn-lobby-start');
  if (app.role === 'host') start.disabled = app.lobby.length < 2 || !!app.match;
}

async function connectLobby() {
  const name = cleanName($('#lobby-name').value, app.role === 'host' ? 0 : 1);
  $('#lobby-name').value = name;
  rememberName(name);
  const roomInput = $('#lobby-room').value.trim().toUpperCase();
  if (app.role === 'guest' && roomInput.length < 4) {
    toast('部屋コードを入力してください');
    return;
  }
  if (app.role === 'guest' && app.net?.roomCode === roomInput) {
    await attemptGuestReconnect({ room: roomInput, name });
    return;
  }
  app.net?.destroy();
  app.net = null;
  app.match = null;
  if (app.role === 'host') {
    app.lobby = [{ name, peerId: null, isHost: true }];
    app.roster = [{ name, peerId: null }];
  }
  try {
    app.net = createNet({
      role: app.role,
      roomCode: app.role === 'guest' ? roomInput : undefined,
      onStatus: ({ msg, kind }) => {
        setStatus('#lobby-status', msg, kind);
        setStatus('#net-status', msg, kind);
      },
      onEvent: handleNetEvent,
    });
    const info = await app.net.start();
    $('#lobby-code-display').textContent = info.roomCode;
    $('#code-box').hidden = false;
    $('#btn-lobby-dismantle').hidden = app.role !== 'host';
    if (app.role === 'host') {
      app.lobby[0].peerId = info.peerId;
      app.roster[0].peerId = info.peerId;
      renderLobby();
      saveHostSession();
      setStatus('#lobby-status', `部屋 ${info.roomCode} を公開中`, 'ok');
    } else {
      app.mode = 'guest';
      const rejoin = readSession();
      const sent = app.net.sendToHost({
        type: 'hello',
        name,
        peerId: info.peerId,
        version: APP_VERSION,
        rejoinName: rejoin?.room === info.roomCode ? rejoin.name : name,
      });
      if (!sent) throw new Error('ホストへ送れませんでした');
    }
  } catch (err) {
    app.net?.destroy();
    app.net = null;
    setStatus('#lobby-status', err.message || String(err), 'error');
    toast(app.role === 'host' ? '部屋作成に失敗しました' : '接続に失敗しました');
  }
}

function dismantleRoom() {
  app.net?.destroy();
  app.net = null;
  app.match = null;
  app.lobby = [];
  app.roster = [];
  writeSession(null);
  $('#code-box').hidden = true;
  $('#btn-lobby-dismantle').hidden = true;
  renderLobby();
  setStatus('#lobby-status', '部屋を解体しました', 'info');
}

function beginDeploy() {
  if (app.mode !== 'host' || !app.net) return toast('先に部屋を作ってください');
  if (app.lobby.length < 2) return toast('相手の参加を待ってください');
  const host = app.lobby[0];
  const guest = app.lobby.find((p) => !p.isHost) || app.lobby[1];
  app.roster = [
    { name: host.name, peerId: host.peerId },
    { name: guest.name, peerId: guest.peerId },
  ];
  app.match = createMatch({ names: [app.roster[0].name, app.roster[1].name] });
  ui.dir = homeFacing(0);
  ui.ghost = null;
  ui.mode = 'move';
  showScreen('screen-game');
  requestAnimationFrame(() => {
    board.resize();
    publish();
  });
}

function handleNetEvent({ from, data }) {
  if (!data || typeof data !== 'object') return;
  if (app.mode === 'host' || app.role === 'host') handleHostEvent(from, data);
  else handleGuestEvent(data);
}

function handleHostEvent(from, data) {
  if (data.type === 'hello') {
    if (data.version !== APP_VERSION) {
      app.net.sendTo(from, {
        type: 'version_mismatch',
        hostVersion: APP_VERSION,
        clientVersion: data.version || '?',
      });
      return;
    }
    const name = cleanName(data.name, 1);
    if (app.match) {
      const wanted = cleanName(data.rejoinName || data.name, 1);
      const seat = app.roster.findIndex((r, i) => i > 0 && (r.name === wanted || r.name === name));
      if (seat < 0) {
        app.net.sendTo(from, { type: 'game_already' });
        return;
      }
      app.roster[seat].peerId = data.peerId || from;
      app.net.sendTo(app.roster[seat].peerId, {
        type: 'state',
        view: projectView(app.match, seat),
        rejoin: true,
      });
      toast(`${app.roster[seat].name} が再接続しました`);
      saveHostSession();
      return;
    }
    const known = app.lobby.find((p) => !p.isHost && (p.peerId === from || p.name === name));
    if (known) {
      known.peerId = data.peerId || from;
      known.name = name;
    } else if (app.lobby.filter((p) => !p.isHost).length >= 1) {
      app.net.sendTo(from, { type: 'lobby_full' });
      return;
    } else {
      app.lobby.push({ name, peerId: data.peerId || from, isHost: false });
    }
    renderLobby();
    broadcastLobby();
    saveHostSession();
    return;
  }
  if (data.type === 'action') {
    handleGuestAction(from, data);
    return;
  }
  if (data.type === 'peer_left') {
    if (!app.match) {
      app.lobby = app.lobby.filter((p) => p.peerId !== data.peerId);
      renderLobby();
      broadcastLobby();
      saveHostSession();
      return;
    }
    const who = app.roster.find((r) => r.peerId === data.peerId);
    if (who) toast(`${who.name} が切断しました。同じ名前で再接続できます`);
  }
}

function handleGuestAction(from, data) {
  if (!app.match) return;
  const seat = app.roster.findIndex((r) => r.peerId === from);
  if (seat < 0) return;
  const result = applyAction(app.match, seat, data.action);
  if (!result.ok) {
    app.net.sendTo(from, { type: 'reject', reason: result.error });
    return;
  }
  publish();
}

function broadcastLobby() {
  app.net?.broadcast({
    type: 'lobby_sync',
    players: app.lobby.map((p) => ({ name: p.name, isHost: !!p.isHost })),
  });
}

function handleGuestEvent(data) {
  if (data.type === 'version_mismatch') {
    toast(`バージョン不一致（部屋 v${data.hostVersion} / あなた v${data.clientVersion || APP_VERSION}）`);
    setStatus('#lobby-status', 'バージョンが合わないため入室できません', 'error');
    app.net?.destroy();
    app.net = null;
    return;
  }
  if (data.type === 'lobby_full') {
    toast('部屋は満員です');
    app.net?.destroy();
    app.net = null;
    return;
  }
  if (data.type === 'game_already') {
    toast('進行中の対局があります。同じ部屋コードと同じ名前で再接続してください');
    return;
  }
  if (data.type === 'lobby_sync') {
    app.lobby = data.players || [];
    if (!$('#screen-lobby').hidden) renderLobby();
    return;
  }
  if (data.type === 'back_lobby') {
    app.match = null;
    app.view = null;
    app.busy = false;
    showScreen('screen-lobby');
    toast('ロビーに戻りました');
    return;
  }
  if (data.type === 'host_left') {
    toast('ホストとの接続が切れました');
    const room = app.net?.roomCode || '';
    const name = app.view?.self?.name || $('#lobby-name').value || '';
    showScreen('screen-game');
    showCurtain(
      '接続が切れました',
      room ? `部屋 ${room} に、同じ名前で再接続できます。` : '同じ部屋コードで再接続できます。',
      '再接続',
      () => { attemptGuestReconnect({ room, name }); },
    );
    return;
  }
  if (data.type === 'reject') {
    app.busy = false;
    toast(data.reason || '操作が拒否されました');
    sfx.deny();
    return;
  }
  if (data.type === 'state') {
    app.busy = false;
    $('#curtain').hidden = true;
    if ($('#screen-game').hidden) {
      showScreen('screen-game');
      requestAnimationFrame(() => board.resize());
    }
    if (!app.view) ui.dir = homeFacing(data.view?.you ?? 1);
    showView(data.view);
    if (data.view?.self?.name) {
      app.roster[1] = { name: data.view.self.name, peerId: app.net?.peerId };
    }
    saveGuestSession();
    if (data.rejoin) toast('再接続しました');
  }
}

async function attemptGuestReconnect({ room, name }) {
  const roomCode = (room || app.net?.roomCode || '').toUpperCase();
  const nm = cleanName(name || savedName(), 1);
  if (roomCode.length < 4) {
    toast('部屋コードがありません');
    return;
  }
  rememberName(nm);
  app.role = 'guest';
  app.mode = 'guest';
  try {
    let info;
    if (app.net && app.net.role === 'guest' && app.net.roomCode === roomCode) {
      info = await app.net.reconnect();
    } else {
      app.net?.destroy();
      app.net = createNet({
        role: 'guest',
        roomCode,
        onStatus: ({ msg, kind }) => {
          setStatus('#lobby-status', msg, kind);
          setStatus('#net-status', msg, kind);
        },
        onEvent: handleNetEvent,
      });
      info = await app.net.start();
    }
    const sent = app.net.sendToHost({
      type: 'hello',
      name: nm,
      peerId: info.peerId,
      version: APP_VERSION,
      rejoinName: nm,
    });
    if (!sent) throw new Error('ホストへ送れませんでした');
    toast('再接続を要求しました');
  } catch (err) {
    setStatus('#net-status', err.message || String(err), 'error');
    toast('再接続に失敗しました');
  }
}

function backToTitle() {
  app.net?.destroy();
  app.net = null;
  app.match = null;
  app.view = null;
  app.lobby = [];
  app.mode = 'title';
  showScreen('screen-title');
  refreshResume();
}

function again() {
  if (app.mode === 'hotseat') {
    const n0 = app.match?.players[0]?.name || '灯';
    const n1 = app.match?.players[1]?.name || '蒼';
    $('#hot-name-0').value = n0;
    $('#hot-name-1').value = n1;
    showScreen('screen-hotseat');
    return;
  }
  if (app.mode === 'host') {
    app.match = null;
    ui.ghost = null;
    app.net?.broadcast({ type: 'back_lobby' });
    showScreen('screen-lobby');
    renderLobby();
    saveHostSession();
  }
}

function bootDemo(kind) {
  const match = createMatch({ names: ['灯', '蒼'] });
  match.phase = 'play';
  match.current = 0;
  match.first = 0;
  match.turnNo = 1;
  match.players[0].deployed = true;
  match.players[1].deployed = true;
  if (kind === 'seen') {
    Object.assign(match.players[0], { x: 5, y: 2, dir: 0 });
    Object.assign(match.players[1], { x: 4, y: 3, dir: 1 });
  } else if (kind === 'seal') {
    Object.assign(match.players[0], { x: 2, y: 2, dir: 0 });
    Object.assign(match.players[1], { x: 0, y: 0, dir: 0 });
    match.vWalls = ['1,0'];
    match.log.unshift({ seq: 1, text: 'あと一枚で封鎖できます' });
  } else {
    Object.assign(match.players[0], { x: 5, y: 2, dir: 0 });
    Object.assign(match.players[1], { x: 5, y: 8, dir: 2 });
    match.hWalls = ['5,3'];
  }
  app.mode = 'hotseat';
  app.match = match;
  app.viewSeat = 0;
  ui.dir = match.players[0].dir;
  ui.mode = 'move';
  showScreen('screen-game');
  $('#net-status').textContent = '確認用の局面';
  requestAnimationFrame(() => {
    board.resize();
    showView(projectView(match, 0));
  });
}

function refreshResume() {
  const session = readSession();
  const box = $('#resume-box');
  if (!session?.room) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $('#btn-resume').textContent = session.role === 'host'
    ? `部屋 ${session.room} を再開`
    : `部屋 ${session.room} に再接続`;
}

function bind() {
  $('#ver-title').textContent = APP_VERSION;
  $('#ver-lobby').textContent = APP_VERSION;
  syncMute();
  refreshResume();

  $('#btn-rules-title').onclick = () => showRules(true);
  $('#btn-rules').onclick = () => showRules(true);
  $('#btn-rules-close').onclick = () => showRules(false);
  $('#rules').addEventListener('click', (ev) => {
    if (ev.target === $('#rules')) showRules(false);
  });
  $('#btn-mute').onclick = () => {
    sfx.toggle();
    syncMute();
  };

  $('#btn-host').onclick = () => openLobby('host');
  $('#btn-guest').onclick = () => openLobby('guest');
  $('#btn-hotseat').onclick = () => {
    const saved = savedName();
    if (saved) $('#hot-name-0').value = saved;
    showScreen('screen-hotseat');
  };
  $('#btn-hot-back').onclick = () => showScreen('screen-title');
  $('#btn-hot-start').onclick = () => {
    const n0 = cleanName($('#hot-name-0').value || '灯', 0);
    const n1 = cleanName($('#hot-name-1').value || '蒼', 1);
    rememberName(n0);
    startHotseat(n0, n1);
  };

  $('#btn-lobby-back').onclick = () => {
    if (!app.match) backToTitle();
    else showScreen('screen-title');
  };
  $('#btn-lobby-connect').onclick = () => { connectLobby(); };
  $('#btn-lobby-dismantle').onclick = () => dismantleRoom();
  $('#btn-lobby-reconnect').onclick = () => {
    const name = cleanName($('#lobby-name').value, 1);
    const room = $('#lobby-room').value.trim().toUpperCase();
    attemptGuestReconnect({ room, name });
  };
  $('#btn-lobby-start').onclick = () => beginDeploy();
  $('#btn-copy-code').onclick = async () => {
    const code = $('#lobby-code-display').textContent;
    try {
      await navigator.clipboard.writeText(code);
      toast('部屋コードをコピーしました');
    } catch {
      toast(code);
    }
  };

  $('#btn-back-title').onclick = () => backToTitle();
  $('#btn-confirm').onclick = () => {
    if (!ui.ghost) return toast('マスを選んでください');
    act({ type: 'deploy', x: ui.ghost.x, y: ui.ghost.y, dir: ui.ghost.dir });
  };
  $('#btn-undeploy').onclick = () => act({ type: 'undeploy' });
  for (const btn of document.querySelectorAll('[data-screen-dir]')) {
    btn.onclick = () => {
      if (!app.view || app.view.phase !== 'deploy' || app.view.self.deployed) return;
      ui.dir = worldDirFromScreen(app.view.you, Number(btn.dataset.screenDir));
      if (ui.ghost) {
        ui.ghost.dir = ui.dir;
        board.setGhost(ui.ghost);
      }
      paint(app.view);
    };
  }
  $('#btn-tool-wall').onclick = () => {
    if (!app.view?.canWall) return;
    ui.mode = ui.mode === 'wall' ? 'move' : 'wall';
    board.setMode(ui.mode);
    paint(app.view);
  };
  $('#btn-rot-l').onclick = () => act({ type: 'rotate', turn: 'l' });
  $('#btn-rot-r').onclick = () => act({ type: 'rotate', turn: 'r' });
  $('#btn-move').onclick = () => act({ type: 'move' });
  $('#btn-undo').onclick = () => act({ type: 'undo' });
  $('#btn-undo-over').onclick = () => act({ type: 'undo' });
  $('#btn-end').onclick = () => act({ type: 'end' });
  $('#btn-again').onclick = () => again();
  $('#btn-swap-view').onclick = () => {
    if (app.mode !== 'hotseat' || app.match?.phase !== 'over') return;
    app.viewSeat ^= 1;
    showView(projectView(app.match, app.viewSeat));
  };

  $('#btn-resume').onclick = () => resume();
  $('#btn-discard').onclick = () => {
    writeSession(null);
    refreshResume();
  };

  window.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.target.closest('input, textarea, button')) return;
    if ($('#screen-game').hidden || curtainOpen() || !$('#rules').hidden) return;
    const view = app.view;
    if (!view) return;
    if (view.phase === 'play') {
      if (ev.key === 'ArrowUp') { ev.preventDefault(); act({ type: 'move' }); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); act({ type: 'rotate', turn: 'l' }); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); act({ type: 'rotate', turn: 'r' }); }
      else if (ev.key === 'w' || ev.key === 'W') {
        ev.preventDefault();
        if (view.canWall) {
          ui.mode = ui.mode === 'wall' ? 'move' : 'wall';
          board.setMode(ui.mode);
          paint(view);
        }
      } else if (ev.key === 'z' || ev.key === 'Z') { ev.preventDefault(); act({ type: 'undo' }); }
      else if (ev.key === 'Enter') { ev.preventDefault(); act({ type: 'end' }); }
    }
  });
}

async function resume() {
  const session = readSession();
  if (!session?.room) return;
  if (session.role === 'guest') {
    showScreen('screen-lobby');
    app.role = 'guest';
    $('#lobby-name').value = session.name || '';
    $('#lobby-room').value = session.room;
    $('#lobby-heading').textContent = '再接続';
    $('#lobby-room-label').hidden = false;
    await attemptGuestReconnect({ room: session.room, name: session.name });
    return;
  }
  app.role = 'host';
  app.mode = 'host';
  app.match = session.match || null;
  app.roster = session.roster || [];
  app.lobby = session.lobby || [];
  showScreen(app.match ? 'screen-game' : 'screen-lobby');
  try {
    app.net = createNet({
      role: 'host',
      roomCode: session.room,
      onStatus: ({ msg, kind }) => {
        setStatus('#lobby-status', msg, kind);
        setStatus('#net-status', msg, kind);
      },
      onEvent: handleNetEvent,
    });
    const info = await app.net.start();
    $('#lobby-code-display').textContent = info.roomCode;
    $('#code-box').hidden = false;
    if (app.roster[0]) app.roster[0].peerId = info.peerId;
    if (app.lobby[0]) app.lobby[0].peerId = info.peerId;
    if (app.match) {
      requestAnimationFrame(() => {
        board.resize();
        publish();
      });
      toast('部屋を再開しました。相手の再接続を待っています');
    } else {
      renderLobby();
    }
  } catch (err) {
    toast(err.message || '再開に失敗しました');
    showScreen('screen-title');
  }
}

bind();
const demo = new URLSearchParams(location.search).get('demo');
if (demo === 'vision' || demo === 'seen' || demo === 'seal') bootDemo(demo);
