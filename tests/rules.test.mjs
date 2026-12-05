import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAction,
  createMatch,
  hasLineOfSight,
  homeBand,
  isSealed,
  visionCells,
  wallInRange,
} from '../js/engine.js';
import { projectView, screenDir } from '../js/view.js';

function keysOf(cells) {
  return cells.map((c) => `${c.x},${c.y}`).sort();
}

function playAt(setup = {}) {
  const state = createMatch({ names: ['甲', '乙'] });
  state.phase = 'play';
  state.current = setup.current ?? 0;
  state.first = state.current;
  state.turnNo = 1;
  const p0 = { x: 5, y: 2, dir: 0, ...(setup.p0 || {}) };
  const p1 = { x: 5, y: 8, dir: 2, ...(setup.p1 || {}) };
  Object.assign(state.players[0], p0, { deployed: true });
  Object.assign(state.players[1], p1, { deployed: true });
  if (setup.v) state.vWalls = setup.v.slice();
  if (setup.h) state.hWalls = setup.h.slice();
  return state;
}

test('手前5行だけに配置できる', () => {
  const s = createMatch({ names: ['甲', '乙'] });
  assert.deepEqual(homeBand(0), { minY: 0, maxY: 4 });
  assert.deepEqual(homeBand(1), { minY: 5, maxY: 9 });
  assert.equal(applyAction(s, 0, { type: 'deploy', x: 3, y: 5, dir: 0 }).ok, false);
  assert.equal(applyAction(s, 1, { type: 'deploy', x: 1, y: 4, dir: 2 }).ok, false);
  assert.equal(applyAction(s, 0, { type: 'deploy', x: 2, y: 4, dir: 0 }).ok, true);
  assert.equal(s.phase, 'deploy');
  assert.equal(s.players[0].deployed, true);
});

test('両者の配置が揃うと乱数で先攻が決まる', () => {
  const s = createMatch({ names: ['甲', '乙'] });
  applyAction(s, 0, { type: 'deploy', x: 1, y: 0, dir: 0 });
  const started = applyAction(s, 1, { type: 'deploy', x: 8, y: 9, dir: 2 }, { rng: () => 0.9 });
  assert.equal(started.ok, true);
  assert.ok(started.events.includes('start'));
  assert.equal(s.phase, 'play');
  assert.equal(s.first, 1);
  assert.equal(s.current, 1);
  const early = createMatch();
  applyAction(early, 0, { type: 'deploy', x: 0, y: 0, dir: 0 });
  applyAction(early, 1, { type: 'deploy', x: 0, y: 9, dir: 2 }, { rng: () => 0 });
  assert.equal(early.first, 0);
});

test('配置完了まで相手の座標はビューに出ない', () => {
  const s = createMatch({ names: ['甲', '乙'] });
  applyAction(s, 0, { type: 'deploy', x: 4, y: 1, dir: 0 });
  const view = projectView(s, 1);
  assert.equal(view.opponent.deployed, true);
  assert.equal(view.opponent.seen, false);
  assert.equal(view.opponent.x, null);
  assert.equal(view.opponent.y, null);
  assert.equal(JSON.stringify(view).includes('"x":4'), false);
});

test('開いた盤の視界は正面3×3と左右', () => {
  const s = playAt();
  assert.deepEqual(keysOf(visionCells(s, 0)), [
    '4,2', '4,3', '4,4', '4,5',
    '5,2',
    '5,3', '5,4', '5,5',
    '6,2', '6,3', '6,4', '6,5',
  ]);
});

test('正面の壁は斜め前も隠し、左右の隣だけ残る', () => {
  const s = playAt({ h: ['5,3'] });
  assert.deepEqual(keysOf(visionCells(s, 0)), ['4,2', '5,2', '6,2']);
  assert.equal(hasLineOfSight(s, 5, 2, 4, 3), false);
  assert.equal(hasLineOfSight(s, 5, 2, 6, 3), false);
  assert.equal(hasLineOfSight(s, 5, 2, 5, 3), false);
});

