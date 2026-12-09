/* CODE CHRISTMAS 2027
   1 helpers · 2 timeline · (audio) · 3 layout & scene geometry · 4 mosaic engine · 5 rain/snow/fireworks · 6 drawing · 7 UI + main loop
   Core idea: the scene is first PAINTED in memory with ordinary canvas shapes (sky, moons, city, tree, presents).
   Then every screen cell is turned into one coloured character (dark = small symbols, bright = dense ones).
   The mosaic is revealed cell by cell in waves, so the picture "decodes" out of the green matrix rain. */
(() => {
'use strict';

/* ───────── 1 · helpers ───────── */
const $ = id => document.getElementById(id);
const CFG = window.CHRISTMAS_CONFIG;
const canvas = $('scene'), ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOut = t => 1 - Math.pow(1 - t, 3);
const CODE = '01*+/\\{}[]<>#$%&=;:()'.split('');
const RAIN = '0123456789ABCDEF{}[]<>/\\+*=;#$%&|~^∑∆π√∞'.split('');

/* ───────── 2 · timeline (seconds from start) ───────── */
const T = { fw: 0.3, rain: 3, sky: 5.7, moon: 6.7, city: 7.7, tree: 10.2, star: 10.7, lights: 14.2, spin: 17.2, snow: 17.2, fireworks: 20.2, greeting: 25.2 };

/* ───────── audio: everything is synthesised with the Web Audio API (no audio files needed) ───────── */
const Sfx = (() => {
  let ac, master, bus, verb, noiseBuf, audioEl, muted = false, rainLvl = 0, sparkle = false, musicOn = false, windOn = false, droneOn = false;
  let t0 = 0, beat = 0;
  const N = m => 440 * Math.pow(2, (m - 69) / 12);                       // MIDI note number → frequency
  const PENTA = [72, 74, 76, 79, 81, 84, 86, 88];                        // pentatonic scale: any random mix of these sounds pleasant
  const SPB = 60 / 140, LOOP = 72;                                       // seconds per beat, loop length in beats
  // "Jingle Bells" (public domain, 1857): [midi note, beats]
  const SONG = [[76,1],[76,1],[76,2],[76,1],[76,1],[76,2],[76,1],[79,1],[72,1.5],[74,.5],[76,4],
    [77,1],[77,1],[77,1.5],[77,.5],[77,1],[76,1],[76,1],[76,.5],[76,.5],[76,1],[74,1],[74,1],[76,1],[74,2],[79,2],
    [76,1],[76,1],[76,2],[76,1],[76,1],[76,2],[76,1],[79,1],[72,1.5],[74,.5],[76,4],
    [77,1],[77,1],[77,1.5],[77,.5],[77,1],[76,1],[76,1],[76,.5],[76,.5],[79,1],[79,1],[77,1],[74,1],[72,4]];
  const MEL = {}; SONG.reduce((b, [m, d]) => { MEL[Math.round(b * 2)] = [m, d]; return b + d; }, 0);
  const ROOTS = [48,48,48,48, 53,48,48,55, 48,48,48,48, 53,48,55,48];   // bass note for each bar

  const ok = () => ac && ac.state === 'running';
  function init() {
    if (ac) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); ac.resume();
    master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
    bus = ac.createGain(); bus.connect(master);
    const len = ac.sampleRate * 2.2, ir = ac.createBuffer(2, len, ac.sampleRate);                // reverb: a fading burst of noise
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb = ac.createConvolver(); verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.35; verb.connect(vg); vg.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    setInterval(tick, 110);
    document.addEventListener('visibilitychange', () => { if (document.hidden) ac.suspend(); else ac.resume(); });
  }
  function route(node, pan, wet) {                                       // node → stereo position → speakers (+ some reverb)
    const p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
    if (p.pan) p.pan.value = clamp(pan, -1, 1); node.connect(p); p.connect(bus);
    const w = ac.createGain(); w.gain.value = wet; p.connect(w); w.connect(verb);
  }
  function tone(f, t, dur, vol, o = {}) {                                // one note; bell:true adds the overtones of a bell / music box
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + (o.att || 0.005)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    (o.bell ? [[1, 1], [2, .35], [3.01, .12]] : [[1, 1]]).forEach(([m, a]) => {
      const os = ac.createOscillator(), ga = ac.createGain(); os.type = o.type || 'sine'; os.frequency.setValueAtTime(f * m, t);
      if (o.glide) os.frequency.exponentialRampToValueAtTime(o.glide * m, t + dur);
      ga.gain.value = a; os.connect(ga); ga.connect(g); os.start(t); os.stop(t + dur + 0.05); });
    route(g, o.pan || 0, o.wet ?? 0.3);
  }
  function noise(t, dur, vol, o = {}) {                                  // filtered noise: whooshes, booms, crackles, shakers
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf; s.loop = true;
    f.type = o.type || 'lowpass'; f.frequency.setValueAtTime(o.f0 || 1000, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (o.att || 0.01)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); route(g, o.pan || 0, o.wet ?? 0.2); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function tick() {                                                      // runs every 110 ms: digital rain blips, twinkles, music scheduler
    if (!ok()) return; const t = ac.currentTime;
    if (rainLvl > 0 && Math.random() < rainLvl * 0.7) tone(N(pick(PENTA) + 12), t, 0.09, 0.025, { pan: rand(-1, 1), wet: .5 });
    if (sparkle && Math.random() < 0.12) tone(N(pick(PENTA) + 24), t, 0.7, 0.03, { bell: true, pan: rand(-.8, .8), wet: .7 });
    if (musicOn) while (t0 + beat * SPB < t + 0.5) {                     // look-ahead scheduling keeps the tempo steady
      const tt = t0 + beat * SPB, hb = Math.round((beat % LOOP) * 2), mv = clamp((tt - t0) / 6), n = MEL[hb];   // mv: fade-in
      if (n) tone(N(n[0]), tt, Math.min(n[1] * SPB * 1.5, 1.8), 0.1 * mv, { bell: true, wet: .45, att: .003 });
      if (beat % 1 === 0) { const root = ROOTS[((beat % LOOP) / 4 | 0) % 16]; tone(N(beat % 2 ? root + 7 : root), tt, SPB * .9, 0.13 * mv, { type: 'triangle', wet: .1 }); }
      noise(tt, .05, (hb % 2 ? .018 : .03) * mv, { type: 'highpass', f0: 6000, wet: .1 });   // sleigh-bell shaker
      beat += 0.5; }
  }
  const G = f => (...a) => { if (ok()) f(ac.currentTime + 0.03, ...a); };   // wrapper: do nothing until sound is unlocked
  return {
    init, rain: v => { rainLvl = v; },
    toggle() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.9; if (audioEl) audioEl.muted = muted; return muted; },
    ambience: G(t => { if (droneOn) return; droneOn = true; const f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'lowpass'; f.frequency.value = 400;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 3);
      [65.4, 98, 98.6].forEach(fr => { const o = ac.createOscillator(); o.frequency.value = fr; o.connect(f); o.start(t); }); f.connect(g); g.connect(bus); }),
    music: G(t => { if (musicOn || audioEl) return;
      if (CFG.musicFile) { audioEl = new Audio(CFG.musicFile); audioEl.loop = true; audioEl.volume = 0.6; audioEl.muted = muted; audioEl.play().catch(() => {}); }
      else { t0 = t + 0.1; beat = 0; musicOn = true; } }),
    whoosh: G((t, d, f0, f1) => noise(t, d, 0.12, { type: 'bandpass', f0, f1, att: d * .5, wet: .4 })),
    chime: G((t, notes) => notes.forEach((m, i) => tone(N(m), t + i * 0.13, 1.6, 0.1, { bell: true, wet: .7, pan: i % 2 ? .4 : -.4 }))),
    treeBuild: G((t, dur) => { const n = 16;
      for (let i = 0; i < n; i++) tone(N(PENTA[7 - i % 8] - (i >= 8 ? 12 : 0)), t + i * dur / n, 0.6, 0.07, { bell: true, wet: .5, pan: -.3 + .6 * i / n });
      noise(t, dur, 0.05, { f0: 3000, f1: 300 }); }),
    pop: G((t, i) => { tone(N(PENTA[i] - 12), t, .4, .12, { bell: true }); noise(t, .06, .1, { f0: 2500, f1: 400 }); }),
    starChime: G(t => [96, 100, 103, 108].forEach((m, i) => tone(N(m), t + i * .09, 1.4, .09, { bell: true, wet: .7 }))),
    lightsOn: G(t => { sparkle = true; for (let i = 0; i < 8; i++) tone(N(PENTA[i] + 12), t + i * .06, .5, .05, { bell: true, wet: .6, pan: rand(-.6, .6) }); }),
    wind: G(t => { if (windOn) return; windOn = true; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain();
      s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = .7;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 4); l.frequency.value = .15; lg.gain.value = 0.015; l.connect(lg); lg.connect(g.gain);
      s.connect(f); f.connect(g); route(g, 0, .2); s.start(t); l.start(t); }),
    launch: G((t, pan, dur) => { tone(500, t, dur, .04, { glide: 1800, pan, wet: .2, att: .05 }); noise(t, dur, .03, { type: 'highpass', f0: 3000, pan }); }),
    boom: G((t, pan, big) => { tone(110, t, .6, .28, { glide: 38, wet: .15, pan }); noise(t, .7, .22, { f0: 1200, f1: 120, pan, wet: .35 });
      for (let i = 0; i < 9; i++) noise(t + .15 + Math.random() * 1.1, .04, .05, { type: 'highpass', f0: 5000, pan: pan + rand(-.3, .3), wet: .1 });   // crackle
      tone(N(pick(PENTA) + 12), t + .1, 1.2, .05, { bell: true, pan, wet: .7 });
      if (big) { tone(70, t, 1.4, .35, { glide: 28, wet: .3 }); [84, 88, 91, 96].forEach((m, i) => tone(N(m), t + .15 + i * .12, 2, .07, { bell: true, wet: .8 }));
        for (let i = 0; i < 24; i++) noise(t + .3 + Math.random() * 2, .04, .05, { type: 'highpass', f0: 5000, pan: rand(-.6, .6), wet: .1 }); } }),
    letter: G((t, i) => tone(N(PENTA[i % 8] + (i >= 8 ? 12 : 0)), t, .9, .09, { bell: true, wet: .5 })),
    greetingChord: G(t => [67, 72, 76, 79].forEach(m => tone(N(m), t, 3, .06, { bell: true, wet: .7, att: .05 })))
  };
})();

