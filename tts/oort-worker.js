// Oort-werkstuk voor robaslab.nl/tts/ (TinyASR, Telegram, Apache-2.0, https://github.com/TelegramMessenger/tinyasr).
// Eén thread, geen COOP/COEP nodig: pakket komt als .gz via GitHub Pages en wordt in de worker uitgepakt.
let x = null, vad = null, model = 0, S = 0;
const BEAM = 1;
const mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const cstr = s => put(new TextEncoder().encode(s + '\0'));
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(x.memory.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
}

onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      x = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now: () => performance.now() / 1000 } }).exports;
      vad = new Uint8Array(m.vad);
      postMessage({ type: 'ready' });
    } else if (m.type === 'model') {
      const t = performance.now();
      // GitHub Pages doet geen Content-Encoding op .gz, dus pakken we hem hier zelf uit.
      const raw = await new Response(new Blob([m.gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const a = put(new Uint8Array(raw)), v = put(vad), err = x.tinyasr_alloc(256);
      model = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
      free(a); free(v);
      const e = str(err); x.tinyasr_dealloc(err, 256);
      if (!model) throw new Error(e || 'taalpakket kon niet laden');
      postMessage({ type: 'loaded', ms: Math.round(performance.now() - t), bytes: raw.byteLength });
    } else if (m.type === 'start') {
      if (S) { x.tinyasr_session_free(S); S = 0; }
      const l = cstr(m.lang || 'nl'), err = x.tinyasr_alloc(512);
      S = x.tinyasr_session_new(model, l[0], x.tinyasr_clock(), BEAM, 0, err, 512);
      free(l);
      const e = str(err); x.tinyasr_dealloc(err, 512);
      if (!S) throw new Error(e || 'opname kon niet starten');
      postMessage({ type: 'started' });
    } else if (m.type === 'audio') {
      if (S) postMessage({ type: 'events', ev: JSON.parse(str(withPcm(m.x, p => x.tinyasr_session_push(S, p, m.x.length)))) });
    } else if (m.type === 'stop') {
      if (S) {
        postMessage({ type: 'events', ev: JSON.parse(str(x.tinyasr_session_finish(S))) });
        x.tinyasr_session_free(S); S = 0;
      }
      postMessage({ type: 'stopped' });
    } else if (m.type === 'file') {
      const t = performance.now(), totalSec = m.x.length / 16000;
      const l = cstr(m.lang || 'nl'), err = x.tinyasr_alloc(512);
      const f = x.tinyasr_file_new(model, l[0], BEAM, err, 512);
      free(l);
      const e = str(err); x.tinyasr_dealloc(err, 512);
      if (!f) throw new Error(e || 'bestand kon niet starten');
      const flush = () => {
        for (let r; (r = x.tinyasr_file_next(f));) {
          postMessage({ type: 'events', ev: [{ type: 'commit', words: JSON.parse(str(r)) }] });
          postMessage({ type: 'progress', done: Math.min(1, x.tinyasr_file_position(f) / 16000 / totalSec) });
        }
      };
      for (let off = 0; off < m.x.length; off += 80000) {
        const ch = m.x.subarray(off, Math.min(off + 80000, m.x.length));
        withPcm(ch, p => x.tinyasr_file_push(f, p, ch.length));
        flush();
      }
      x.tinyasr_file_finish(f);
      flush();
      x.tinyasr_file_free(f);
      postMessage({ type: 'filedone', ms: Math.round(performance.now() - t), audio_s: +totalSec.toFixed(1) });
    }
  } catch (err) { postMessage({ type: 'error', text: String(err && err.message || err) }); }
};
