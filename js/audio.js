let ctx = null;
let muted = false;

try {
  muted = localStorage.getItem('fujin-mute') === '1';
} catch (_) { /* ignore */ }

function ac() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type, gain) {
  if (muted) return;
  let a;
  try { a = ac(); } catch (_) { return; }
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  o.connect(g);
  g.connect(a.destination);
  o.start();
  o.stop(a.currentTime + dur);
}

export const sfx = {
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    try { localStorage.setItem('fujin-mute', muted ? '1' : '0'); } catch (_) { /* ignore */ }
    return muted;
  },
  wall() {
    tone(170, 0.14, 'triangle', 0.07);
    tone(80, 0.2, 'sine', 0.05);
  },
  move() { tone(440, 0.07, 'sine', 0.045); },
  rot() { tone(620, 0.05, 'square', 0.025); },
  deny() { tone(98, 0.16, 'sawtooth', 0.03); },
  start() {
    tone(523, 0.09, 'sine', 0.05);
    setTimeout(() => tone(784, 0.12, 'sine', 0.05), 100);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => tone(f, 0.2, 'triangle', 0.055), i * 110);
    });
  },
};