/* ───────── 3 · layout & scene geometry ───────── */
const V = {};
let fontSize = 0;
const FONT = s => `bold ${s}px ui-monospace, Menlo, Consolas, "Courier New", monospace`;
function setFont(size) { if (size !== fontSize) { ctx.font = FONT(size); fontSize = size; } }
function layout() {
  V.W = innerWidth; V.H = innerHeight;
  V.low = V.W < 700 || (navigator.hardwareConcurrency || 4) <= 4;      // weaker device → fewer particles
  V.dpr = Math.min(devicePixelRatio || 1, V.low ? 1.5 : 2);
  canvas.width = V.W * V.dpr; canvas.height = V.H * V.dpr;
  ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; fontSize = 0;
  V.font = clamp(V.W / 130, 10, 12);                                    // size of one mosaic character
  V.cw = V.font * 0.6; V.ch = V.font; V.cs = V.font * 1.1;               // cell size
  V.cols = Math.ceil(V.W / V.cw); V.rows = Math.ceil(V.H / V.ch);
  V.cx = V.W / 2; V.groundY = Math.round(V.H * 0.84 / V.ch) * V.ch;     // ground snapped to the cell grid
  V.th = Math.min(V.H * 0.6, V.W * 1.1); V.tw = V.th * 0.66; V.top = V.groundY - V.th;
  const n = 5, seg = V.th * 0.78 / n;                                    // five overlapping tree tiers
  V.tiers = Array.from({ length: n }, (_, i) => ({ ay: V.top + seg * i, by: V.top + seg * i + seg * 1.45, hb: V.tw / 2 * (0.38 + 0.62 * (i + 1) / n) }));
  const R = clamp(Math.min(V.W, V.H) * 0.1, 30, 100);
  V.moons = [{ x: V.W * 0.84, y: V.H * 0.27, R, warm: false }, { x: V.W * 0.16, y: V.H * 0.33, R: R * 0.85, warm: true }];
  V.starPos = { x: V.cx, y: V.top - V.font * 0.3 };
}
const pointInTree = () => { const t = pick(V.tiers), f = rand(0.3, 0.85);
  return { x: V.cx + rand(-1, 1) * t.hb * f * 0.85, y: t.ay + f * (t.by - t.ay) }; };

