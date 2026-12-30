// Reactor: de balken en de ketting reageren op echte samples, nooit op een verzonnen curve.
const eq = document.getElementById('eq');
const orb = document.getElementById('orb');
const state = document.getElementById('state');
if (eq) {
  for (let i = 0; i < 44; i++) eq.appendChild(document.createElement('i'));
}
const bars = [...(eq?.children || [])];
bars.forEach((b, i) => { b.style.height = Math.round(8 + 12 * (1 - Math.abs(i / 43 * 2 - 1)) + (i % 3) * 3) + '%'; });
const buf = new Uint8Array(256);
let lv = 0;

function frame() {
  // 1) Uitgaande stem: echte PCM via de analyser in /tts/player.js.
  const tap = window.__tap;
  let x = 0;
  if (tap && tap.context?.state === 'running') {
    tap.getByteTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
    x = Math.sqrt(s / buf.length);
  } else if (window.__oort?.level) {
    // 2) Binnenkomende microfoon: echte RMS uit de werklet.
    x = window.__oort.level;
  }
  lv = lv * 0.78 + Math.min(0.7, x * 3.2) * 0.22;
  for (let i = 0; i < bars.length; i++) {
    const c = 1 - Math.abs((i / (bars.length - 1)) * 2 - 1);
    const h = 8 + lv * (40 + 52 * c) * (0.75 + 0.25 * Math.sin(i * 0.9 + performance.now() / 90));
    bars[i].style.height = Math.max(7, Math.min(100, h)).toFixed(0) + '%';
  }
  orb?.style.setProperty('--lv', lv.toFixed(3));
  const mic = !!window.__oort?.rec;
  const spk = lv > 0.02 && !mic;
  orb?.classList.toggle('live', mic);
  const cockpit = document.querySelector('.cockpit');
  cockpit?.classList.toggle('live-mic', mic);
  cockpit?.classList.toggle('live-tts', spk);
  if (state) state.textContent = mic ? 'LUISTEREN' : spk ? 'SPREKEN' : 'KLAAR';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
