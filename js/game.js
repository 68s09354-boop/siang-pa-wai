/* ตัวเกม */
const Game = (() => {
  const $ = i => document.getElementById(i), { lerp } = Animals;
  const store = (() => { try { return JSON.parse(localStorage.getItem('siang-pa-wai')) || {}; } catch (e) { return {}; } })();
  const S = Object.assign({ animal: 'clown', scene: 'ar', sec: 6, margin: 10, voiced: true, hold: false, sound: true, strict: 1, prints: {}, calm: matchMedia('(prefers-reduced-motion:reduce)').matches, done: {} }, store);
  const GUEST = JSON.parse(JSON.stringify(S, (k, v) => k === 'done' ? undefined : v));
  const save = () => { if (Account.active) return Account.saveSettings(S); try { localStorage.setItem('siang-pa-wai', JSON.stringify(S)); } catch (e) { } };
  const pals = {}, pics = {}; let pal, screen = 'load', set = 'vowel', item, idx = 0, st = 'idle', prog = 0, stT = 0, head = 0, held = false, best = 0, micOK = false, started = false;
  const show = s => { document.body.dataset.screen = screen = s; awake(); };
  let lock = null, locking = false; // เด็กใช้เสียงไม่ได้แตะจอ จึงกันจอดับระหว่างเล่น
  async function awake() {
    const want = screen === 'play' && !document.hidden; if (!navigator.wakeLock || locking) return;
    if (!want) { if (lock) { lock.release().catch(() => { }); lock = null; } return; } if (lock && !lock.released) return;
    locking = true; try { lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; } locking = false; if (screen !== 'play') awake();
  }
  let tt; const toast = m => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), 4200); };
  const ask = (t, p, yes, no) => new Promise(r => { $('askTitle').textContent = t; $('askText').textContent = p; $('askYes').textContent = yes; $('askNo').textContent = no; $('ask').showModal(); $('askYes').onclick = () => { $('ask').close(); r(true); }; $('askNo').onclick = () => { $('ask').close(); r(false); }; $('ask').oncancel = () => r(false); });
  const food = () => World.foods[pal.def.foodKind];
  const endX = () => World.foodSpot.position.x - pal.def.eat * pal.def.scale - .12;

  function choose(k) {
    if (pal) World.stage.remove(pal.group); pal = pals[k]; World.stage.add(pal.group); S.animal = k; save(); World.setAnimal(k);
    document.querySelectorAll('#animals button').forEach(b => b.setAttribute('aria-checked', b.dataset.k === k));
  }
  const applySound = () => { Sound.set(S.sound, S.calm); const b = $('bSound'); b.classList.toggle('off', !S.sound); b.setAttribute('aria-pressed', S.sound); };
  function goHome() { World.ar.on && World.arStop(); st = 'home'; $('play').classList.remove('won'); World.fprog[0] = 0; World.fprog[1] = 1; pal.group.position.set(-3.1, 0, World.pathZ(-3.1) + .1); head = pal.def.home || .5; World.setShot({ kind: 'home' }, pal, true); show(!started ? 'start' : Account.active ? 'home' : 'login'); }
  function start() { started = true; if (Account.active) goHome(); else { show('login'); Account.gate(); } } // กดเริ่มก่อน แล้วจึงเข้าสู่ระบบ
  function backToStart() { started = false; goHome(); }
  function goGrid(s) {
    if (!Account.gate()) return;
    set = s || set; if (World.ar.on) World.arStop(); st = 'home'; const L = LESSONS[set]; $('gridTitle').textContent = L.title; $('gridCount').textContent = `ฝึกแล้ว ${L.items.filter(i => S.done[i.id]).length} จาก ${L.items.length}`;
    $('tiles').replaceChildren(...L.items.map((it, i) => { const b = document.createElement('button'), a = document.createElement('b'), c = document.createElement('span'); a.textContent = it.show; const d = S.done[it.id]; c.textContent = d > .1 ? `ยาวสุด ${d.toFixed(1)} วิ` : d ? 'ฝึกแล้ว' : it.name; if (d) b.className = 'done'; if (it.en) b.classList.add('en'); b.append(a, c); b.onclick = () => open(i); return b; })); show('grid');
  }

  let busy = false;
  async function open(i) { if (busy) return; busy = true; try { await openItem(i); } finally { busy = false; } }
  async function openItem(i) {
    idx = i; item = LESSONS[set].items[i]; micOK = true; Sound.hush(); if (S.scene === 'ar' && !World.ar.on) World.motion();
    try { await Voice.start(); } catch (e) {
      micOK = false; const why = e.message === 'insecure' ? 'หน้านี้ต้องเปิดผ่าน https หรือ localhost เบราว์เซอร์จึงจะให้ใช้ไมค์' : e.name === 'NotFoundError' ? 'ไม่พบไมโครโฟนในเครื่องนี้ ลองเสียบไมค์แล้วเปิดใหม่' : /FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent) ? 'แอปนี้ไม่ให้เว็บใช้ไมค์ กดเมนูของแอปแล้วเลือกเปิดใน Safari หรือ Chrome' : /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1) ? 'กดปุ่มข้างที่อยู่เว็บ เลือกการตั้งค่าเว็บไซต์ แล้วอนุญาตไมโครโฟน จากนั้นโหลดหน้าใหม่' : 'เบราว์เซอร์ยังไม่อนุญาตให้ใช้ไมโครโฟน กดรูปแม่กุญแจข้างที่อยู่เว็บ แล้วเลือกอนุญาตไมโครโฟน';
      if (!await ask('ยังใช้ไมโครโฟนไม่ได้', why, 'เล่นแบบกดค้าง', 'กลับ')) return;
    }
    if (S.scene === 'ar' && !World.ar.on) await camOn(); begin();
  }
  async function camOn() { try { await World.arStart(); return true; } catch (e) { toast('เปิดกล้องไม่ได้ เลยพาไปเล่นใต้ทะเลแทน'); return false; } }
  function begin() {
    show('play'); $('play').classList.remove('won'); $('letter').textContent = item.show; $('word').textContent = item.name; $('card').className = item.en ? 'en' : ''; $('hold').hidden = micOK && !S.hold; $('mic').hidden = !micOK;
    $('tAnimal').src = pics[S.animal]; $('tFood').src = pics['f_' + S.animal]; $('tHome').src = pics.house;
    Voice.margin = +S.margin; Voice.voicedOnly = S.voiced; Voice.strict = +S.strict; Voice.prints = S.prints || {}; Voice.expect = item.sounds; Voice.short = !!item.short; Voice.reset(); Sound.hush(); Sound.start(); Voice.hush(500); if (micOK) Voice.calibrate(); talkUntil = 0;
    World.fprog[0] = World.fprog[1] = 0; prog = 0; best = 0; held = false; head = Math.PI / 2; food().children.forEach(c => c.visible = true); enter('go'); place(); World.setShot({ kind: 'walk', dir: 1 }, pal, true); syncCam();
  }
  const syncCam = () => { $('bCam').classList.toggle('on', World.ar.on); $('bCenter').hidden = !World.ar.on; };
  function enter(s) { st = s; stT = 0; $('tFood').classList.toggle('goal', s === 'go'); $('tHome').classList.toggle('goal', s === 'back'); }
  function place() { const x = lerp(World.X0, endX(), prog); pal.group.position.set(x, 0, World.pathZ(x)); }
  function win() {
    enter('win'); World.setShot({ kind: 'win' }, pal); World.party(pal.group.position.x, pal.group.position.z); if (Account.active) Account.record(item.id, Math.max(best, .1)); else { S.done[item.id] = Math.max(S.done[item.id] || 0, best, .1); save(); }
    Sound.win();
    $('winTitle').textContent = `${pal.def.th}ถึงบ้านแล้ว`; $('winText').textContent = best > .3 ? `เปล่งเสียง “${item.show}” ยาวที่สุด ${best.toFixed(1)} วินาที` : 'เก่งมาก ไปกันต่อนะ'; $('next').textContent = idx + 1 < LESSONS[set].items.length ? `ไปต่อที่ ${LESSONS[set].items[idx + 1].show}` : 'เลือกตัวใหม่'; $('play').classList.add('won');
  }

  /* ---------- ทุกเฟรม ---------- */
  let prev = performance.now(), cueWas = '', puff = 0, talkUntil = 0;
  const cue = t => { if (t !== cueWas) $('cue').textContent = cueWas = t; };
  function step(now) {
    requestAnimationFrame(step); const dt = Math.min(.05, (now - prev) / 1000); prev = now; Sound.music(!busy && !$('train').open && !(screen === 'play' && st !== 'win')); if (screen === 'grid' || screen === 'login' || document.hidden) return; stT += dt;
    if (screen === 'play') Voice.tick(dt); let speed = 0, eat = false, joy = false, want = head;
    const talking = held || (micOK && Voice.on), len = endX() - World.X0;
    if (talking) talkUntil = now + 600; const shown = now < talkUntil; // หน้าจอค่อย ๆ เปลี่ยน ไม่กะพริบตามเสียงที่ขาดช่วง
    if (st === 'go' || st === 'back') {
      const d = st === 'go' ? 1 : -1, x = pal.group.position.x; want = Math.atan2(d, d * World.slope(x));
      const turned = Math.abs(want - head) < .5;
      if (talking && turned && !$('ask').open) { speed = len / S.sec; prog = Math.min(1, Math.max(0, prog + d * dt / S.sec)); best = Math.max(best, Voice.run); place(); World.fprog[st === 'go' ? 0 : 1] = st === 'go' ? prog : 1 - prog; }
      cue(Voice.calibrating && micOK ? 'ฟังเสียงห้องสักครู่ เงียบนิดนึงนะ' : shown ? item.cue : micOK && Voice.why === 'other' ? `ยังไม่ใช่เสียง “${item.show}” ลองอีกทีนะ` : micOK && Voice.voice && Voice.why === 'unsteady' ? 'ลากเสียงยาว ๆ นะ' : stT < .5 && st === 'back' ? 'อิ่มแล้ว' : (micOK ? `เปล่งเสียง “${item.show}” ` : 'กดปุ่มค้างไว้ ') + (st === 'go' ? 'ไปกินอาหาร' : 'กลับบ้าน'));
      if (st === 'go' && prog >= 1) { enter('eat'); Sound.arrive(); Sound.munch(); } else if (st === 'back' && prog <= 0) win();
    } else if (st === 'eat') {
      want = Math.PI / 2; eat = stT < 3.6; joy = stT >= 3.7; cue(eat ? 'หม่ำ หม่ำ' : 'อร่อยจัง ขอบคุณนะ');
      const c = food().children, n = Math.floor(Math.min(1, stT / 3.6) * c.length * .85); c.forEach((o, i) => o.visible = i < c.length - n);
      if (stT > 4.9) { enter('back'); World.setShot({ kind: 'walk', dir: -1 }, pal); Voice.reset(); }
    } else if (st === 'win') { joy = stT < 5; want = pal.def.home || .55; } else if (st === 'home') want = pal.def.home || .5;
    if (speed && (puff -= dt) < 0) { puff = .11 - Voice.level * .05; const d = Math.sin(head), q = pal.group.position; World.bubble(q.x + d * pal.def.eat * .8, .95 * pal.def.scale, q.z + .15, .015 + Math.random() * .03 + Voice.level * .03); }
    head = lerp(head, want, 1 - Math.exp(-dt * 5)); pal.group.rotation.y = head;
    const cw = World.cam.getWorldPosition(new THREE.Vector3()); World.stage.worldToLocal(cw); let face = Math.atan2(cw.x - pal.group.position.x, cw.z - pal.group.position.z) - head; face = Math.atan2(Math.sin(face), Math.cos(face));
    Animals.time.value += 0; pal.update(dt, { speed, eat, joy, calm: S.calm, face: Animals.clamp(face, -.8, .8) });
    if (screen === 'play') {
      $('mic').classList.toggle('on', shown); $('ring').style.transform = `scale(${shown ? 1.04 + Voice.level * .3 : Voice.level * .9})`; $('card').style.transform = `scale(${S.calm ? 1 : 1 + (shown ? .05 + Voice.level * .07 : 0)})`;
      $('tAnimal').style.left = prog * 100 + '%'; const f = $('fill').style; if (st === 'back' || st === 'win') { f.left = prog * 100 + '%'; f.right = 0; } else { f.left = 0; f.right = 100 - prog * 100 + '%'; }
    }
    World.render(dt, pal, S.calm);
  }

  /* ---------- ปุ่ม ---------- */
  function wire() {
    addEventListener('pointerdown', () => { Sound.unlock(); Voice.wake(); }, true); addEventListener('touchend', () => { Sound.unlock(); Voice.wake(); }, true); addEventListener('keydown', () => Sound.unlock(), true);
    addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.closest('#animals') && !['hold', 'bHear'].includes(b.id) && !(screen === 'play' && st !== 'win')) Sound.click(); });
    $('bSound').onclick = () => { S.sound = !S.sound; save(); applySound(); };
    document.querySelectorAll('[data-set]').forEach(b => b.onclick = () => goGrid(b.dataset.set)); document.querySelector('[data-go]').onclick = goHome; $('bStart').onclick = start; $('bGate').onclick = backToStart;
    $('bBack').onclick = () => { window.speechSynthesis && speechSynthesis.cancel(); Voice.unhush(0); $('play').classList.remove('won'); goGrid(); };
    $('bHear').onclick = () => { if (!Voice.say(item.say, item.en ? 'en' : 'th')) toast(`เครื่องนี้ไม่มีเสียงอ่านภาษา${item.en ? 'อังกฤษ' : 'ไทย'} ให้ผู้ใหญ่ช่วยอ่านให้ฟังนะ`); };
    $('bCam').onclick = async () => { if (World.ar.on) { World.arStop(); S.scene = 'meadow'; World.setShot({ kind: st === 'win' ? 'win' : 'walk', dir: st === 'back' ? -1 : 1 }, pal, true); } else if (await camOn()) S.scene = 'ar'; save(); syncCam(); };
    $('bCenter').onclick = () => { World.recenter(); World.ar.turn = 0; World.ar.scale = 1; };
    $('again').onclick = begin; $('next').onclick = () => idx + 1 < LESSONS[set].items.length ? (idx++, item = LESSONS[set].items[idx], begin()) : goGrid();
    const h = $('hold'); h.onpointerdown = e => { held = true; h.setPointerCapture(e.pointerId); }; h.onpointerup = h.onpointercancel = () => held = false; h.oncontextmenu = e => e.preventDefault();
    addEventListener('keydown', e => { if (e.code === 'Space' && screen === 'play' && !$('hold').hidden) { held = true; e.preventDefault(); } }); addEventListener('keyup', e => { if (e.code === 'Space') held = false; }); addEventListener('blur', () => held = false);
    /* AR: ลากเพื่อหมุนฉาก ถ่างนิ้วเพื่อขยาย */
    const pt = new Map(), cv = $('stage'); let gap = 0; cv.onpointerdown = e => { pt.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; }; cv.onpointermove = e => { const p = pt.get(e.pointerId); if (!p || !World.ar.on) return; if (pt.size === 1) World.ar.turn += (e.clientX - p[0]) * .006; pt.set(e.pointerId, [e.clientX, e.clientY]); if (pt.size === 2) { const [a, b] = [...pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) World.ar.scale = Animals.clamp(World.ar.scale * d / gap, .4, 2.5); gap = d; } }; cv.onpointerup = cv.onpointercancel = e => pt.delete(e.pointerId); cv.onwheel = e => { if (World.ar.on) World.ar.scale = Animals.clamp(World.ar.scale * (1 - e.deltaY * .001), .4, 2.5); };
    /* ตั้งค่า */
    const F = { sScene: 'scene', sSec: 'sec', sMargin: 'margin', sStrict: 'strict' }, K = { sVoiced: 'voiced', sHold: 'hold', sCalm: 'calm', sSound: 'sound' };
    $('gear').onclick = () => { for (const k in F) $(k).value = S[F[k]]; for (const k in K) $(k).checked = S[K[k]]; $('settings').showModal(); };
    for (const k in F) $(k).onchange = e => { S[F[k]] = k === 'sScene' ? e.target.value : +e.target.value; save(); }; for (const k in K) $(k).onchange = e => { S[K[k]] = e.target.checked; save(); applySound(); };
    $('tClose').onclick = () => $('train').close(); $('train').onclose = () => { taking = null; }; $('tClear').onclick = () => { taking = null; S.prints = {}; save(); trainList(); $('tMsg').textContent = 'ลบเสียงที่สอนไว้แล้ว'; };
    $('sTrain').onclick = () => { $('settings').close(); train(); };
    $('sClose').onclick = () => $('settings').close(); $('sReset').onclick = async () => { $('settings').close(); if (await ask('ล้างผลการฝึกทั้งหมดไหม', 'เวลาที่บันทึกไว้ของทุกตัวจะหายไปและเรียกคืนไม่ได้', 'ล้างเลย', 'เก็บไว้')) { if (Account.active) { try { await Account.clearResults(); S.done = {}; } catch (e) { return toast(e.message); } } else { S.done = {}; save(); } toast('ล้างผลการฝึกแล้ว'); } };
    addEventListener('visibilitychange', () => { held = false; awake(); if (document.hidden) Sound.hush(); if (!document.hidden && Voice.ready) Voice.start().catch(() => { }); });
  }

  /* สลับผู้เล่น: ใช้ค่าและผลของนักเรียนที่เลือก หรือของเครื่องนี้เมื่อไม่ได้เลือก */
  function useProfile(p) {
    let guest = null; if (!p) { try { guest = JSON.parse(localStorage.getItem('siang-pa-wai')); } catch (e) { } }
    Object.assign(S, GUEST, p ? p.settings : guest, { done: p ? p.done : (guest && guest.done) || {} });
    const k = pals[S.animal] ? S.animal : 'clown'; if (pal !== pals[k]) { World.stage.remove(pal.group); pal = pals[k]; World.stage.add(pal.group); World.setAnimal(k); }
    S.animal = k; applySound(); document.querySelectorAll('#animals button').forEach(b => b.setAttribute('aria-checked', b.dataset.k === k)); goHome();
  }

  /* ---------- สอนเสียงสระของเด็ก ---------- */
  let taking = null;
  const trainList = () => $('tKeys').replaceChildren(...LESSONS.base.map(v => { const b = document.createElement('button'), a = document.createElement('b'), c = document.createElement('small'); b.type = 'button'; a.textContent = v.show; c.textContent = S.prints[v.k] ? 'สอนแล้ว ✓' : 'แตะแล้วพูด'; b.className = S.prints[v.k] ? 'done' : ''; b.onclick = () => take(v); b.append(a, c); return b; }));
  async function train() {
    Sound.hush(); trainList(); $('tMsg').textContent = 'แตะสระ แล้วให้เด็กลากเสียงนั้นยาวประมาณ 2 วินาที'; $('tBar').style.width = '0'; $('train').showModal();
    try { await Voice.start(); } catch (e) { $('tMsg').textContent = 'ยังใช้ไมโครโฟนไม่ได้ กดอนุญาตไมโครโฟนก่อน'; }
  }
  async function take(v) {
    if (taking) return; if (!Voice.ready) { $('tMsg').textContent = 'ยังใช้ไมโครโฟนไม่ได้ กดอนุญาตไมโครโฟนแล้วเปิดหน้านี้ใหม่'; return; }
    const me = taking = {}, got = []; Sound.hush(); Voice.expect = null; Voice.strict = 1; Voice.margin = +S.margin; Voice.voicedOnly = S.voiced; Voice.reset(); Voice.hush(350); Voice.calibrate();
    let last = performance.now(), waited = 0;
    while (taking === me && $('train').open && got.length < 70 && waited < 12) {
      await new Promise(requestAnimationFrame); const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now; waited += dt; Voice.tick(dt);
      const c = Voice.on && Voice.shape; if (c) got.push(c);
      $('tMsg').textContent = Voice.calibrating ? 'เงียบสักครู่นะ' : `พูด “${v.show}” ลากยาว ๆ`; $('tBar').style.width = Math.min(100, got.length / 70 * 100) + '%';
    }
    if (taking !== me) return; taking = null; if (!$('train').open) return;
    if (got.length < 35) { $('tMsg').textContent = 'ยังได้ยินเสียงลากไม่พอ ลองแตะแล้วพูดใหม่อีกครั้ง'; return; }
    S.prints = { ...S.prints, [v.k]: got[0].map((_, i) => Math.round(got.reduce((s, c) => s + c[i], 0) / got.length * 100) / 100) }; save(); trainList(); $('tMsg').textContent = `จำเสียง “${v.show}” แล้ว`;
  }

  (async () => {
    const pause = () => new Promise(r => setTimeout(r, 20)); let i = 0; if (document.fonts) document.fonts.ready.then(() => { });
    for (const k of Animals.keys) {
      $('loadText').textContent = `กำลังปลุก${Animals.DEF[k].th}`; await pause(); const a = pals[k] = Animals.build(k, World.quality), s = a.def.scale; a.update(.016, { speed: 0 });
      const [py, pd] = a.def.pic;
      pics[k] = World.snapshot(a.group, { clown: '#4bb4cf', turtle: '#f2c45a', dolphin: '#f39a86', octo: '#8fd0c4', horse: '#5a8fc4', seal: '#3f9bb5' }[k], (c, o) => { o.rotation.y = { clown: .95, dolphin: .8, horse: .8 }[k] || .45; c.position.set(0, py * s + .35, pd * s); c.lookAt(0, py * s, 0); });
      pics['f_' + k] = World.snapshot(World.foods[a.def.foodKind], '#dff1f4', (c, o) => { o.position.set(0, 0, 0); c.position.set(0, 1.05, 1.3); c.lookAt(0, .08, 0); }); $('loadBar').style.width = ++i / 7 * 100 + '%'; await pause();
    }
    World.setAnimal('clown'); pics.house = World.snapshot(World.house, '#4bb4cf', (c, o) => { o.position.set(0, 0, 0); o.rotation.y = .5; o.scale.setScalar(1); c.position.set(0, 1.9, 7.4); c.lookAt(0, 1.2, 0); });
    $('animals').replaceChildren(...Animals.keys.map(k => { const b = document.createElement('button'), m = new Image(); m.src = pics[k]; m.alt = Animals.DEF[k].th; b.dataset.k = k; b.setAttribute('role', 'radio'); b.append(m); b.onclick = () => { if (!Account.gate()) return; choose(k); goHome(); Sound.pet(k); }; return b; }));
    if (!pals[S.animal]) S.animal = 'clown'; choose(S.animal); wire(); applySound(); goHome(); prev = performance.now(); requestAnimationFrame(step); Account.init();
  })().catch(e => { console.error(e); $('loadText').textContent = 'เครื่องนี้แสดงภาพ 3 มิติไม่ได้ ลองเปิดด้วย Chrome หรือ Safari รุ่นใหม่'; });
  return { S, useProfile, toast, get state() { return { screen, st, prog, best, talking: held || Voice.on, x: pal && pal.group.position.x }; }, get pal() { return pal; }, setHeld(v) { held = v; }, choose, pics };
})();