// Soft glow sprites (pre-rendered once per colour, drawn additively — much cheaper than shadowBlur)
const glowCache = {};
function glow(hex) {
  if (glowCache[hex]) return glowCache[hex];
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, hex); gr.addColorStop(.3, hex + '66'); gr.addColorStop(1, hex + '00');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (glowCache[hex] = c);
}
const sprite = (img, x, y, r, a) => { ctx.globalAlpha = a; ctx.drawImage(img, x - r, y - r, r * 2, r * 2); };

/* ───────── 4 · mosaic engine ───────── */
// Each layer is painted with normal canvas shapes in SCREEN coordinates. `t(x,y)` says when a cell of this
// layer is revealed (seconds after `start`) — that is what makes the sky sweep in, the tree grow downward, etc.
function makeLayers() {
  const { W, H, cx, cw, ch, groundY: gy, tw, th } = V, u = V.font / 11;
  const layers = [];
  const radial = (g, x, y, r, stops) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };

  layers.push({ start: T.sky, t: (x, y) => (y / H) * 4 + (x / W) * 2, paint: g => {                     // 0 · sky
    const gr = g.createLinearGradient(0, 0, 0, gy);
    [[0, '#02030f'], [.5, '#08143c'], [1, '#15367a']].forEach(([o, c]) => gr.addColorStop(o, c));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 5; i++) { const x = rand(0, W), y = rand(0, gy * .6), r = rand(W * .15, W * .3);   // faint aurora clouds
      g.fillStyle = radial(g, x, y, r, [[0, 'rgba(20,120,140,.18)'], [1, 'rgba(20,120,140,0)']]); g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    for (const m of V.moons) { const r = m.R * 2.6;                                                          // moon halos
      g.fillStyle = radial(g, m.x, m.y, r, [[.3, m.warm ? 'rgba(255,150,60,.4)' : 'rgba(230,235,255,.4)'], [1, 'rgba(0,0,0,0)']]); g.fillRect(m.x - r, m.y - r, 2 * r, 2 * r); }
    for (let i = 0; i < (V.low ? 110 : 240); i++) {                                                          // stars (≈ one cell big)
      g.fillStyle = `rgba(255,255,${200 + rand(0, 55) | 0},${rand(.5, 1)})`; g.beginPath(); g.arc(rand(0, W), rand(0, gy * .85), cw * rand(.35, .8), 0, 6.283); g.fill(); } } });

  V.moons.forEach((m, k) => layers.push({ start: T.moon + k * 0.6, t: (x, y) => Math.hypot(x - m.x, y - m.y) / m.R * 2.5, paint: g => {   // 1,2 · moons
    g.fillStyle = radial(g, m.x - m.R * .3, m.y - m.R * .3, m.R * 1.3, m.warm ? [[0, '#ffd9a0'], [1, '#e8782a']] : [[0, '#ffffff'], [1, '#d9cfae']]);
    g.beginPath(); g.arc(m.x, m.y, m.R, 0, 6.283); g.fill();
    for (let i = 0; i < 7; i++) { const a = rand(0, 6.283), d = rand(0, m.R * .65); g.fillStyle = 'rgba(120,90,60,.22)';   // craters
      g.beginPath(); g.arc(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, m.R * rand(.08, .2), 0, 6.283); g.fill(); } } }));

  layers.push({ start: T.city, t: x => (x / W) * 4, paint: g => {                                            // 3 · city (two rows of blue towers)
    for (const [col, hMax, win] of [['#12408a', .2, 0], ['#0b2a5e', .13, .35]])
      for (let c = 0; c < V.cols;) { const w = 3 + (Math.random() * 5 | 0), h = Math.round(rand(.4, 1) * hMax * H / ch), px = c * cw, top = gy - h * ch;
        g.fillStyle = col; g.fillRect(px, top, w * cw, h * ch + 2);
        if (win) for (let i = 1; i < w; i += 2) for (let j = 1; j < h; j += 2) if (Math.random() < win) { g.fillStyle = pick(['#8fc4ff', '#ffe29a', '#5aa0ff']); g.fillRect(px + i * cw, top + j * ch, cw, ch); }
        c += w + (Math.random() * 2 | 0); } } });

  layers.push({ start: T.city, t: x => (x / W) * 4, paint: g => {                                            // 4 · icy blue ground + snow drift
    const gr = g.createLinearGradient(0, gy, 0, H); [[0, '#1d63c9'], [.4, '#0d3a8a'], [1, '#050f2c']].forEach(([o, c]) => gr.addColorStop(o, c));
    g.fillStyle = gr; g.fillRect(0, gy, W, H - gy);
    g.fillStyle = 'rgba(120,190,255,.14)'; for (let y = gy + ch * 2; y < H; y += ch * 3) g.fillRect(0, y, W, ch);
    g.fillStyle = 'rgba(225,240,255,.85)'; g.beginPath(); g.ellipse(cx, gy + ch * 2, tw * .95, ch * 3.2, 0, 0, 6.283); g.fill(); } });

  layers.push({ start: T.tree, t: (x, y) => ((y - V.top) / th) * 5.5, paint: g => {                            // 5 · the tree
    const tr = g.createLinearGradient(cx - tw * .05, 0, cx + tw * .05, 0); tr.addColorStop(0, '#9a6a35'); tr.addColorStop(1, '#4a2c12');
    g.fillStyle = tr; g.fillRect(cx - tw * .055, V.tiers[4].by - th * .05, tw * .11, gy + ch * 2 - V.tiers[4].by + th * .05);
    for (let i = 4; i >= 0; i--) { const t = V.tiers[i], nb = 4, bw = t.hb * 2 / nb;                          // bottom tier first, upper tiers overlap it
      const path = () => { g.beginPath(); g.moveTo(cx, t.ay); g.lineTo(cx + t.hb, t.by);
        for (let b = 0; b < nb; b++) { const x1 = cx + t.hb - (b + 1) * bw; g.quadraticCurveTo(x1 + bw / 2, t.by + t.hb * .16, x1, t.by); } g.closePath(); };
      const gr = g.createLinearGradient(cx - t.hb, 0, cx + t.hb, 0);                                           // lit from the left
      [[0, '#46e87a'], [.5, '#16a043'], [1, '#07502a']].forEach(([o, c]) => gr.addColorStop(o, c));
      path(); g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(0,35,12,.5)'; g.lineWidth = 4 * u; g.stroke();
      for (let k = 0; k < 40; k++) { const p = pointInTree(); g.fillStyle = Math.random() < .5 ? 'rgba(190,255,200,.3)' : 'rgba(0,40,15,.3)'; g.fillRect(p.x, p.y, cw * .8, ch * .8); }
      const yy = t.ay + (t.by - t.ay) * .62, hw = t.hb * .62, sag = (t.by - t.ay) * .35;                       // gold garland with beads
      g.strokeStyle = 'rgba(255,214,90,.95)'; g.lineWidth = 3.5 * u; g.beginPath(); g.moveTo(cx - hw, yy); g.quadraticCurveTo(cx, yy + sag, cx + hw, yy); g.stroke();
    } } });

  layers.push({ start: T.star, t: () => 0, paint: g => {                                                      // 6 · star
    const { x, y } = V.starPos, R = V.font * 2.2; g.fillStyle = radial(g, x, y, R, [[0, '#fff6c0'], [1, '#ffb82e']]); g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? R * .45 : R; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.closePath(); g.fill(); } });

  [[-0.40, .17, .13, '#e63946'], [-0.22, .13, .17, '#2a7de1'], [0.25, .16, .12, '#e0a82e'], [0.43, .12, .15, '#9b4dca'], [0.03, .11, .10, '#12b886']]   // 7+ · presents
    .forEach(([xo, wf, hf, col], i) => layers.push({ start: T.tree + i * 0.5, t: () => 0, paint: g => {
      const bw = tw * wf * 1.25, bh = tw * hf * 1.25, x0 = cx + tw * xo - bw / 2, yb = gy + ch * (1.5 + i % 3 * 1.5), y0 = yb - bh;
      g.fillStyle = col; g.fillRect(x0, y0, bw, bh);
      g.fillStyle = 'rgba(0,0,0,.18)'; for (let x = x0; x < x0 + bw; x += cw * 2) g.fillRect(x, y0, cw * .7, bh);          // woven stripes
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x0 + bw * .82, y0, bw * .18, bh);                                       // shaded side
      g.fillStyle = '#ffd45a'; g.fillRect(x0 + bw * .42, y0, bw * .16, bh); g.fillRect(x0, y0 + bh * .4, bw, bh * .14);   // ribbons
      g.fillStyle = col; g.fillRect(x0 - 2 * u, y0 - ch * .9, bw + 4 * u, ch * .9); g.fillStyle = '#ffd45a'; g.fillRect(x0 + bw * .42, y0 - ch * .9, bw * .16, ch * .9);
      g.strokeStyle = '#ffd45a'; g.lineWidth = 3 * u; [-1, 1].forEach(s => { g.beginPath(); g.ellipse(x0 + bw / 2 + s * cw * 1.6, y0 - ch * 1.5, cw * 1.5, ch * .8, s * .5, 0, 6.283); g.stroke(); });
      for (let k = 0; k < 3; k++) V.sparks.push({ x: x0 + rand(0, bw), y: y0 - rand(0, bh * .6), ph: rand(0, 6.283), at: T.tree + i * 0.5 + 2 }); } }));
  return layers;
}

