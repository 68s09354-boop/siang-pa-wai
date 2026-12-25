/* ฟังไมค์: เดินเฉพาะตอนลากเสียงต่อเนื่อง (รูปเสียงต้องนิ่ง คำพูดทั่วไปรูปเสียงเปลี่ยนตลอดจึงไม่นับ)
   ถ้าสอนเสียงสระของเด็กไว้ จะตรวจด้วยว่าเป็นสระที่ฝึกอยู่ หยุดเสียงแล้วหยุดทันที ไม่มีการบันทึกหรือส่งเสียงออกจากเครื่อง
   เก็บเฉพาะตัวเลขสรุปรูปเสียง 12 ค่าต่อสระ ซึ่งย้อนกลับเป็นเสียงไม่ได้ */
const Voice = (() => {
  let ctx, an, buf, stream, floor = -62, cal = 0, calV = [], gate = false, last = 0, since = 0, mute = 0, low = [];
  let spec, bands, hist = [], soft = null, anchor = null;
  // ปกติ / เข้มงวด: เวลาที่ต้องนิ่ง (วินาที), ความเปลี่ยนรูปเสียงที่ยอมได้, ระยะห่างจากเสียงที่สอนไว้
  // ปกติ / เข้มงวด: ช่วงเวลาที่รูปเสียงต้องนิ่ง (วินาที), ความแกว่งที่ยอมได้, ระยะห่างจากเสียงที่สอนไว้
  const RULES = [null, { need: .45, short: .22, wob: 3.2, far: 17, near: 1.12 }, { need: .55, short: .3, wob: 2.8, far: 13, near: 1 }];
  const HOLD = 90; // มิลลิวินาที: กันเสียงสะดุดเล็ก ๆ ระหว่างลมหายใจเดียว
  const api = {
    ready: false, level: 0, on: false, voice: false, why: '', flux: 0, dist: 0, strict: 1, short: false, expect: null, prints: {},
    get shape() { return anchor ? anchor.slice() : null; }, db: -90, run: 0, best: 0, margin: 10, voicedOnly: true, get floor() { return floor; }, get calibrating() { return cal > 0; },
    async start() {
      if (api.ready && stream && stream.active) { await ctx.resume(); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('insecure');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
      an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0; buf = new Float32Array(2048); spec = new Float32Array(1024); bands = makeBands(ctx.sampleRate / 2048); ctx.createMediaStreamSource(stream).connect(an);
      api.ready = true; api.calibrate();
    },
    wake() { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => { }); }, // iOS พักไมค์เมื่อมีสายเข้าหรือสลับแอป
    calibrate() { cal = .8; calV = []; },
    hush(ms) { mute = Math.max(mute, performance.now() + ms); quiet(); },
    unhush(ms) { mute = performance.now() + ms; },
    reset() { api.run = 0; api.best = 0; quiet(); },
    tick(dt) {
      const now = performance.now(); if (!api.ready) { quiet(); api.level = 0; return; }
      an.getFloatTimeDomainData(buf); let s = 0; const N = 1536; for (let i = 2048 - N; i < 2048; i++) s += buf[i] * buf[i];
      const db = api.db = 10 * Math.log10(s / N + 1e-10);
      if (now < mute) { quiet(); api.level *= .8; api.run = 0; return; }
      if (cal > 0) { cal -= dt; calV.push(db); if (cal <= 0) { calV.sort((a, b) => a - b); floor = Math.min(-38, Math.max(-78, calV[calV.length >> 1])); } quiet(); api.level = 0; return; }
      if (!gate) { low.push(db); if (low.length > 90) { low.sort((a, b) => a - b); floor += (Math.min(-34, Math.max(-78, low[30])) - floor) * .5; low = []; } }
      const th = Math.max(-58, floor + api.margin), loud = db > (gate ? th - 3 : th);
      const good = loud && (!api.voicedOnly || periodic() > (gate ? .38 : .52));
      if (good) { last = now; since += dt; } else since = 0;
      gate = gate ? now - last < HOLD : since > .045;
      api.voice = gate; if (!gate) { forget(); api.why = ''; api.on = false; } else if (good) api.on = judge(dt); // ช่วงสะดุดสั้น ๆ คงผลเดิม
      api.level += (Math.min(1, Math.max(0, (db - th + 4) / 28)) - api.level) * .4;
      if (api.on) { api.run += dt; api.best = Math.max(api.best, api.run); } else api.run = 0;
    }
  };
  function quiet() { gate = false; api.on = api.voice = false; forget(); api.why = ''; }
  function forget() { hist = []; soft = anchor = null; }
  function makeBands(hz) { // 24 ช่วงความถี่แบบสเกลการได้ยิน 150–6000 Hz
    const mel = f => 2595 * Math.log10(1 + f / 700), inv = m => 700 * (10 ** (m / 2595) - 1), a = mel(150), b = mel(6000);
    return Array.from({ length: 25 }, (_, i) => Math.round(inv(a + (b - a) * i / 24) / hz));
  }
  function shapeNow() { // รูปเสียง (เซปสตรัม 12 ค่า) ไม่ขึ้นกับความดัง
    an.getFloatFrequencyData(spec); const e = [];
    for (let b = 0; b < 24; b++) { let s = 0, n = 0; for (let i = bands[b]; i <= Math.max(bands[b], bands[b + 1] - 1); i++) { s += 10 ** (Math.max(-140, spec[i]) / 10); n++; } e.push(10 * Math.log10(s / n + 1e-14)); }
    const top = Math.max(...e); for (let b = 0; b < 24; b++) e[b] = Math.max(e[b], top - 38);
    return Array.from({ length: 12 }, (_, k) => e.reduce((s, v, b) => s + v * Math.cos(Math.PI * (k + 1) * (b + .5) / 24), 0) / 12);
  }
  const apart = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
  function judge(dt) {
    const R = RULES[api.strict], c = shapeNow(); soft = soft ? soft.map((v, i) => v + (c[i] - v) * .5) : c;
    api.why = '';
    const need = R ? (api.short ? R.short : R.need) : .2;
    hist.push({ c: soft, dt }); let span = hist.reduce((t, f) => t + f.dt, 0); while (hist.length > 1 && span - hist[0].dt >= need) span -= hist.shift().dt;
    anchor = null; if (span < need) { if (R) api.why = 'unsteady'; return !R; }
    const mean = soft.map((_, i) => hist.reduce((t, f) => t + f.c[i], 0) / hist.length);
    // ความนิ่งดูจากโครงรูปเสียง 4 ค่าแรก คำพูดปกติเปลี่ยนพยางค์ตลอดจึงแกว่งเกินเกณฑ์
    const d = hist.map(f => apart(f.c.slice(0, 4), mean)).sort((x, y) => x - y); api.flux = d[Math.floor(d.length * .85)];
    if (R && api.flux > R.wob) { api.why = 'unsteady'; return false; }
    anchor = mean;
    if (!R) return true; // โหมดง่าย: มีเสียงก็พอ
    const want = (api.expect || []).filter(k => api.prints[k]); if (!want.length) return true;
    const mine = Math.min(...want.map(k => apart(anchor, api.prints[k]))), other = Math.min(Infinity, ...Object.keys(api.prints).filter(k => !api.expect.includes(k)).map(k => apart(anchor, api.prints[k])));
    api.dist = mine; if (mine > R.far || mine > other * R.near) { api.why = 'other'; return false; }
    return true;
  }
  function periodic() { // ความเป็นจังหวะของเส้นเสียง (75–1000 Hz) แยกเสียงคนจากเสียงลม เสียงพัดลม
    const st = Math.max(1, Math.round(ctx.sampleRate / 12000)), sr = ctx.sampleRate / st, n = Math.floor(2048 / st), x = new Float32Array(n); let m = 0;
    for (let i = 0; i < n; i++) { let a = 0; for (let j = 0; j < st; j++) a += buf[i * st + j]; x[i] = a / st; m += x[i]; } m /= n; for (let i = 0; i < n; i++) x[i] -= m;
    const lo = Math.floor(sr / 1000), hi = Math.min(Math.floor(sr / 75), n - 200), W = n - hi; let best = 0;
    for (let l = lo; l <= hi; l++) { let c = 0, a = 0, b = 0; for (let i = 0; i < W; i++) { c += x[i] * x[i + l]; a += x[i] * x[i]; b += x[i + l] * x[i + l]; } const r = c / (Math.sqrt(a * b) + 1e-9); if (r > best) { best = r; api.pitch = sr / l; } }
    return best;
  }

  /* เสียงตัวอย่างและเสียงชื่นชม */
  let voices = []; const load = () => voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; load(); if (window.speechSynthesis) speechSynthesis.onvoiceschanged = load;
  api.canSay = l => voices.some(v => v.lang.replace('_', '-').toLowerCase().startsWith(l));
  api.say = (text, l, done) => { if (!window.speechSynthesis) { done && done(); return false; } load(); const v = voices.find(v => v.lang.replace('_', '-').toLowerCase().startsWith(l)); if (!v) { done && done(); return false; }
    speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = .7; u.pitch = 1.1; let ended = false; const fin = () => { if (ended) return; ended = true; api.unhush(350); done && done(); }; u.onend = u.onerror = fin; setTimeout(fin, 6000); api.hush(7000); speechSynthesis.speak(u); return true; };
  api.chime = (notes, vol = .16) => { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); const t = ctx.currentTime; notes.forEach((f, i) => [1, 2.76, 5.4].forEach((h, k) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f * h; g.gain.setValueAtTime(0, t + i * .15); g.gain.linearRampToValueAtTime(vol / (1 + k * 4), t + i * .15 + .008); g.gain.exponentialRampToValueAtTime(.0001, t + i * .15 + .9 / (1 + k)); o.connect(g).connect(ctx.destination); o.start(t + i * .15); o.stop(t + i * .15 + 1); })); api.hush(notes.length * 150 + 900); } catch (e) { } };
  return api;
})();
