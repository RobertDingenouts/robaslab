// Oort in de TTS-pagina: luisteren in de browser, het gehoorde in #text zetten en de bestaande
// Voorlezen-knop aansturen. Alles wordt pas opgehaald als iemand op Dikteer of Bestand drukt.
const $ = id => document.getElementById(id);
// Een werklet-resampler naar 16 kHz: een AudioContext op 16 kHz geeft op sommige 48 kHz-apparaten stilte.
// Rechte uit het referentie-ontwerp van TinyASR (Apache-2.0), driepuntsgemiddelde + lineaire interpolatie.
const PROC = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;

const M = window.__oort = {};
let w = null, rec = null, klaar = false, laden = false, laadp = null;
let definitief = [], open = [], tail = [];

// Statusteksten staan echt in het paneel: een data-attribuut alleen is onzichtbaar.
const status = (t, kind = 'info') => {
  const s = $('oort-live'); if (!s) return;
  s.dataset.status = t;
  s.className = 'oort-live' + (kind === 'fout' ? ' fout' : '');
  s.hidden = !definitief.length && !t && !rec;
  if (t && !definitief.length && !rec) s.innerHTML = `<span class="${kind === 'fout' ? 'fout' : 'dim'}">${t}</span>`;
};
const plaat = () => [...definitief, ...open].map(s => s.text).join(' ').replace(/\s+([,.:;!?])/g, '$1').trim();
function toon() {
  const s = $('oort-live');
  const stuk = x => x.text.trim() ? `<b>${x.start.toFixed(1)}</b> ${x.text}` : '';
  const live = [...definitief.map(stuk), ...[...open, ...tail].map(stuk)].filter(Boolean).join(' ');
  s.innerHTML = live || `<span class="dim">Luisteren…</span>`;
  $('text').value = plaat();
}
async function laad() {
  if (laden) return;
  laden = true;
  const t0 = performance.now();
  const [wasm, vad, gz] = await Promise.all([
    fetch('/tts/assets/tinyasr.wasm').then(r => r.arrayBuffer()),
    fetch('/tts/assets/vad.onnx').then(r => r.arrayBuffer()),
    fetch('/tts/assets/nl.tzf.bin').then(r => r.arrayBuffer()),
  ]);
  M.download_ms = Math.round(performance.now() - t0);
  M.download_MB = +((wasm.byteLength + vad.byteLength + gz.byteLength) / 1048576).toFixed(1);
  w = new Worker('/tts/oort-worker.js', { type: 'module' });
  M.worker = w;
  w.onmessage = ({ data }) => {
    (M.log ||= []).push(data.type);
    if (data.type === 'ready') {
      w.postMessage({ type: 'model', gz }, [gz]);
    } else if (data.type === 'loaded') {
      M.model_ms = data.ms; M.raw_MB = +(data.bytes / 1048576).toFixed(1);
      M.klaar_ms = Math.round(performance.now() - t0);
      klaar = true; laden = false;
      status('');
      $('oort-btn').disabled = false;
      if (M.__wacht) { const f = M.__wacht; M.__wacht = null; f(); }
      return;
    } else if (data.type === 'events') {
      for (const e of data.ev) {
        if (e.type === 'commit') { definitief.push(...e.words); open = []; }
        else if (e.type === 'replace') {
          if (definitief.length) definitief.splice(definitief.length - 1, 1, ...e.words);
          else definitief.push(...e.words);
          open = [];
        }
        else if (e.type === 'partial') { open = e.open || []; tail = e.tail || []; }
      }
      toon();
    } else if (data.type === 'progress') {
      status(`Bestand: ${(100 * data.done).toFixed(0)}%`);
    } else if (data.type === 'stopped' || data.type === 'filedone') {
      if (data.type === 'filedone') {
        M.decode_ms = data.ms; M.audio_s = data.audio_s;
        M.runs = (M.runs || 0) + 1;
        M.rt = +(data.audio_s / (data.ms / 1000)).toFixed(1);
      }
      if (open.length) { definitief.push(...open); open = []; tail = []; }
      $('text').value = plaat();
      $('oort-btn').textContent = 'Dikteer';
      $('oort-btn').classList.remove('live');
      if (rec) { rec.stream?.getTracks().forEach(t => t.stop()); rec.node.disconnect(); rec.bron.disconnect(); rec.ctx.close(); rec = null; }
      M.rec = false;
      if (plaat()) $('play').click();
      status('');
      setTimeout(() => { if (!rec) $('oort-live').hidden = true; }, 2200);
    } else if (data.type === 'error') {
      laden = false;
      status('⚠ ' + data.text);
      $('oort-btn').textContent = 'Dikteer';
      $('oort-btn').classList.remove('live');
    }
  };
  w.postMessage({ type: 'init', wasm, vad }, [wasm, vad]);
  return new Promise(res => { if (klaar) res(); else M.__wacht = res; });
}