const RAMP = [['.', ':', ',', ';', '0', '1'], ['1', '0', '+', '-', '=', '/', '\\', '<', '>'],
              ['{', '}', '[', ']', '*', '#', '%', '&', '$', '(', ')'], ['@', '#', '8', '%', '&', 'W', 'M', 'B', '0']];   // dark → bright
let M, Mf, Dz, dctx, cCh, cRt, cCol, cLay, order, nextCell = 0, flashQ = [], twinkles = [], lights = [];
// Cell ids 0…n-1 are BACKGROUND cells (sky, moons, city, ground); ids n…2n-1 are FOREGROUND cells (tree, star, presents).
// Keeping them apart means the sky/ground is already visible behind the tree while the tree is still being assembled.
function build() {
  const { cols, rows, W, H, dpr } = V, n = V.n = cols * rows;
  V.sparks = []; lights = [];
  cCol = new Uint8ClampedArray(n * 6); cLay = new Uint8Array(n * 2).fill(255); cRt = new Float32Array(n * 2).fill(1e9); cCh = new Array(n * 2);
  const S = document.createElement('canvas'); S.width = cols * 4; S.height = rows * 4; const g = S.getContext('2d');       // paint at 4× …
  const D = document.createElement('canvas'); D.width = cols; D.height = rows; const dg = D.getContext('2d', { willReadFrequently: true });  // … then shrink to 1 pixel per cell
  dg.imageSmoothingQuality = 'high';
  makeLayers().forEach((L, k) => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S.width, S.height); g.setTransform(S.width / W, 0, 0, S.height / H, 0, 0);
    L.paint(g); dg.clearRect(0, 0, cols, rows); dg.drawImage(S, 0, 0, cols, rows);
    const px = dg.getImageData(0, 0, cols, rows).data;
    for (let i = 0; i < n; i++) { if (px[i * 4 + 3] < 115) continue;                                                       // layer must cover ≥ ~45% of the cell
      const id = k < 5 ? i : n + i;                                                                                        // layers 0-4 = background, 5+ = foreground
      cCol.set([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], id * 3); cLay[id] = k;
      cRt[id] = L.start + L.t((i % cols + .5) * V.cw, ((i / cols | 0) + .5) * V.ch) + rand(0, 1.2); }
  });
  for (let i = 0; i < n; i++) if (cLay[n + i] !== 255) cRt[n + i] = Math.max(cRt[n + i], cRt[i] + 0.05);   // foreground never appears before its background
  const mk = () => { const c = document.createElement('canvas'); c.width = W * dpr; c.height = H * dpr; const x = c.getContext('2d');
    x.scale(dpr, dpr); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = FONT(V.font); return [c, x]; };
  const [c1, m] = mk(), [c2, mf] = mk(); M = c1; Mf = c2;                                                                  // finished mosaics, drawn once
  Dz = document.createElement('canvas'); Dz.width = M.width; Dz.height = M.height; dctx = Dz.getContext('2d');             // what is revealed so far
  const ids = [];
  for (let id = 0; id < 2 * n; id++) { if (cLay[id] === 255) continue; ids.push(id);
    const r = cCol[id * 3], gg = cCol[id * 3 + 1], b = cCol[id * 3 + 2], Y = .3 * r + .59 * gg + .11 * b;
    cCh[id] = pick(RAMP[Y < 40 ? 0 : Y < 90 ? 1 : Y < 150 ? 2 : 3]);
    const k = (Y < 40 ? 1.9 : 1.2) * rand(.85, 1.1), j = id % n, c = id < n ? m : mf;                                      // dark cells boosted so the sky texture stays visible
    c.fillStyle = `rgb(${Math.min(255, r * k) | 0},${Math.min(255, gg * k) | 0},${Math.min(255, b * k) | 0})`;
    c.fillText(cCh[id], (j % cols + .5) * V.cw, ((j / cols | 0) + .5) * V.ch); }
  order = Uint32Array.from(ids).sort((a, b) => cRt[a] - cRt[b]); nextCell = 0; flashQ = [];
  const cand = [[], [], []];                                                                                               // twinkling characters: stars, tree, lit windows
  for (const id of ids) { const Y = .3 * cCol[id * 3] + .59 * cCol[id * 3 + 1] + .11 * cCol[id * 3 + 2];
    if (id < n && cLay[id] === 0 && Y > 110) cand[0].push(id); else if (id >= n && cLay[id] === 5 && Y > 90) cand[1].push(id); else if (id < n && cLay[id] === 3 && Y > 120) cand[2].push(id); }
  twinkles = [];
  [[0, V.low ? 25 : 50], [1, V.low ? 25 : 60], [2, 20]].forEach(([c, cnt]) => { for (let j = 0; j < cnt && cand[c].length; j++) { const i = pick(cand[c]);
    twinkles.push({ i, ph: rand(0, 6.28), sp: rand(1, 3), c: `rgb(${cCol[i*3] + (255 - cCol[i*3]) * .7 | 0},${cCol[i*3+1] + (255 - cCol[i*3+1]) * .7 | 0},${cCol[i*3+2] + (255 - cCol[i*3+2]) * .7 | 0})` }); } });
  // 3-D ornaments: every bead / bauble / light sits on the cone at angle `th`; when the tree spins they orbit its axis
  const BALLS = ['#ff3b4a', '#ffcc33', '#4aa8ff', '#ff7ad9', '#e8f0ff'], LIGHTS = ['#ffd166', '#ff4d6d', '#4cc9f0', '#ffffff', '#ff9f1c', '#c77dff'];
  const spot = () => { const t = pick(V.tiers), f = rand(.42, .88); return { X: t.hb * f * .85, Y: t.ay + f * (t.by - t.ay) }; };   // radius + height on a tier
  V.tiers.forEach((t, i) => { const yy = t.ay + (t.by - t.ay) * .62, hw = t.hb * .62, sag = (t.by - t.ay) * .35;               // beads ride the gold garland
    for (let k = 0; k < 8; k++) lights.push({ kind: 'bead', th: k / 8 * 6.283 + i * .5, X: hw, Y: yy, amp: sag * .5, c: k % 2 ? '#ffffff' : '#ffcc33', r: .8, at: 0 }); });
  for (let i = 0; i < (V.low ? 40 : 64); i++) lights.push({ kind: 'ball', th: rand(0, 6.283), ...spot(), amp: 0, c: pick(BALLS), r: rand(.8, 1.3), at: 0 });
  for (let i = 0; i < (V.low ? 50 : 90); i++) lights.push({ kind: 'light', th: rand(0, 6.283), ...spot(), amp: 0, c: pick(LIGHTS), r: 1, ph: rand(0, 6.28), sp: rand(1.2, 3), at: T.lights + rand(0, 4) });
}
function resetReveal() { dctx.clearRect(0, 0, Dz.width, Dz.height); nextCell = 0; flashQ = []; }
function revealUpTo(now) {                                           // copy every cell whose time has come from the finished mosaic into the display canvas
  const w = Math.ceil(V.cw * V.dpr) + 2, h = Math.ceil(V.ch * V.dpr) + 2;
  while (nextCell < order.length && cRt[order[nextCell]] <= now) {
    const id = order[nextCell++], j = id % V.n, x = Math.floor((j % V.cols) * V.cw * V.dpr) - 1, y = Math.floor((j / V.cols | 0) * V.ch * V.dpr) - 1;
    if (id >= V.n) dctx.clearRect(x, y, w, h);                       // foreground replaces the background character in that cell
    dctx.drawImage(id < V.n ? M : Mf, x, y, w, h, x, y, w, h);
    if (now - cRt[id] < 0.4) flashQ.push({ i: id, t: cRt[id] });
  }
}