test('前方三マスを壁にしても、左右のひとつ前は見えない', () => {
  const s = playAt({ h: ['4,3', '5,3', '6,3'] });
  const seen = new Set(keysOf(visionCells(s, 0)));
  for (const key of ['4,3', '5,3', '6,3', '4,4', '5,4', '6,4', '4,5', '5,5', '6,5']) {
    assert.equal(seen.has(key), false, key);
  }
  assert.equal(seen.has('4,2'), true);
  assert.equal(seen.has('6,2'), true);
});

test('壁の切れ目からは奥が見え、壁の正面は見えない', () => {
  const s = playAt({ h: ['4,3', '6,3'] });
  const seen = new Set(keysOf(visionCells(s, 0)));
  assert.equal(seen.has('5,3'), true);
  assert.equal(seen.has('5,4'), true);
  assert.equal(seen.has('5,5'), true);
  assert.equal(seen.has('4,3'), false);
  assert.equal(seen.has('6,3'), false);
});

test('横を向いたときも正面の壁は斜め前を隠す', () => {
  const s = playAt({ p0: { x: 5, y: 5, dir: 1 }, v: ['6,5'] });
  const seen = new Set(keysOf(visionCells(s, 0)));
  assert.equal(seen.has('6,5'), false);
  assert.equal(seen.has('6,6'), false);
  assert.equal(seen.has('6,4'), false);
  assert.equal(seen.has('5,6'), true);
  assert.equal(seen.has('5,4'), true);
});

test('左右の壁は隣マスと、その斜め前を隠す', () => {
  const s = playAt({ v: ['5,2'] });
  const seen = new Set(keysOf(visionCells(s, 0)));
  assert.equal(seen.has('4,2'), false);
  assert.equal(seen.has('4,3'), false);
  assert.equal(seen.has('6,2'), true);
  assert.equal(seen.has('5,3'), true);
});

test('視界の外の相手は座標ごと伏せ、中に入れば向きまで見える', () => {
  const hidden = playAt({ p1: { x: 5, y: 8, dir: 2 } });
  const hv = projectView(hidden, 0);
  assert.equal(hv.opponent.seen, false);
  assert.equal(hv.opponent.x, null);
  assert.equal(hv.fog, true);

  const shown = playAt({ p1: { x: 4, y: 3, dir: 1 } });
  const sv = projectView(shown, 0);
  assert.equal(sv.opponent.seen, true);
  assert.equal(sv.opponent.x, 4);
  assert.equal(sv.opponent.y, 3);
  assert.equal(sv.opponent.dir, 1);

  const walled = playAt({ p1: { x: 5, y: 4, dir: 2 }, h: ['5,3'] });
  const wv = projectView(walled, 0);
  assert.equal(wv.opponent.seen, false);
  assert.equal(wv.opponent.x, null);
  assert.ok(wv.walls.h.includes('5,3'));
});

test('壁は3マス以内の境目に1ターン1枚、壊せない', () => {
  const s = playAt();
  assert.equal(wallInRange(s, 0, 'h', 5, 5), true);
  assert.equal(wallInRange(s, 0, 'h', 5, 6), true);
  assert.equal(wallInRange(s, 0, 'h', 5, 7), false);
  assert.equal(applyAction(s, 0, { type: 'wall', orient: 'h', x: 5, y: 8 }).ok, false);
  assert.equal(applyAction(s, 0, { type: 'wall', orient: 'h', x: 5, y: 5 }).ok, true);
  assert.equal(applyAction(s, 0, { type: 'wall', orient: 'v', x: 5, y: 2 }).ok, false);
  assert.equal(applyAction(s, 0, { type: 'wall', orient: 'h', x: 5, y: 5 }).ok, false);
  assert.equal(s.hWalls.includes('5,5'), true);
});

test('前進は正面だけ。回転は90度を1回。順番はどちらでもよい', () => {
  const movedFirst = playAt();
  assert.equal(applyAction(movedFirst, 0, { type: 'move' }).ok, true);
  assert.deepEqual([movedFirst.players[0].x, movedFirst.players[0].y], [5, 3]);
  assert.equal(applyAction(movedFirst, 0, { type: 'move' }).ok, false);
  assert.equal(applyAction(movedFirst, 0, { type: 'rotate', turn: 'l' }).ok, true);
  assert.equal(movedFirst.players[0].dir, 3);
  assert.equal(applyAction(movedFirst, 0, { type: 'rotate', turn: 'r' }).ok, false);

  const turnedFirst = playAt();
  applyAction(turnedFirst, 0, { type: 'rotate', turn: 'r' });
  applyAction(turnedFirst, 0, { type: 'move' });
  assert.equal(turnedFirst.players[0].dir, 1);
  assert.deepEqual([turnedFirst.players[0].x, turnedFirst.players[0].y], [6, 2]);
});

