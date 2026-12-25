/* เพลงและเสียงประกอบ สังเคราะห์ในเว็บทั้งหมด ไม่มีไฟล์เสียง
   ระหว่างที่เด็กต้องเปล่งเสียง จะเงียบสนิท เพื่อไม่ให้ไมค์ได้ยินเสียงจากลำโพง */
const Sound = (() => {
  let ctx, out, music, fx, timer = 0, next = 0, step = 0, wantMusic = false, enabled = true, calm = false;
  const NOTE = n => 440 * Math.pow(2, (n - 69) / 12), BEAT = .42;
  const TUNE = [72, 0, 76, 79, 81, 0, 79, 0, 76, 0, 79, 76, 74, 0, 0, 0, 72, 0, 74, 76, 79, 0, 84, 0, 81, 79, 76, 74, 72, 0, 0, 0];
  const CHORDS = [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]];

  function ready() {
    if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => { }); return true; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); out = ctx.createGain(); out.gain.value = .9; const comp = ctx.createDynamicsCompressor(); out.connect(comp).connect(ctx.destination);
    music = ctx.createGain(); music.gain.value = 0; music.connect(out); fx = ctx.createGain(); fx.connect(out);
    return true;
  }
  function tone(bus, freq, at, dur, vol, type = 'sine', to = 0, soft = .008) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, at); if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(.0001, at); g.gain.linearRampToValueAtTime(vol, at + soft); g.gain.exponentialRampToValueAtTime(.0001, at + dur); o.connect(g).connect(bus); o.start(at); o.stop(at + dur + .05);
  }
  const bell = (bus, n, at, dur, vol) => { tone(bus, NOTE(n), at, dur, vol); tone(bus, NOTE(n) * 4, at, dur * .25, vol * .16); };
  const bubble = (at, vol, base = 300 + Math.random() * 500) => tone(fx, base, at, .13, vol, 'sine', base * 2.6);
  function crunch(at, vol) {
    const n = Math.floor(ctx.sampleRate * .09), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 700; g.gain.value = vol; s.connect(f).connect(g).connect(fx); s.start(at);
  }
  function schedule() { // ต่อโน้ตล่วงหน้าทีละนิด
    while (next < ctx.currentTime + .5) {
      const i = step % TUNE.length; if (TUNE[i]) bell(music, TUNE[i], next, .9, .11);
      if (i % 8 === 0) CHORDS[i / 8].forEach(n => tone(music, NOTE(n), next, BEAT * 8, .045, 'triangle', 0, .7));
      if (Math.random() < .07) tone(music, 260 + Math.random() * 400, next + Math.random() * .3, .16, .035, 'sine', 900 + Math.random() * 600);
      next += BEAT; step++;
    }
  }
  function setMusic(on) {
    if (!ctx || on === wantMusic) return; wantMusic = on; const t = ctx.currentTime; music.gain.cancelScheduledValues(t); music.gain.setValueAtTime(music.gain.value, t);
    music.gain.linearRampToValueAtTime(on ? .55 : 0, t + (on ? 1.2 : .08)); clearInterval(timer);
    if (on) { next = t + .1; schedule(); timer = setInterval(schedule, 120); }
  }
  const run = f => { if (enabled && ready()) f(ctx.currentTime + .02); };
  const PETS = { clown: [76, 83], turtle: [60, 67], dolphin: [84, 91], octo: [65, 72], horse: [79, 86], seal: [67, 64] };

  return {
    unlock() { if (enabled) ready(); },
    set(on, quiet) { enabled = on; calm = quiet; if (!on) { setMusic(false); if (fx) fx.gain.value = 0; } else if (fx) fx.gain.value = 1; },
    music(on) { setMusic(on && enabled && !calm && !document.hidden); },
    hush() { setMusic(false); },
    click() { run(t => bubble(t, .14, 520)); },
    pet(k) { run(t => { const [a, b] = PETS[k] || PETS.clown; tone(fx, NOTE(a), t, .16, .14, 'triangle', NOTE(a + 3)); tone(fx, NOTE(b), t + .15, .24, .14, 'triangle', NOTE(b - 2)); bubble(t + .05, .07); }); },
    start() { run(t => { for (let i = 0; i < 4; i++) bubble(t + i * .06, .1, 340 + i * 130); }); },
    arrive() { run(t => { [76, 79, 84].forEach((n, i) => bell(fx, n, t + i * .11, .6, .13)); }); },
    munch() { run(t => { for (let i = 0; i < 8; i++) { crunch(t + .45 + i * .34, .5); if (i % 2) tone(fx, 190, t + .52 + i * .34, .11, .09, 'sine', 140); } }); },
    win() { run(t => { [72, 76, 79, 84].forEach((n, i) => bell(fx, n, t + i * .16, 1, .15)); [72, 76, 79, 84, 88].forEach(n => bell(fx, n, t + .8, 1.6, .075)); if (!calm) for (let i = 0; i < 16; i++) bubble(t + .2 + Math.random() * 1.8, .07); }); }
  };
})();