/* ───────── 5 · particle systems: rain, snow, fireworks ───────── */
// Matrix rain
let rainCols = [], rainFs = 14;
function initRain() {
  rainFs = V.low ? Math.max(V.cs * 1.4, 12) : V.cs + 1;
  const colW = rainFs * 0.65; rainCols = [];
  for (let i = 0, n = Math.ceil(V.W / colW); i < n; i++)
    rainCols.push({ x: i * colW, th: Math.random(), y: -rand(0, V.H), v: rand(120, 320) * V.H / 800, len: 0, chars: [] }), resetCol(rainCols[i], true);
}
function resetCol(c, first) {
  c.len = (rand(6, V.low ? 12 : 16)) | 0; c.chars = Array.from({ length: c.len }, () => pick(RAIN));
  c.v = rand(120, 320) * V.H / 800; if (!first) c.y = -rand(0, V.H * 0.4);
}
// Rain ramps up (stage 1), then fades to a faint background once the tree forms
const rainLevel = now => reduced || now < T.rain ? 0 :
  clamp((now - T.rain) / 5) * (1 - 0.85 * clamp((now - (T.tree - 2)) / 9));
function updateRain(now, dt) {
  const lvl = rainLevel(now); Sfx.rain(lvl);
  for (const c of rainCols) { if (c.th > lvl) continue;
    c.y += c.v * dt; if (c.y - c.len * rainFs > V.H) resetCol(c);
    if (Math.random() < 0.1) c.chars[(Math.random() * c.len) | 0] = pick(RAIN); }
}
function drawRain(now) {
  const lvl = rainLevel(now); if (lvl <= 0) return;
  setFont(rainFs);
  for (const c of rainCols) { if (c.th > lvl) continue;
    for (let k = 0; k < c.len; k++) { const y = c.y - k * rainFs; if (y < -rainFs || y > V.H + rainFs) continue;
      ctx.globalAlpha = (k === 0 ? 1 : (1 - k / c.len) * 0.75) * Math.min(1, lvl + 0.2);
      ctx.fillStyle = k === 0 ? '#e6fff0' : k < 4 ? '#2bff75' : k < 10 ? '#12c455' : '#0b7a38';
      ctx.fillText(c.chars[k], c.x, y); } }
}

