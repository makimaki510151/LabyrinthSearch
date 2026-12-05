/**
 * 席ごとの公開ビュー。
 * 相手の駒は視界に入っているときだけ座標を載せる。壁は常に全部載せる。
 */

import {
  DIRS,
  homeBand,
  homeFacing,
  isSealed,
  listLegalWalls,
  visionCells,
  visionKeySet,
  wallBetween,
  inBounds,
} from './engine.js';

/**
 * 画面上の向き。0 上、1 右、2 下、3 左。
 * 席 1 は盤を 180 度回している。
 */
export function screenDir(seat, worldDir) {
  if (seat === 0) return worldDir;
  return [2, 3, 0, 1][worldDir];
}

export function worldDirFromScreen(seat, screen) {
  return screenDir(seat, screen);
}

export function projectView(state, seat) {
  const you = state.players[seat];
  const opp = state.players[seat ^ 1];
  const phase = state.phase;
  const yourTurn = phase === 'play' && state.current === seat;
  const keys = you.x == null ? new Set() : visionKeySet(state, seat);
  const seen = phase === 'over'
    ? opp.x != null
    : phase === 'play' && opp.x != null && keys.has(`${opp.x},${opp.y}`);

  let forward = null;
  let forwardBlock = null;
  if (you.x != null && phase !== 'deploy') {
    const d = DIRS[you.dir];
    const nx = you.x + d.dx;
    const ny = you.y + d.dy;
    if (!inBounds(nx, ny)) {
      forwardBlock = 'edge';
    } else if (wallBetween(state, you.x, you.y, nx, ny)) {
      forward = { x: nx, y: ny };
      forwardBlock = 'wall';
    } else if (opp.x === nx && opp.y === ny) {
      forward = { x: nx, y: ny };
      forwardBlock = 'unit';
    } else {
      forward = { x: nx, y: ny };
      forwardBlock = null;
    }
  }

  const canMove = yourTurn && !state.turnFlags.move && forwardBlock == null;
  const canRot = yourTurn && !state.turnFlags.rot;
  const canWall = yourTurn && !state.turnFlags.wall;
  const canEnd = yourTurn;
  const canUndo = state.history.length > 0 && (yourTurn || (phase === 'over' && state.current === seat));

  const opponent = {
    name: opp.name,
    deployed: !!opp.deployed,
    seen: !!seen,
    x: seen ? opp.x : null,
    y: seen ? opp.y : null,
    dir: seen ? opp.dir : null,
  };

  return {
    phase,
    you: seat,
    yourTurn,
    current: state.current,
    first: state.first,
    winner: state.winner,
    reason: state.reason,
    turnNo: state.turnNo,
    seq: state.seq,
    self: {
      name: you.name,
      x: you.x,
      y: you.y,
      dir: you.dir,
      deployed: !!you.deployed,
      facing: homeFacing(seat),
    },
    opponent,
    walls: {
      v: state.vWalls.slice(),
      h: state.hWalls.slice(),
    },
    lastWall: state.lastWall ? { ...state.lastWall } : null,
    visible: phase === 'over'
      ? fullBoard()
      : visionCells(state, seat),
    fog: phase === 'play',
    home: homeBand(seat),
    flags: { ...state.turnFlags },
    legalWalls: canWall ? listLegalWalls(state, seat) : [],
    forward,
    forwardBlock,
    canMove,
    canRot,
    canWall,
    canEnd,
    canUndo,
    sealedSelf: phase !== 'deploy' && isSealed(state, seat),
    log: state.log.slice(0, 12),
    hint: hintText(state, seat, { yourTurn, seen }),
  };
}

function fullBoard() {
  const cells = [];
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) cells.push({ x, y });
  }
  return cells;
}

function hintText(state, seat, { yourTurn }) {
  if (state.phase === 'deploy') {
    if (!state.players[seat].deployed) return '手前5行に駒を置き、向きを決めて確定';
    return '相手の配置を待っています';
  }
  if (state.phase === 'over') {
    if (state.winner === seat) return '勝ちです。相手を封鎖しました';
    if (state.reason === 'self' && state.winner !== seat) return '自分を封鎖してしまいました';
    return '封鎖されて負けです';
  }
  if (!yourTurn) return '相手のターンです';
  const f = state.turnFlags;
  const bits = [
    f.wall ? '壁済' : '壁可',
    f.rot ? '回転済' : '回転可',
    f.move ? '前進済' : '前進可',
  ];
  return `あなたのターン（${bits.join(' ・ ')}）`;
}
