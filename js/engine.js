/**
 * 封陣の規則。
 * 盤は 10×10。壁はマスとマスの境目。駒は 1 人 1 つで向きを持つ。
 * 状態は JSON にできるデータだけを持つ（ホストが権威として配る）。
 */

export const SIZE = 10;
export const HOME_ROWS = 5;
export const RANGE = 3;
export const SIGHT_DEPTH = 3;

/** 0 北 (+y)、1 東、2 南、3 西。北が盤の y 増加方向。 */
export const DIRS = [
  { dx: 0, dy: 1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: -1, dy: 0 },
];

export const DIR_NAMES = ['北', '東', '南', '西'];

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < SIZE && y < SIZE;
}

export function homeBand(seat) {
  return seat === 0
    ? { minY: 0, maxY: HOME_ROWS - 1 }
    : { minY: SIZE - HOME_ROWS, maxY: SIZE - 1 };
}

/** 相手側を向く初期向き。席 0 は北、席 1 は南。 */
export function homeFacing(seat) {
  return seat === 0 ? 0 : 2;
}

export function createMatch({ names = ['プレイヤー1', 'プレイヤー2'] } = {}) {
  return {
    phase: 'deploy',
    current: null,
    first: null,
    winner: null,
    reason: null,
    turnNo: 0,
    seq: 0,
    turnFlags: { wall: false, rot: false, move: false },
    history: [],
    vWalls: [],
    hWalls: [],
    lastWall: null,
    log: [],
    players: [0, 1].map((seat) => ({
      seat,
      name: cleanName(names[seat], seat),
      x: null,
      y: null,
      dir: homeFacing(seat),
      deployed: false,
    })),
  };
}

export function cleanName(name, seat = 0) {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return t || `プレイヤー${seat + 1}`;
}

function fail(error) {
  return { ok: false, error };
}

function pushLog(state, text) {
  state.log.unshift({ seq: state.seq, text });
  if (state.log.length > 40) state.log.length = 40;
}

function snapshot(state) {
  const copy = structuredClone(state);
  copy.history = [];
  return copy;
}

export function chebyshev(x0, y0, x1, y1) {
  return Math.max(Math.abs(x0 - x1), Math.abs(y0 - y1));
}

export function hasVWall(state, x, y) {
  return state.vWalls.includes(`${x},${y}`);
}

export function hasHWall(state, x, y) {
  return state.hWalls.includes(`${x},${y}`);
}

/** 直交に隣り合う 2 マスの境に壁があるか。 */
export function wallBetween(state, x1, y1, x2, y2) {
  if (y1 === y2 && Math.abs(x1 - x2) === 1) {
    return hasVWall(state, Math.max(x1, x2), y1);
  }
  if (x1 === x2 && Math.abs(y1 - y2) === 1) {
    return hasHWall(state, x1, Math.max(y1, y2));
  }
  return false;
}

/**
 * マス中心からマス中心への視線。
 * 壁の途中だけでなく、端や継ぎ目に触れる視線も遮る。
 * 正面の壁があるとき、その斜め前（左右マスのひとつ前）は見えない。
 * 壁と壁のあいだに隙間があれば、その開口からは奥が見える。
 */
export function hasLineOfSight(state, x0, y0, x1, y1) {
  if (x0 === x1 && y0 === y1) return true;
  const a = { x: x0 + 0.5, y: y0 + 0.5 };
  const b = { x: x1 + 0.5, y: y1 + 0.5 };
  for (const key of state.vWalls) {
    const [x, y] = key.split(',').map(Number);
    if (segmentsBlock(a, b, { x, y }, { x, y: y + 1 })) return false;
  }
  for (const key of state.hWalls) {
    const [x, y] = key.split(',').map(Number);
    if (segmentsBlock(a, b, { x, y }, { x: x + 1, y })) return false;
  }
  return true;
}

function segmentsBlock(a, b, c, d) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return false;
  const qx = c.x - a.x;
  const qy = c.y - a.y;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * ry - qy * rx) / denom;
  const eps = 1e-8;
  // 壁の端点（u = 0 または 1）も遮る。視線の始点だけは除外する。
  return t > eps && t < 1 - eps && u >= -eps && u <= 1 + eps;
}

/**
 * 正面の 3×3（奥行き 3、左右 1 ずつ）と、自身の左右マス。
 * 壁で視線が切れたマスは含まない。自身のマスは常に含む。
 */