// Snow
let snow = [];
function initSnow() {
  const n = reduced ? 60 : V.low ? 90 : 170;
  snow = Array.from({ length: n }, (_, i) => ({ x: rand(0, V.W), y: rand(-V.H, V.H), r: rand(0.8, 3.2), ph: rand(0, 6.28), sw: rand(0.5, 1.5), th: i / n }));
}
const snowLevel = now => reduced ? 1 : clamp((now - T.snow) / 6);
function updateSnow(now, dt) {
  if (reduced) return;
  const lvl = snowLevel(now);
  for (const f of snow) { if (f.th > lvl) continue;
    f.y += (18 + f.r * 16) * dt;                               // bigger flakes fall faster = depth
    f.x += Math.sin(now * f.sw + f.ph) * 10 * dt + 3 * dt;      // gentle sway + light wind
    if (f.y > V.H + 5) { f.y = -5; f.x = rand(0, V.W); } if (f.x > V.W + 5) f.x = -5; }
}

// Fireworks: a rocket climbs, explodes into sparks that are drawn as short trails + a tiny 0/1 head
const FW = [{ h: 45, hex: '#ffd166' }, { h: 140, hex: '#39ff7a' }, { h: 190, hex: '#8fe3ff' }, { h: 330, hex: '#ff7eb6' }, { h: 20, hex: '#ff9f1c' }];
let rockets = [], sparks = [], flashes = [], nextShot = 0;
let introDone = false;
function launch(big) {                                   // big = the single opening firework, launched from the bottom centre
  const r = big ? { x: V.cx, y: V.H, ty: V.H * .3, vy: -V.H * .55, c: FW[0], big: true, trail: [] }
    : { x: rand(V.W * .12, V.W * .88), y: V.groundY, ty: rand(V.H * .1, V.H * .38), vy: -rand(300, 420) * V.H / 800, c: pick(FW), trail: [] };
  rockets.push(r); Sfx.launch(r.x / V.W * 2 - 1, (r.y - r.ty) / -r.vy);
}
function explodeBig(r) {                                 // opening firework: three nested rings (gold, ice-blue, pink) that slowly droop
  const k = Math.min(V.W, V.H) / 700 + 0.4;
  for (const [c, scale, cnt] of [[FW[0], 1, 90], [FW[2], .62, 60], [FW[3], .32, 36]]) { const n = V.low ? cnt * .6 | 0 : cnt;
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rand(-.03, .03), v = rand(.92, 1.05) * 230 * k * scale;
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(2.2, 3.2), h: c.h, ch: Math.random() < .5 ? '0' : '1', hist: [] }); } }
  flashes.push({ x: r.x, y: r.y, hex: '#ffe9a0', age: 0, big: true });
}
function explode(r) {
  Sfx.boom(r.x / V.W * 2 - 1, r.big); if (r.big) return explodeBig(r);
  const n = V.low ? 40 : 70, R = rand(120, 200) * (Math.min(V.W, V.H) / 700 + 0.4), dbl = Math.random() < 0.4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + rand(-.05, .05), v = (dbl ? (i % 2 ? 1 : 0.6) : 0.6 + 0.4 * Math.random()) * R;
    sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(1.3, 2), h: r.c.h, ch: Math.random() < .5 ? '0' : '1', hist: [] });
  }
  flashes.push({ x: r.x, y: r.y, hex: r.c.hex, age: 0 });
}
function updateFireworks(now, dt) {
  if (reduced) return;
  if (!introDone && now >= T.fw) { introDone = true; launch(true); }                       // the one big opening firework
  if (now >= T.fireworks && now >= nextShot) { nextShot = now + rand(1.1, 2.4); launch(); }
  for (let i = rockets.length - 1; i >= 0; i--) { const r = rockets[i];
    r.y += r.vy * dt; r.trail.push([r.x, r.y]); if (r.trail.length > 6) r.trail.shift();
    if (r.y <= r.ty) { explode(r); rockets.splice(i, 1); } }
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i];
    s.age += dt; if (s.age > s.life) { sparks.splice(i, 1); continue; }
    s.hist.push([s.x, s.y]); if (s.hist.length > 4) s.hist.shift();
    s.vx *= Math.pow(0.35, dt); s.vy = s.vy * Math.pow(0.35, dt) + 45 * dt;   // drag + gravity
    s.x += s.vx * dt; s.y += s.vy * dt; }
  for (let i = flashes.length - 1; i >= 0; i--) { flashes[i].age += dt; if (flashes[i].age > 0.35) flashes.splice(i, 1); }
}
function drawFireworks() {
  ctx.globalCompositeOperation = 'lighter';
  for (const f of flashes) sprite(glow(f.hex), f.x, f.y, f.big ? 260 : 90, 0.35 * (1 - f.age / 0.35));
  for (const r of rockets) { ctx.strokeStyle = r.c.hex; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5; ctx.beginPath();
    r.trail.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); }
  setFont(9); ctx.lineWidth = 1.4;
  for (const s of sparks) { const a = Math.pow(1 - s.age / s.life, 2) * 0.9; if (s.hist.length) {
      ctx.globalAlpha = 1; ctx.strokeStyle = `hsla(${s.h},100%,65%,${a * 0.7})`;
      ctx.beginPath(); ctx.moveTo(s.hist[0][0], s.hist[0][1]); ctx.lineTo(s.x, s.y); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.fillStyle = `hsla(${s.h},100%,85%,${a})`; ctx.fillText(s.ch, s.x, s.y); }
  ctx.globalCompositeOperation = 'source-over';
}