// Een lopende laadpoging delen: anders starts een tweede klik op het model zonder worker.
function start() {
  if (klaar) return Promise.resolve();
  if (!laadp) laadp = laad();
  return laadp;
}

async function dikteer() {
  if (rec) {
    w.postMessage({ type: 'stop' });
    $('oort-btn').textContent = 'Dikteer';
    $('oort-btn').classList.remove('live');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status('De microfoon werkt alleen via https. Open https://robaslab.nl/ of gebruik hier de knop Bestand.', 'fout');
    return;
  }
  const knop = $('oort-btn');
  knop.disabled = true;
  status('Taalpakket ophalen (39,5 MB, één keer)…');
  await start();
  knop.textContent = 'Microfoon…';
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([PROC], { type: 'text/javascript' })));
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  });
  const bron = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'p');
  node.port.onmessage = ev => {
    const x = ev.data;
    let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    M.level = Math.sqrt(s / x.length);
    w.postMessage({ type: 'audio', x }, [x.buffer]);
  };
  bron.connect(node);
  rec = { ctx, node, bron, stream };
  M.rec = true;
  w.postMessage({ type: 'start', lang: 'nl' });
  $('oort-btn').textContent = 'Klaar';
  $('oort-btn').classList.add('live');
  toon();
}

async function naarPcm(bestand) {
  const b = await bestand.arrayBuffer();
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(b);
  await ctx.close();
  const bron = buf.getChannelData(0);
  if (buf.sampleRate === 16000) return new Float32Array(bron);
  const n = Math.round(bron.length * 16000 / buf.sampleRate), uit = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * buf.sampleRate / 16000, j = Math.floor(p), t = p - j;
    uit[i] = bron[j] * (1 - t) + (bron[j + 1] ?? bron[j]) * t;
  }
  return uit;
}

$('oort-btn').onclick = () => dikteer().catch(e => {
  M.fout = String(e && e.stack || e);
  const naam = e && e.name;
  const tekst = naam === 'NotAllowedError'
    ? 'Microfoon niet toegestaan. Sta de microfoon toe via het slotje in de adresbalk en klik opnieuw op Dikteer.'
    : naam === 'NotFoundError'
      ? 'Geen microfoon gevonden in deze browser. Gebruik de knop Bestand.'
      : (e.message || e) + (window.isSecureContext ? '' : ' · de microfoon vraagt https');
  status('⚠ ' + tekst, 'fout');
  $('oort-btn').textContent = 'Dikteer';
  $('oort-btn').disabled = false;
});
$('oort-file').onchange = async e => {
  const bestand = e.target.files[0];
  if (!bestand) return;
  $('oort-btn').disabled = true;
  status('Taalpakket ophalen (één keer)…');
  try {
    await start();
    const x = await naarPcm(bestand);
    definitief = []; open = []; tail = [];
    $('oort-live').hidden = false;
    status('Bestand horen…');
    w.postMessage({ type: 'file', x, lang: 'nl' }, [x.buffer]);
  } catch (err) { status('⚠ ' + (err.message || err)); }
  $('oort-btn').disabled = false;
};