export function visionCells(state, seat) {
  const p = state.players[seat];
  if (p.x == null || p.y == null) return [];
  const fwd = DIRS[p.dir];
  const right = DIRS[(p.dir + 1) % 4];
  const seen = new Set();
  const cells = [];
  const add = (x, y) => {
    if (!inBounds(x, y)) return;
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    if (!hasLineOfSight(state, p.x, p.y, x, y)) return;
    seen.add(key);
    cells.push({ x, y });
  };
  add(p.x, p.y);
  for (let depth = 1; depth <= SIGHT_DEPTH; depth++) {
    for (const lat of [-1, 0, 1]) {
      add(
        p.x + fwd.dx * depth + right.dx * lat,
        p.y + fwd.dy * depth + right.dy * lat,
      );
    }
  }
  add(p.x + right.dx, p.y + right.dy);
  add(p.x - right.dx, p.y - right.dy);
  return cells;
}

export function visionKeySet(state, seat) {
  return new Set(visionCells(state, seat).map((c) => `${c.x},${c.y}`));
}

/** 四方（盤外を含む）がふさがっている。相手の駒の占有は壁に数えない。 */
export function isSealed(state, seat) {
  const p = state.players[seat];
  if (p.x == null || p.y == null) return false;
  for (let dir = 0; dir < 4; dir++) {
    const nx = p.x + DIRS[dir].dx;
    const ny = p.y + DIRS[dir].dy;
    if (!inBounds(nx, ny)) continue;
    if (wallBetween(state, p.x, p.y, nx, ny)) continue;
    return false;
  }
  return true;
}

export function wallInRange(state, seat, orient, x, y) {
  const p = state.players[seat];
  if (p.x == null) return false;
  let d1;
  let d2;
  if (orient === 'v') {
    if (x < 1 || x > SIZE - 1 || y < 0 || y > SIZE - 1) return false;
    d1 = chebyshev(p.x, p.y, x - 1, y);
    d2 = chebyshev(p.x, p.y, x, y);
  } else if (orient === 'h') {
    if (y < 1 || y > SIZE - 1 || x < 0 || x > SIZE - 1) return false;
    d1 = chebyshev(p.x, p.y, x, y - 1);
    d2 = chebyshev(p.x, p.y, x, y);
  } else {
    return false;
  }
  return Math.min(d1, d2) <= RANGE;
}

export function listLegalWalls(state, seat) {
  const out = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 1; x < SIZE; x++) {
      if (wallPlaceable(state, seat, 'v', x, y)) out.push({ orient: 'v', x, y });
    }
  }
  for (let y = 1; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (wallPlaceable(state, seat, 'h', x, y)) out.push({ orient: 'h', x, y });
    }
  }
  return out;
}

function wallPlaceable(state, seat, orient, x, y) {
  if (!wallInRange(state, seat, orient, x, y)) return false;
  if (orient === 'v' && hasVWall(state, x, y)) return false;
  if (orient === 'h' && hasHWall(state, x, y)) return false;
  return true;
}

function occupant(state, x, y) {
  return state.players.find((p) => p.x === x && p.y === y) || null;
}

function checkWin(state, actor) {
  const opp = actor ^ 1;
  if (isSealed(state, opp)) {
    state.phase = 'over';
    state.winner = actor;
    state.reason = 'seal';
    pushLog(state, `${state.players[actor].name}が${state.players[opp].name}を封鎖した`);
    return;
  }
  if (isSealed(state, actor)) {
    state.phase = 'over';
    state.winner = opp;
    state.reason = 'self';
    pushLog(state, `${state.players[actor].name}は自分を封鎖した`);
  }
}

function beginPlay(state, rng) {
  const roll = rng();
  const first = roll < 0.5 ? 0 : 1;
  state.phase = 'play';
  state.first = first;
  state.current = first;
  state.turnNo = 1;
  state.turnFlags = { wall: false, rot: false, move: false };
  state.history = [];
  pushLog(state, `先攻は${state.players[first].name}`);
  pushLog(state, `${state.players[first].name}のターン`);
}

/**
 * @param {object} state
 * @param {0|1} seat 操作した席
 * @param {object} action
 * @param {{ rng?: () => number }} [opts]
 */