/* ───────── 6 · drawing one frame ───────── */
let lastNow = 0, spin = 0;                                            // spin = current rotation angle of the tree (radians)
const spinSpeed = now => reduced ? 0 : 0.8 * clamp((now - T.spin) / 3);   // starts after everything has appeared, eases in over 3 s
const cellXY = id => { const j = id % V.n; return [(j % V.cols + .5) * V.cw, ((j / V.cols | 0) + .5) * V.ch]; };

function drawSnow(now) {                                             // small flakes are dots, big ones are soft glowing blobs (nearer = bigger)
  const lvl = snowLevel(now); ctx.fillStyle = '#e8f4ff';
  for (const f of snow) { if (f.th > lvl) continue;
    if (f.r > 2.3) sprite(glow('#ffffff'), f.x, f.y, f.r * 3.4, 0.5);
    else { ctx.globalAlpha = 0.4 + (f.r / 2.3) * 0.5; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); } }
}

function draw(now) {
  const { W, H, cs } = V;
  if (now < lastNow) resetReveal(); lastNow = now;                   // Replay / time going backwards
  revealUpTo(now);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(Dz, 0, 0, W, H);                                     // everything revealed so far

  setFont(V.font); ctx.fillStyle = '#c9ffd8';                        // freshly revealed cells flash green, then settle into colour
  while (flashQ.length && now - flashQ[0].t > 0.4) flashQ.shift();
  for (const f of flashQ) { ctx.globalAlpha = 1 - (now - f.t) / 0.4; const [x, y] = cellXY(f.i); ctx.fillText(cCh[f.i], x, y); }
  for (const t of twinkles) { if (cRt[t.i] > now) continue;          // twinkling characters
    ctx.globalAlpha = Math.pow(Math.max(0, Math.sin(now * t.sp + t.ph)), 5); ctx.fillStyle = t.c; const [x, y] = cellXY(t.i); ctx.fillText(cCh[t.i], x, y); }

  ctx.globalCompositeOperation = 'lighter';
  const aura = clamp((now - T.tree - 6) / 6);                        // soft green breathing aura behind the tree
  sprite(glow('#0fbf6a'), V.cx, V.groundY - V.th * .45, V.th * (.8 + .03 * Math.sin(now)), .18 * aura);
  for (const o of lights) {                                        // ornaments orbiting the tree — only the front half is visible
    const a0 = o.th + spin, z = Math.cos(a0); if (z < 0.05) continue;
    const x = V.cx + o.X * Math.sin(a0), y = o.Y + o.amp * z;
    const show = clamp((now - Math.max(o.at, T.tree + ((o.Y - V.top) / V.th) * 5.5 + 1.2)) * 1.5); if (show <= 0) continue;   // appear as the tree is built
    const depth = (0.4 + 0.6 * z) * show;                          // farther round the side = dimmer and smaller
    if (o.kind === 'light') { const a = depth * (0.55 + 0.45 * Math.sin(now * o.sp + o.ph));
      sprite(glow(o.c), x, y, cs * 1.6 * (0.6 + 0.4 * z), a * 0.8); ctx.globalAlpha = a; ctx.fillStyle = o.c; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 6.283); ctx.fill(); }
    else { sprite(glow(o.c), x, y, cs * 1.3 * o.r, depth * 0.35); setFont(Math.round(V.font * (o.kind === 'ball' ? 1.3 : 0.9) * o.r * (0.6 + 0.4 * z)));
      ctx.globalAlpha = depth; ctx.fillStyle = o.c; ctx.fillText(o.kind === 'ball' ? '@' : 'o', x, y); } }
  const sa = clamp((now - T.star - 1) / 2);                          // star glow + slowly turning rays
  if (sa > 0) { const { x, y } = V.starPos;
    sprite(glow('#ffd479'), x, y, cs * 5 * (1 + 0.1 * Math.sin(now * 3)), 0.8 * sa);
    ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = 1; ctx.globalAlpha = 0.5 * sa;
    for (let i = 0; i < 4; i++) { const a = now * 0.3 + i * Math.PI / 4; ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * cs * 3.4, y - Math.sin(a) * cs * 3.4); ctx.lineTo(x + Math.cos(a) * cs * 3.4, y + Math.sin(a) * cs * 3.4); ctx.stroke(); } }
  for (const s of V.sparks) { if (now < s.at) continue;              // sparkles around the presents
    sprite(glow('#fff3c4'), s.x, s.y, 10, 0.9 * Math.pow(Math.max(0, Math.sin(now * 2 + s.ph)), 2)); }
  ctx.globalCompositeOperation = 'source-over';

  drawRain(now); drawSnow(now); drawFireworks(); ctx.globalAlpha = 1;
}

