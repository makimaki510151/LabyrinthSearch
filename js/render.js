/** 盤面キャンバス。各席は自分の陣地が下になるように描く。 */

import { screenDir } from './view.js';

const SIZE = 10;

export function createBoard(canvas) {
  const ctx = canvas.getContext('2d');
  let view = null;
  let mode = 'move';
  let ghost = null;
  let hover = null;
  let geom = null;
  let handlers = {};

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    geom = measure(w, h);
    draw();
  }

  function measure(w, h) {
    const pad = Math.max(10, Math.min(w, h) * 0.03);
    const size = Math.min(w, h) - pad * 2;
    const cell = size / SIZE;
    return {
      w,
      h,
      cell,
      ox: (w - size) / 2,
      oy: (h - size) / 2,
    };
  }

  function cellScreen(seat, x, y) {
    if (seat === 0) return { c: x, r: SIZE - 1 - y };
    return { c: SIZE - 1 - x, r: y };
  }

  function screenToWorld(seat, c, r) {
    if (seat === 0) return { x: c, y: SIZE - 1 - r };
    return { x: SIZE - 1 - c, y: r };
  }

  function cellRect(seat, x, y) {
    const { c, r } = cellScreen(seat, x, y);
    return {
      x: geom.ox + c * geom.cell,
      y: geom.oy + r * geom.cell,
      w: geom.cell,
      h: geom.cell,
      c,
      r,
    };
  }

  function edgeSegment(seat, orient, x, y) {
    if (orient === 'v') {
      const a = cellScreen(seat, x - 1, y);
      const b = cellScreen(seat, x, y);
      const left = a.c < b.c ? a : b;
      const px = geom.ox + (left.c + 1) * geom.cell;
      const py = geom.oy + a.r * geom.cell;
      return { x1: px, y1: py, x2: px, y2: py + geom.cell };
    }
    const a = cellScreen(seat, x, y - 1);
    const b = cellScreen(seat, x, y);
    const top = a.r < b.r ? a : b;
    const py = geom.oy + (top.r + 1) * geom.cell;
    const px = geom.ox + a.c * geom.cell;
    return { x1: px, y1: py, x2: px + geom.cell, y2: py };
  }

  function draw() {
    if (!geom) return;
    const { w, h } = geom;
    ctx.clearRect(0, 0, w, h);
    const wood = ctx.createLinearGradient(0, 0, w, h);
    wood.addColorStop(0, '#5c4032');
    wood.addColorStop(0.5, '#3d291f');
    wood.addColorStop(1, '#4e3528');
    ctx.fillStyle = wood;
    ctx.fillRect(0, 0, w, h);
    if (!view) return;

    const seat = view.you;
    const visible = new Set((view.visible || []).map((c) => `${c.x},${c.y}`));
    const cell = geom.cell;

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const r = cellRect(seat, x, y);
        const grain = ((x * 13 + y * 7) % 5) - 2;
        const inHome = y >= view.home.minY && y <= view.home.maxY;
        const lit = !view.fog || visible.has(`${x},${y}`);
        ctx.fillStyle = lit
          ? `rgb(${92 + grain}, ${64 + grain}, ${46 + grain})`
          : `rgb(${48 + grain}, ${32 + grain}, ${24 + grain})`;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        if (view.phase === 'deploy' && inHome) {
          ctx.fillStyle = 'rgba(240, 186, 74, 0.16)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        } else if (view.phase === 'deploy' && !inHome) {
          ctx.fillStyle = 'rgba(7, 9, 14, 0.42)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
        if (view.fog && lit && !(x === view.self.x && y === view.self.y)) {
          ctx.fillStyle = 'rgba(255, 214, 150, 0.13)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
        if (view.fog && !lit) {
          ctx.fillStyle = 'rgba(8, 10, 14, 0.58)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
        if (mode === 'wall' && view.self.x != null && inRange(view.self, x, y)) {
          ctx.fillStyle = 'rgba(240, 186, 74, 0.06)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
      }
    }

    if (view.forward && view.yourTurn && mode !== 'wall' && view.forwardBlock == null) {
      const r = cellRect(seat, view.forward.x, view.forward.y);
      ctx.fillStyle = 'rgba(126, 196, 138, 0.35)';
      ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
    }

    if (ghost && view.phase === 'deploy') {
      const r = cellRect(seat, ghost.x, ghost.y);
      ctx.fillStyle = 'rgba(240, 186, 74, 0.28)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }

    ctx.strokeStyle = 'rgba(244, 226, 196, 0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(geom.ox + i * cell, geom.oy);
      ctx.lineTo(geom.ox + i * cell, geom.oy + SIZE * cell);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(geom.ox, geom.oy + i * cell);
      ctx.lineTo(geom.ox + SIZE * cell, geom.oy + i * cell);
      ctx.stroke();
    }

    const front = view.home.maxY;
    const frontEdge = seat === 0 ? front + 1 : view.home.minY;
    ctx.strokeStyle = 'rgba(240, 186, 74, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const yLine = geom.oy + (seat === 0 ? (SIZE - frontEdge) * cell : frontEdge * cell);
    ctx.moveTo(geom.ox, yLine);
    ctx.lineTo(geom.ox + SIZE * cell, yLine);
    ctx.stroke();

    drawWalls(seat, cell);
    drawTokens(seat, cell, visible);
  }

  function tokenColors(forSeat) {
    if (forSeat === 0) return { fill: '#f0b429', ink: '#3a2508' };
    return { fill: '#2ec4b6', ink: '#04221f' };
  }

  function inRange(self, x, y) {
    return Math.max(Math.abs(self.x - x), Math.abs(self.y - y)) <= 3;
  }

  function drawWalls(seat, cell) {
    const legal = new Set((view.legalWalls || []).map((w) => `${w.orient}:${w.x},${w.y}`));
    for (const key of view.walls.v) {
      const [x, y] = key.split(',').map(Number);
      strokeWall(edgeSegment(seat, 'v', x, y), wallStyle(view.lastWall, 'v', x, y), Math.max(4, cell * 0.18));
    }
    for (const key of view.walls.h) {
      const [x, y] = key.split(',').map(Number);
      strokeWall(edgeSegment(seat, 'h', x, y), wallStyle(view.lastWall, 'h', x, y), Math.max(4, cell * 0.18));
    }
    const width = Math.max(4, cell * 0.16);
    if (mode === 'wall') {
      for (const id of legal) {
        const [orient, rest] = id.split(':');
        const [x, y] = rest.split(',').map(Number);
        const hot = hover && hover.kind === 'wall' && hover.orient === orient && hover.x === x && hover.y === y;
        strokeWall(
          edgeSegment(seat, orient, x, y),
          hot ? '#ffe08a' : 'rgba(240, 186, 74, 0.8)',
          hot ? width * 1.35 : width * 0.85,
          true,
        );
      }
      if (hover?.kind === 'wall' && !legal.has(`${hover.orient}:${hover.x},${hover.y}`)) {
        strokeWall(edgeSegment(seat, hover.orient, hover.x, hover.y), 'rgba(226, 91, 69, 0.85)', width, true);
      }
    }
  }

  function wallStyle(last, orient, x, y) {
    if (last && last.orient === orient && last.x === x && last.y === y) return '#e25b45';
    return '#f4efe4';
  }

  function strokeWall(seg, color, width, dashed) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    if (dashed) ctx.setLineDash([Math.max(4, width), Math.max(3, width * 0.7)]);
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawTokens(seat, cell, visible) {
    const mine = tokenColors(seat);
    const theirs = tokenColors(seat ^ 1);
    if (view.self.x != null && (view.phase !== 'deploy' || view.self.deployed)) {
      drawToken(seat, view.self.x, view.self.y, view.self.dir, mine.fill, mine.ink, false, cell);
    } else if (ghost && view.phase === 'deploy') {
      drawToken(seat, ghost.x, ghost.y, ghost.dir, mine.fill, mine.ink, true, cell);
    }
    const opp = view.opponent;
    if (opp && opp.seen && opp.x != null && (view.phase === 'over' || visible.has(`${opp.x},${opp.y}`))) {
      drawToken(seat, opp.x, opp.y, opp.dir, theirs.fill, theirs.ink, false, cell);
    }
  }

  function drawToken(seat, x, y, dir, fill, ink, ghosted, cell) {
    const r = cellRect(seat, x, y);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const ang = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][screenDir(seat, dir)];
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.globalAlpha = ghosted ? 0.85 : 1;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cell * 0.3, 0);
    ctx.lineTo(-cell * 0.2, cell * 0.22);
    ctx.lineTo(-cell * 0.08, 0);
    ctx.lineTo(-cell * 0.2, -cell * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function pointerPos(ev) {
    const rect = canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function hitCell(px, py) {
    if (!view || !geom) return null;
    const c = Math.floor((px - geom.ox) / geom.cell);
    const r = Math.floor((py - geom.oy) / geom.cell);
    if (c < 0 || r < 0 || c >= SIZE || r >= SIZE) return null;
    return screenToWorld(view.you, c, r);
  }

  function nearestEdge(px, py) {
    if (!view || !geom) return null;
    const seat = view.you;
    let best = null;
    let bestD = geom.cell * 0.38;
    const consider = (orient, x, y) => {
      const seg = edgeSegment(seat, orient, x, y);
      const d = distToSeg(px, py, seg);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'wall', orient, x, y };
      }
    };
    for (let y = 0; y < SIZE; y++) {
      for (let x = 1; x < SIZE; x++) consider('v', x, y);
    }
    for (let y = 1; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) consider('h', x, y);
    }
    return best;
  }

  canvas.addEventListener('pointermove', (ev) => {
    if (!view) return;
    const p = pointerPos(ev);
    const next = mode === 'wall' && view.phase === 'play'
      ? nearestEdge(p.x, p.y)
      : null;
    const changed = !sameHover(hover, next);
    hover = next;
    canvas.style.cursor = next ? 'pointer' : 'crosshair';
    if (changed) draw();
  });

  canvas.addEventListener('pointerdown', (ev) => {
    if (!view) return;
    const p = pointerPos(ev);
    if (mode === 'wall' && view.phase === 'play') {
      const edge = nearestEdge(p.x, p.y);
      if (edge) handlers.onWall?.(edge);
      return;
    }
    const cell = hitCell(p.x, p.y);
    if (cell) handlers.onCell?.(cell);
  });

  function setView(next) {
    view = next;
    if (!geom) resize();
    else draw();
  }

  return {
    resize,
    setView,
    setMode(next) {
      mode = next;
      hover = null;
      draw();
    },
    setGhost(next) {
      ghost = next;
      draw();
    },
    setHandlers(next) {
      handlers = next || {};
    },
  };
}

function sameHover(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.orient === b.orient && a.x === b.x && a.y === b.y;
}

function distToSeg(px, py, seg) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - seg.x1) * dx + (py - seg.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = seg.x1 + t * dx;
  const y = seg.y1 + t * dy;
  return Math.hypot(px - x, py - y);
}
