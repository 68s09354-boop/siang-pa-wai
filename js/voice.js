/* ฟังไมค์: เดินเฉพาะตอนลากเสียงต่อเนื่อง (รูปเสียงต้องนิ่ง คำพูดทั่วไปรูปเสียงเปลี่ยนตลอดจึงไม่นับ)
   และต้องเป็นเสียงสระของบทที่ฝึกอยู่ ใช้ตัวจำแนกสระในเครื่อง (NET) ได้เลยโดยไม่ต้องสอนก่อน ถ้าสอนเสียงของเด็กไว้จะแยกสระที่คล้ายกันได้แม่นขึ้น
   หยุดเสียงแล้วหยุดทันที ไม่มีการบันทึกหรือส่งเสียงออกจากเครื่อง
   เก็บเฉพาะตัวเลขสรุปรูปเสียง 12 ค่าต่อสระ ซึ่งย้อนกลับเป็นเสียงไม่ได้ */
const Voice = (() => {
  let ctx, an, buf, stream, floor = -62, cal = 0, calV = [], gate = false, last = 0, since = 0, mute = 0, low = [];
  let spec, bands, hist = [], soft = null, anchor = null;
  // ปกติ / เข้มงวด: ช่วงเวลาที่รูปเสียงต้องนิ่ง (วินาที), ความแกว่งที่ยอมได้, ความน่าจะเป็นขั้นต่ำว่าเป็นสระนี้, ยอมให้ห่างกว่าสระอื่นที่สอนไว้กี่เท่า
  const RULES = [null, { need: .45, short: .22, wob: 3.2, sure: .04, near: 1.25 }, { need: .55, short: .3, wob: 2.8, sure: .12, near: 1.1 }];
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
    if (!api.expect) return true; // ตอนสอนเสียง ยังไม่มีสระที่ต้องตรง
    if (!isVowel(R)) { api.why = 'other'; return false; }
    return true;
  }
  function isVowel(R) { // เสียงที่ลากอยู่ตรงกับสระของบทนี้ไหม
    const want = api.expect, P = guess(anchor), p = api.sure = want.reduce((s, k) => s + P[k], 0), ok = p >= R.sure * want.length;
    const near = ks => Math.min(Infinity, ...ks.filter(k => api.prints[k]).map(k => apart(anchor, api.prints[k])));
    const mine = api.dist = near(want); if (mine === Infinity || want.length > 3) return ok;
    const other = near(VOWELS.filter(k => !want.includes(k)));
    return (ok && mine <= other * R.near) || (mine <= Math.min(9, other * .8) && p >= .01); // เสียงเหมือนที่เด็กคนนี้สอนไว้ชัดเจน
  }
  /* ตัวจำแนกสระ 9 เสียง: โครงข่ายเล็ก 12 → 40 → 9 ฝึกจากเสียงสังเคราะห์หลายขนาดช่องปาก ระดับเสียง และไมค์ */
  const VOWELS = ['a', 'i', 'ue', 'u', 'e', 'ae', 'o', 'aw', 'oe'];
  const NET = { w1: [-.2209,.0619,.197,-.0656,-.3522,.1703,.0127,.0492,-.1617,-.076,.0736,-.0546,-.0898,.1858,.0789,-.273,.0483,.3969,.1022,-.1977,.2503,-.097,.0146,-.0596,-.0514,.0522,.1664,-.4111,.2621,.1583,-.2684,.0005,.0155,.2591,-.3888,.1968,-.2011,.2188,.0072,-.3947,.3218,-.0435,-.1503,-.0113,.1116,-.0589,.013,-.0318,.1062,-.1738,-.0372,.3083,-.2546,-.0703,.3147,-.2421,.0033,.1236,-.0987,.0362,-.1417,-.0005,.0663,.1172,-.3947,-.2489,.3064,.3492,-.1073,-.1943,.034,.1709,-.0975,.1191,-.1249,-.0021,-.2512,.0153,-.3434,-.1,.0143,.1253,-.0601,-.1059,-.073,-.0137,.1262,-.0127,-.0187,.151,-.0866,.2415,.1746,.1461,.0937,.5374,.0445,-.1661,.1544,.0327,-.0751,.2663,.2292,-.0185,-.0558,.0421,.0194,-.123,-.1583,-.1106,-.0039,-.176,.0113,-.0216,.1638,.2909,.0685,-.2824,-.0251,-.039,-.038,-.1609,.0026,.1705,-.13,-.2431,-.1415,.4269,-.2119,-.2116,.141,.114,.0405,-.0581,.0022,.2506,-.1289,.0713,.0769,.0085,.199,-.3138,.0913,.0199,-.1311,-.1341,.1435,-.0281,-.1246,-.2522,.2922,.1516,-.412,-.2375,.3026,-.2679,.1782,.0153,.1947,-.0719,-.3746,-.2106,.2414,-.0704,-.1283,.0036,.313,.2801,-.0553,-.0267,-.1841,.2555,.0073,-.1174,-.0693,.219,.2864,-.2868,-.0121,.0551,-.0178,.0773,-.1647,-.1838,-.0112,.0599,-.1132,-.2516,-.4401,-.1344,.2177,.2455,-.0022,.1293,.1202,.0212,-.1518,-.2604,-.1484,.0382,.0632,.1413,.1541,.1142,.0207,-.0374,-.005,-.0012,.2137,.3917,-.1793,-.2083,.2306,.0448,-.13,-.0207,-.1613,-.0891,-.2165,.0951,.1765,.1471,-.1405,.0489,.0194,.053,.074,-.2618,-.1058,.0272,.1209,.1484,.141,-.2004,.0572,-.1771,-.0177,.1305,.1969,-.211,-.0883,.0367,-.2576,-.0723,.1284,-.2217,-.0623,.3158,.0799,.1807,-.0696,-.4551,.2425,.0259,.0665,-.0545,-.2049,-.0267,.2398,.482,.2971,-.1431,-.3474,-.2844,-.0544,.0118,.0406,.0432,-.0412,-.2075,.1403,.4176,.4238,.1051,.023,-.1163,-.1152,.0025,.0164,-.0841,-.291,-.0303,.257,.2145,-.0984,-.0532,.2168,-.2394,.0598,-.2143,.185,.2041,-.1187,-.067,.0715,-.2339,-.0784,-.0401,.1705,.0656,.0885,.0335,-.0273,-.2086,.1736,.4365,.1555,.1217,.4576,.0188,-.1692,-.0276,-.1365,.0407,-.241,-.1061,.0728,.2469,-.0539,-.0646,.0361,-.025,-.0182,.1562,-.1538,-.0182,.0446,.0083,.1812,.2876,.3259,-.0655,.1914,-.0505,.1148,-.0886,-.1496,.051,.0237,-.0614,.1196,.1474,-.1786,.2043,.465,-.3116,-.1527,.0674,-.0777,-.0413,.0009,-.3008,.2505,.4248,.0351,-.4321,-.2333,.1488,.0866,-.1204,-.0015,.1916,-.0967,.2583,-.307,.0803,.4548,.3317,-.3202,-.3681,-.0239,.2124,-.1363,-.127,-.2006,.0557,.1371,.0004,.0474,.3182,.1494,.0111,.1081,-.0261,.0958,-.1985,-.0875,-.0891,.1109,-.0223,-.0046,-.0638,-.1912,-.263,-.095,.1588,.0079,.047,.0962,.059,.1509,.0865,.0965,-.2167,-.2553,-.4457,-.3332,-.1823,.0922,-.0542,-.1629,-.028,.1352,.237,-.1961,-.1562,.1519,-.0499,.1358,.3667,-.1332,-.0511,-.0044,.1846,.34,-.0602,-.0186,.1279,-.1599,-.2735,-.1034,-.0367,.1292,.0624,-.003,-.1131,-.1348,.0343,-.377,-.3329,.2132,.3192,.3255,.1509,.0179,-.0001,.0936,.1197,-.0775,-.0454,-.5007,-.2759,.0338,.2208,.2007,.3226,-.2031,-.0583,.0424,.2143,.1123,.0016,-.064,-.0048,-.0812,-.1287,.232,-.0199,.1294,.1225,-.3593,.2716,.0617,.1045,-.172,-.2347,.001,.2584,-.0792,-.112], b1: [2.276,.581,.059,1.151,-.052,1.584,1.012,1.2,-.121,2.736,1.227,.456,1.812,-2.369,1.286,.598,.8,.136,2.443,1.304,.914,-2.863,.755,1.189,-.043,-1.41,2.319,1.528,1.758,.882,-.268,2.032,-.746,.795,-.552,1.784,-1.603,.298,2.657,-.731], w2: [-.528,-.438,-.094,-.819,.056,-.106,-.558,-.376,.145,.151,.279,.077,.357,-.788,-.055,.05,-.869,.43,.282,.825,-.451,.392,-.346,-.282,.66,.746,-.163,-.408,-.151,.183,-.012,.336,.457,-.642,.23,.179,-.584,-.93,.378,.328,.274,.586,.431,1.102,.065,-.543,-.245,.597,.581,-1.034,-.276,-.232,-.111,.034,-.597,-.125,.456,-.266,-.026,.541,.07,-.528,.057,-.239,.311,-.532,-.275,.07,.158,-1.168,-.867,-.611,-1.456,.773,-.454,-.258,-.165,-.155,.228,-1.548,.065,-.989,.065,-1.108,.328,.694,-.174,.248,-.398,-.271,.467,.178,.279,-.623,.683,-.613,.421,.575,-.803,-.193,-.092,-.635,-.191,.917,-.457,-.426,-1.324,-.403,.255,.55,-.803,-.804,-.958,.327,-.05,-.02,.043,.522,.358,.106,.619,.38,-1.342,-.442,-1.57,.613,.15,.116,-.955,-.72,-1.527,-.072,-1.006,-.279,-1.058,.401,-.114,-.567,.486,.08,.429,.099,.227,-.237,-1.16,-.523,.568,-.646,-.524,.137,.728,-.476,-.632,.271,.639,-.345,.015,.214,.502,-.129,.361,.402,.451,.51,.429,-.835,.564,-.05,-.681,.423,-.283,.04,.293,.376,-.702,-.96,.474,-.656,-.434,-.301,.206,-.334,.17,-.388,1.089,.203,.043,.049,.005,-.414,-.481,0,-.028,-.031,-.695,-.701,-.163,.367,-.051,-1.385,-.178,-.208,.355,.092,.634,.305,-.286,-.048,.16,.374,.505,.676,-.014,.117,-.486,-.324,-.772,.384,.13,-.396,-1.005,.743,.446,.225,-.449,-.388,.056,.736,-.56,.932,-.398,-.223,-.026,-.266,-.164,-.269,-.315,-.255,.049,-.35,.206,.593,-1.46,.033,-1.111,.13,.392,-.05,-.641,-.271,-.889,-.288,-.589,.268,-.344,.482,-.112,.526,.264,.005,.698,.028,-.197,-.288,-.385,-.152,.343,-.449,-.772,-.044,.626,.709,.042,-.348,-.022,-.351,.215,-.118,-.556,-.069,-.719,.525,-.987,-.061,-.672,.331,-.2,-.704,-.037,-.132,.222,-.267,-.4,.783,-.054,.115,-.552,.349,.562,-.838,-.017,.23,-.482,.105,.401,.601,.513,.135,-.449,-.023,-.042,.357,.358,-.629,-.305,.747,.185,-.446,-.402,.313,-.921,-.571,-.159,-1.145,.057,.062,.232,-.266,.206,.799,-.06,-.097,.861,-.791,.657,-.043,.057,-.218,-.472,-.387,-.181,-.242,.431,.29,-.003,-.03,-.772,-.368,.43,.331,.242,.173,-.366,-.357,-.128,-.04,.747,.501,-.524,.395], b2: [-.441,-.367,.385,.062,.178,-.088,.24,-.487,.197] };
  function guess(c) {
    const layer = (x, w, b) => b.map((v, j) => { for (let i = 0; i < x.length; i++) v += x[i] * w[j * x.length + i]; return v; });
    const z = layer(layer(c, NET.w1, NET.b1).map(v => Math.max(0, v)), NET.w2, NET.b2), top = Math.max(...z), e = z.map(v => Math.exp(v - top)), sum = e.reduce((s, v) => s + v, 0);
    return Object.fromEntries(VOWELS.map((k, i) => [k, e[i] / sum]));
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