/* ───────── 7 · UI + SceneManager (sound cues, main loop) ───────── */
const greetingEl = $('greeting'), startEl = $('start'), skipBtn = $('skipBtn'), replayBtn = $('replayBtn'), muteBtn = $('muteBtn');
const flags = { greeting: false };
let now = reduced ? 100 : 0, last = performance.now(), running = false;

// Sound cues: [time in seconds, action]. A cue that is already late (e.g. after "Skip intro") is dropped, unless it is `keep` (music, ambience…)
const CUES = [
  { t: 0.1, keep: true, fn: () => Sfx.ambience() },
  { t: T.sky, fn: () => Sfx.whoosh(1.8, 250, 2500) },
  { t: T.moon, fn: () => Sfx.chime([84, 88, 91, 96]) },
  { t: T.city, fn: () => Sfx.whoosh(1.4, 150, 1200) },
  { t: T.sky, keep: true, fn: () => Sfx.music() },
  { t: T.tree, fn: () => Sfx.treeBuild(5.5) },
  ...[0, 1, 2, 3, 4].map(i => ({ t: T.tree + i * 0.5 + 0.2, fn: () => Sfx.pop(i) })),      // one "pop" per present
  { t: T.star, fn: () => Sfx.starChime() },
  { t: T.lights, keep: true, fn: () => Sfx.lightsOn() },
  { t: T.spin, fn: () => Sfx.chime([79, 84, 88, 91, 96]) },
  { t: T.snow, keep: true, fn: () => Sfx.wind() }
].map(c => ({ ...c, done: false }));

function revealGreeting() {                       // each letter starts as random code and "decodes" into the real letter
  greetingEl.setAttribute('aria-label', CFG.greeting); greetingEl.replaceChildren();
  const letters = []; let n = 0;
  for (const word of CFG.greeting.split(' ')) {
    const w = document.createElement('span'); w.className = 'word'; w.setAttribute('aria-hidden', 'true');
    for (const real of word) { const s = document.createElement('span'); s.className = 'ch'; s.textContent = pick(CODE);
      w.append(s); letters.push({ s, real, idx: n, start: performance.now() + 150 + n++ * 90, state: 0 }); }
    greetingEl.append(w);
  }
  const tick = () => { let busy = false; const t = performance.now();
    for (const l of letters) { if (l.state === 2) continue; busy = true; const age = t - l.start; if (age < 0) continue;
      if (reduced || age > 750) { l.s.textContent = l.real; l.s.className = 'ch set'; l.state = 2; Sfx.letter(l.idx); }
      else { l.s.className = 'ch on'; const f = (age / 60) | 0; if (f !== l.f) { l.f = f; l.s.textContent = pick(CODE); } } }
    if (busy) requestAnimationFrame(tick); };
  tick();
}
function events() {
  for (const c of CUES) if (!c.done && now >= c.t) { c.done = true; if (now - c.t < 0.6 || c.keep) c.fn(); }
  if (!flags.greeting && now >= T.greeting) { flags.greeting = true; skipBtn.hidden = true; replayBtn.hidden = false; track('finished'); Sfx.greetingChord(); revealGreeting(); }
}
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000); last = ts;                  // dt is capped so a background tab doesn't "jump"
  if (running) { now += dt; events(); }
  spin += spinSpeed(now) * dt;
  updateRain(now, dt); updateSnow(now, dt); updateFireworks(now, dt); draw(now);
  requestAnimationFrame(frame);
}
function replay() {
  now = 0; spin = 0; flags.greeting = false; CUES.forEach(c => { c.done = false; }); greetingEl.replaceChildren();
  rockets = []; sparks = []; flashes = []; nextShot = 0; introDone = false; skipBtn.hidden = false; replayBtn.hidden = true; initRain();
}

$('startBtn').onclick = () => { track('opened'); Sfx.init(); startEl.classList.add('gone'); running = true; last = performance.now(); };
skipBtn.onclick = () => { introDone = true; now = Math.max(now, T.greeting - 0.2); };
replayBtn.onclick = replay;
muteBtn.onclick = () => { muteBtn.textContent = Sfx.toggle() ? 'Sound: off' : 'Sound: on'; };
// Optional visitor counter (OFF unless config.js → goatcounter is filled in). Personal link: …/index.html?for=anna
const who = (new URLSearchParams(location.search).get('for') || '').replace(/[^\w-]/g, '').slice(0, 30);
function track(name) { try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name + (who ? '-' + who : ''), title: name, event: true }); } catch (e) { /* analytics must never break the show */ } }
if (CFG.goatcounter) { const sc = document.createElement('script'); sc.async = true; sc.src = 'https://gc.zgo.at/count.js';
  sc.dataset.goatcounter = `https://${CFG.goatcounter}.goatcounter.com/count`; document.head.append(sc); }
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { layout(); build(); initRain(); initSnow(); }, 150); });

try {
  layout(); build(); initRain(); initSnow();
  skipBtn.hidden = reduced;
  requestAnimationFrame(t => { last = t; frame(t); });
} catch (err) {
  console.error('Code Christmas failed to start:', err);
  document.body.insertAdjacentHTML('beforeend', '<p class="nojs">Sorry — the animation could not start in this browser.</p>');
}
})();