test('壁と盤外は前進を止める', () => {
  const walled = playAt({ h: ['5,3'] });
  assert.equal(applyAction(walled, 0, { type: 'move' }).ok, false);
  const edge = playAt({ p0: { x: 0, y: 2, dir: 3 } });
  assert.equal(applyAction(edge, 0, { type: 'move' }).ok, false);
});

test('正面にいる相手は見えていて、そのマスには進めない', () => {
  const s = playAt({ p1: { x: 5, y: 3, dir: 2 } });
  const view = projectView(s, 0);
  assert.equal(view.opponent.seen, true);
  assert.equal(view.canMove, false);
  assert.equal(view.forwardBlock, 'unit');
  assert.equal(applyAction(s, 0, { type: 'move' }).ok, false);
});

test('四方を壁か盤端でふさぐと勝ち。自分をふさぐと負け。壁は戻せる', () => {
  const s = playAt({
    current: 0,
    p0: { x: 1, y: 1, dir: 0 },
    p1: { x: 0, y: 0, dir: 0 },
    v: ['1,0'],
  });
  assert.equal(isSealed(s, 1), false);
  const placed = applyAction(s, 0, { type: 'wall', orient: 'h', x: 0, y: 1 });
  assert.equal(placed.ok, true);
  assert.equal(isSealed(s, 1), true);
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, 0);
  assert.equal(s.reason, 'seal');
  assert.equal(projectView(s, 0).canUndo, true);
  assert.equal(projectView(s, 1).canUndo, false);
  assert.equal(applyAction(s, 0, { type: 'undo' }).ok, true);
  assert.equal(s.phase, 'play');
  assert.equal(s.winner, null);
  assert.equal(isSealed(s, 1), false);

  const self = playAt({
    p0: { x: 0, y: 0, dir: 1 },
    v: ['1,0'],
  });
  const lost = applyAction(self, 0, { type: 'wall', orient: 'h', x: 0, y: 1 });
  assert.equal(lost.ok, true);
  assert.equal(self.winner, 1);
  assert.equal(self.reason, 'self');
});

test('ターンを終えると相手だけが操作でき、やり直しはターンをまたがない', () => {
  const s = playAt();
  applyAction(s, 0, { type: 'rotate', turn: 'r' });
  assert.equal(applyAction(s, 1, { type: 'end' }).ok, false);
  assert.equal(applyAction(s, 0, { type: 'end' }).ok, true);
  assert.equal(s.current, 1);
  assert.equal(applyAction(s, 0, { type: 'move' }).ok, false);
  assert.equal(applyAction(s, 1, { type: 'undo' }).ok, false);
  assert.equal(applyAction(s, 1, { type: 'move' }).ok, true);
  assert.equal(s.players[1].y, 7);
});

test('相手ターンのビューに合法手の壁リストを出さない', () => {
  const s = playAt();
  const view = projectView(s, 1);
  assert.equal(view.yourTurn, false);
  assert.equal(view.legalWalls.length, 0);
  assert.equal(view.canMove, false);
});

test('終局すると霧が晴れ、相手の位置が戻る', () => {
  const s = playAt({ p1: { x: 9, y: 9, dir: 0 } });
  s.phase = 'over';
  s.winner = 0;
  s.reason = 'seal';
  const view = projectView(s, 0);
  assert.equal(view.fog, false);
  assert.equal(view.opponent.seen, true);
  assert.equal(view.opponent.x, 9);
});

test('画面上の向きは席1で180度回る', () => {
  assert.equal(screenDir(0, 0), 0);
  assert.equal(screenDir(1, 2), 0);
  assert.equal(screenDir(1, 1), 3);
});
