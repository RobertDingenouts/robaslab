// Holografische kern: een roterende 3D-neuraal bol, aangestuurd door echte audio.
// Geen vervelende decoratie: de bol beweegt mee met de stem of de microfoon.
const cv = document.getElementById('core');
const N = 340;
const pts = [];
for (let i = 0; i < N; i++) {
  const y = 1 - (i / (N - 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const th = Math.PI * (3 - Math.sqrt(5)) * i;
  pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
}
// Nabije paren voor de verbindingslijnen (eenmalig).
const lines = [];
for (let i = 0; i < N; i++) {
  for (let j = i + 1; j < N; j++) {
    const a = pts[i], b = pts[j];
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (d > 0.965) lines.push([i, j, d]);
  }
}
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let lvl = 0, pointer = 0;

function sample() {
  const tap = window.__tap;
  if (tap && tap.context && tap.context.state === 'running') {
    const buf = new Uint8Array(tap.fftSize);
    tap.getByteTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
    return Math.sqrt(s / buf.length);
  }
  return window.__oort && window.__oort.level ? window.__oort.level : 0;
}

function draw(t) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth || 240;
  if (cv.width !== Math.round(w * dpr)) { cv.width = cv.height = Math.round(w * dpr); }
  const x = cv.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, w, w);
  const cx = w / 2, cy = w / 2, R = w * 0.34;
  const ay = reduce ? 0.6 : t * 0.00018 + pointer;
  const ax = reduce ? 0.35 : 0.32 + Math.sin(t * 0.00007) * 0.12;
  const lv = lvl;
  const cosY = Math.cos(ay), sinY = Math.sin(ay), cosX = Math.cos(ax), sinX = Math.sin(ax);
  const scr = new Array(N);
  for (let i = 0; i < N; i++) {
    const p = pts[i];
    const dx = p[0] * (1 + lv * 0.4);
    const dy = p[1] * (1 + lv * 0.4);
    const dz = p[2] * (1 + lv * 0.4);
    const x1 = dx * cosY - dz * sinY;
    const z1 = dx * sinY + dz * cosY;
    const y1 = dy * cosX - z1 * sinX;
    const z2 = dy * sinX + z1 * cosX;
    const f = 2.7 / (2.7 + z2);
    scr[i] = [cx + x1 * R * f, cy + y1 * R * f, z2, f];
  }
  x.lineWidth = 0.6;
  for (const [i, j] of lines) {
    const a = scr[i], b = scr[j];
    const al = (a[3] + b[3]) * 0.16 * (1 + lv);
    x.strokeStyle = `rgba(217,164,65,${Math.min(0.5, al).toFixed(3)})`;
    x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
  }
  for (let i = 0; i < N; i++) {
    const s = scr[i];
    const al = Math.max(0.06, Math.min(0.95, (s[3] - 0.55) * 1.5)) * (0.75 + lv);
    const red = i % 41 === 0;
    x.fillStyle = red ? `rgba(228,52,46,${al.toFixed(3)})` : `rgba(255,211,122,${al.toFixed(3)})`;
    const r = (red ? 1.9 : 1.25) * s[3] * (1 + lv * 0.5);
    x.beginPath(); x.arc(s[0], s[1], r, 0, 7); x.fill();
  }
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * (1.1 + lv));
  g.addColorStop(0, `rgba(255,211,122,${(0.16 + lv * 0.5).toFixed(3)})`);
  g.addColorStop(0.45, `rgba(217,164,65,${(0.05 + lv * 0.18).toFixed(3)})`);
  g.addColorStop(1, 'rgba(217,164,65,0)');
  x.fillStyle = g;
  x.beginPath(); x.arc(cx, cy, R * (1.1 + lv), 0, 7); x.fill();
}

function loop(t) {
  lvl = lvl * 0.8 + Math.min(0.8, sample() * 3.4) * 0.2;
  draw(t);
  requestAnimationFrame(loop);
}
addEventListener('pointermove', e => { pointer = (e.clientX / innerWidth - 0.5) * 0.5; }, { passive: true });
if (cv) {
  if (reduce) draw(0); else requestAnimationFrame(loop);
}