export function applyAction(state, seat, action, opts = {}) {
  if (!action || typeof action !== 'object') return fail('操作が不正です');
  if (seat !== 0 && seat !== 1) return fail('席が不正です');
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  if (action.type === 'undo') {
    if (state.phase !== 'play' && state.phase !== 'over') return fail('今はやり直せません');
    if (state.current !== seat) return fail('相手のターンです');
    if (!state.history.length) return fail('このターンの操作はありません');
    const prev = state.history.pop();
    const history = state.history;
    const seq = state.seq + 1;
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, prev);
    state.history = history;
    state.seq = seq;
    return { ok: true, state, events: ['undo'] };
  }

  if (state.phase === 'over') return fail('対局は終わっています');

  if (action.type === 'deploy') {
    if (state.phase !== 'deploy') return fail('今は配置できません');
    const p = state.players[seat];
    const x = action.x;
    const y = action.y;
    const dir = action.dir;
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(x, y)) {
      return fail('そのマスには置けません');
    }
    const band = homeBand(seat);
    if (y < band.minY || y > band.maxY) return fail('手前5行に置いてください');
    if (!Number.isInteger(dir) || dir < 0 || dir > 3) return fail('向きが不正です');
    const was = p.deployed;
    p.x = x;
    p.y = y;
    p.dir = dir;
    p.deployed = true;
    state.seq += 1;
    if (!was) pushLog(state, `${p.name}が配置を終えた`);
    const events = ['deploy'];
    if (state.players.every((pl) => pl.deployed)) {
      beginPlay(state, rng);
      events.push('start');
    }
    return { ok: true, state, events };
  }

  if (action.type === 'undeploy') {
    if (state.phase !== 'deploy') return fail('配置は確定しました');
    const p = state.players[seat];
    if (!p.deployed) return fail('まだ配置していません');
    p.x = null;
    p.y = null;
    p.dir = homeFacing(seat);
    p.deployed = false;
    state.seq += 1;
    pushLog(state, `${p.name}が配置をやり直している`);
    return { ok: true, state, events: ['undeploy'] };
  }

  if (state.phase !== 'play') return fail('対局が始まっていません');
  if (state.current !== seat) return fail('相手のターンです');

  if (action.type === 'end') {
    const name = state.players[seat].name;
    const next = seat ^ 1;
    state.current = next;
    state.turnNo += 1;
    state.turnFlags = { wall: false, rot: false, move: false };
    state.history = [];
    state.seq += 1;
    pushLog(state, `${state.players[next].name}のターン`);
    return { ok: true, state, events: ['end'], actorName: name };
  }

  if (action.type === 'wall') {
    if (state.turnFlags.wall) return fail('このターンはもう壁を置いています');
    const { orient, x, y } = action;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return fail('壁の位置が不正です');
    if (orient !== 'v' && orient !== 'h') return fail('壁の位置が不正です');
    if (!wallInRange(state, seat, orient, x, y)) return fail('駒から3マス以内の境目だけ置けます');
    if (orient === 'v' && hasVWall(state, x, y)) return fail('そこには既に壁があります');
    if (orient === 'h' && hasHWall(state, x, y)) return fail('そこには既に壁があります');
    state.history.push(snapshot(state));
    if (orient === 'v') state.vWalls.push(`${x},${y}`);
    else state.hWalls.push(`${x},${y}`);
    state.lastWall = { orient, x, y };
    state.turnFlags.wall = true;
    state.seq += 1;
    pushLog(state, `${state.players[seat].name}が壁を置いた`);
    checkWin(state, seat);
    return { ok: true, state, events: ['wall'] };
  }

  if (action.type === 'rotate') {
    if (state.turnFlags.rot) return fail('このターンはもう回転しています');
    if (action.turn !== 'l' && action.turn !== 'r') return fail('回転方向が不正です');
    state.history.push(snapshot(state));
    const p = state.players[seat];
    p.dir = action.turn === 'l' ? (p.dir + 3) % 4 : (p.dir + 1) % 4;
    state.turnFlags.rot = true;
    state.seq += 1;
    return { ok: true, state, events: ['rot'] };
  }

  if (action.type === 'move') {
    if (state.turnFlags.move) return fail('このターンはもう前進しています');
    const p = state.players[seat];
    const d = DIRS[p.dir];
    const nx = p.x + d.dx;
    const ny = p.y + d.dy;
    if (!inBounds(nx, ny) || wallBetween(state, p.x, p.y, nx, ny)) {
      return fail('前はふさがっています');
    }
    if (occupant(state, nx, ny)) return fail('前はふさがっています');
    state.history.push(snapshot(state));
    p.x = nx;
    p.y = ny;
    state.turnFlags.move = true;
    state.seq += 1;
    return { ok: true, state, events: ['move'] };
  }

  return fail('その操作はできません');
}
