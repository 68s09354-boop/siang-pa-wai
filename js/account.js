/* บัญชีครู/ผู้ปกครอง โปรไฟล์นักเรียน และผลการฝึก */
const Account = (() => {
  const $ = i => document.getElementById(i);
  let online = false, device = false, tried = false, user = null, students = [], current = null, timer = 0, pending = null;
  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  };

  async function call(path, body) {
    if (device) return Device.call(path, body);
    let r, data;
    try {
      r = await fetch('api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Siang': '1' }, body: JSON.stringify(body) });
      data = await r.json();
    } catch (e) { throw Object.assign(new Error('ต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'), { status: 0 }); }
    if (!r.ok) throw Object.assign(new Error(data.error || 'ทำรายการไม่ได้'), { status: r.status });
    return data;
  }
  function expired() { flushNow(); user = null; students = []; current = null; chip(); Game.useProfile(null); Game.toast('หมดเวลาเข้าสู่ระบบ เข้าใหม่เพื่อเล่นต่อ'); gate(); }

  /* ---------- บันทึกผลและค่าที่ตั้ง ---------- */
  function saveSettings(S) {
    if (!current) return; pending = { id: current.id, settings: { animal: S.animal, scene: S.scene, sec: S.sec, margin: S.margin, voiced: S.voiced, hold: S.hold, calm: S.calm, sound: S.sound, strict: S.strict, prints: S.prints } };
    current.settings = pending.settings; clearTimeout(timer); timer = setTimeout(flushNow, 500);
  }
  function flushNow() { clearTimeout(timer); const p = pending; pending = null; if (p && user) return call('students/settings', p).catch(() => { }); }
  function record(item, seconds) {
    if (!current) return; current.done[item] = Math.max(current.done[item] || 0, seconds);
    const q = local.get('siang-queue') || []; q.push({ user, id: current.id, item, seconds: Math.round(seconds * 100) / 100, ref: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) });
    local.set('siang-queue', q.slice(-300)); flushQueue();
  }
  let sending = false;
  async function flushQueue() { // ผลที่ส่งไม่สำเร็จจะค้างไว้ในเครื่องแล้วส่งใหม่ภายหลัง
    if (sending || !user) return; sending = true;
    try {
      for (;;) {
        const q = local.get('siang-queue') || [], x = q.find(e => e.user === user); if (!x) break;
        try { await call('results/add', x); }
        catch (e) { if (e.status === 401) { expired(); break; } if (e.status !== 400 && e.status !== 404) { Game.toast(device ? e.message : 'ยังบันทึกผลขึ้นเว็บไม่ได้ เก็บไว้ในเครื่องก่อน'); break; } }
        local.set('siang-queue', (local.get('siang-queue') || []).filter(e => e.ref !== x.ref));
      }
    } finally { sending = false; }
  }
  const clearResults = () => current ? call('results/clear', { id: current.id }).then(() => { current.done = {}; local.set('siang-queue', (local.get('siang-queue') || []).filter(e => e.id !== current.id)); }) : Promise.resolve();

  /* ---------- หน้าจอ ---------- */
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) k.startsWith('on') ? e[k] = attrs[k] : k === 'class' ? e.className = attrs[k] : e.setAttribute(k, attrs[k]);
    e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e;
  }
  const btn = (label, onclick, cls = '') => el('button', { type: 'button', class: 'pill ' + cls, onclick }, label);
  const link = (label, onclick) => el('button', { type: 'button', class: 'link', onclick }, label);
  const field = (label, name, type, extra = {}) => el('label', {}, label, el('input', { name, type, required: '', autocapitalize: 'none', spellcheck: 'false', ...extra }));
  const face = k => el('img', { src: Game.pics[k] || '', alt: Animals.DEF[k].th });

  /* ยังไม่ได้เลือกนักเรียน: แสดงในหน้าเข้าสู่ระบบ ระหว่างเล่น: แสดงเป็นหน้าต่างซ้อนบนเกม */
  function view(...kids) {
    const d = $('account'); kids = kids.filter(Boolean);
    if (!current) {
      if (d.open) d.close(); $('bGate').hidden = false; $('gate').replaceChildren(...kids); $('door').scrollTop = 0;
      if (matchMedia('(pointer:fine)').matches) $('gate').querySelector('input[type=text]')?.focus(); return;
    }
    d.replaceChildren(el('button', { type: 'button', class: 'close', 'aria-label': 'ปิด', onclick: () => d.close() }, '×'), ...kids); if (!d.open) d.showModal(); d.scrollTop = 0;
  }
  function form(title, parts, submitLabel, run, ...after) {
    const err = el('p', { class: 'err', role: 'alert' }), go = el('button', { type: 'submit', class: 'pill go' }, submitLabel);
    const f = el('form', { onsubmit: async e => { e.preventDefault(); if (go.disabled) return; err.textContent = ''; go.disabled = true; try { await run(Object.fromEntries(new FormData(f)), f); } catch (x) { if (x.status === 401 && user) { $('account').close(); expired(); } else err.textContent = x.message; } go.disabled = false; } }, ...parts.filter(Boolean), err, el('div', { class: 'row' }, go));
    view(el('h2', {}, title), f, after.length ? el('div', { class: 'links' }, ...after) : null);
  }

  /* ต้องเข้าสู่ระบบและเลือกนักเรียนก่อนจึงเลือกเล่นได้ */
  function gate() {
    if (current) return true;
    if (online) user ? (students.length ? picker() : studentForm()) : login();
    else if (tried) view(el('h2', {}, 'ยังเข้าสู่ระบบไม่ได้'), el('p', {}, window.isSecureContext ? 'ตรวจอินเทอร์เน็ต และปิดโหมดส่วนตัวของเบราว์เซอร์ แล้วลองใหม่' : 'หน้านี้ต้องเปิดผ่าน https จึงจะเข้าสู่ระบบได้'), el('div', { class: 'row' }, btn('ลองใหม่', () => location.reload(), 'go')));
    return false;
  }
  function login() {
    form('เข้าสู่ระบบครูและผู้ปกครอง', [field('ชื่อผู้ใช้', 'username', 'text', { autocomplete: 'username' }), field('รหัสผ่าน', 'password', 'password', { autocomplete: 'current-password' })], 'เข้าสู่ระบบ',
      async d => signedIn(await call('login', d)), link('สมัครบัญชีใหม่', signup), link('ลืมรหัสผ่าน', forgot), device && link('ย้ายบัญชีจากเครื่องอื่น', bringIn));
  }
  function signup() {
    form('สมัครบัญชีครูหรือผู้ปกครอง', [
      field('ชื่อผู้ใช้', 'username', 'text', { autocomplete: 'username', minlength: 3, maxlength: 30 }),
      field('รหัสผ่าน อย่างน้อย 8 ตัว', 'password', 'password', { autocomplete: 'new-password', minlength: 8 }),
      field('รหัสผ่านอีกครั้ง', 'again', 'password', { autocomplete: 'new-password', minlength: 8 }),
      el('label', { class: 'chk' }, el('input', { type: 'checkbox', required: '' }), el('span', {}, 'ฉันเป็นครูหรือผู้ปกครอง และได้รับอนุญาตให้บันทึกผลการฝึกของเด็ก', el('small', {}, 'เว็บเก็บเฉพาะชื่อเล่น รูปสัตว์ ค่าที่ตั้ง ผลการฝึก และตัวเลขสรุปรูปเสียงเมื่อสอนเสียงสระ ไม่เก็บไฟล์เสียงหรือภาพ'))), device && el('p', { class: 'note' }, 'บัญชีนี้เก็บในเครื่องนี้เท่านั้น ใช้เครื่องอื่นได้ด้วยการย้ายบัญชี')], 'สมัครบัญชี',
      async d => { if (d.password !== d.again) throw new Error('รหัสผ่านสองช่องไม่ตรงกัน'); const r = await call('signup', { username: d.username, password: d.password }); recovery(r); }, link('มีบัญชีแล้ว เข้าสู่ระบบ', login));
  }
  function forgot() {
    form('ตั้งรหัสผ่านใหม่', [field('ชื่อผู้ใช้', 'username', 'text', { autocomplete: 'username' }), field('รหัสกู้คืนที่จดไว้ตอนสมัคร', 'code', 'text', { autocomplete: 'off' }), field('รหัสผ่านใหม่ อย่างน้อย 8 ตัว', 'password', 'password', { autocomplete: 'new-password', minlength: 8 })], 'ตั้งรหัสใหม่',
      async d => recovery(await call('reset', d)), link('กลับไปหน้าเข้าสู่ระบบ', login));
  }
  /* ย้ายบัญชีข้ามเครื่องด้วยไฟล์ เฉพาะเว็บที่ไม่มีเซิร์ฟเวอร์ */
  function bringIn() {
    form('ย้ายบัญชีจากเครื่องอื่น', [el('p', {}, 'เครื่องเดิม: แตะชื่อนักเรียนมุมบน แล้วเลือก สำรองหรือย้ายเครื่อง จะได้ไฟล์มาเปิดที่นี่'), field('ไฟล์บัญชี', 'file', 'file', { accept: '.json,application/json' }), field('รหัสผ่านของบัญชีนั้น', 'password', 'password', { autocomplete: 'current-password' })], 'ย้ายเข้าเครื่องนี้',
      async d => { if (d.file.size > 5e6) throw new Error('ไฟล์ใหญ่เกินไป'); signedIn(await call('import', { text: await d.file.text(), password: d.password })); }, link('กลับไปหน้าเข้าสู่ระบบ', login));
  }
  async function takeOut() {
    await flushNow(); const data = await call('export'), name = `เสียงพาว่าย-${user}.json`, file = new File([JSON.stringify(data)], name, { type: 'application/json' });
    view(el('h2', {}, 'สำรองหรือย้ายเครื่อง'), el('p', {}, 'บันทึกไฟล์นี้แล้วส่งไปอีกเครื่อง เปิดเว็บนี้ที่เครื่องนั้น เลือก เข้าสู่ระบบ แล้ว ย้ายบัญชีจากเครื่องอื่น'), el('p', { class: 'note' }, 'ในไฟล์มีชื่อเล่นและผลการฝึก ส่งให้เฉพาะคนที่ไว้ใจ ผลที่เล่นหลังจากนี้จะไม่ตามไปเอง ต้องทำไฟล์ใหม่'),
      el('div', { class: 'row' }, btn('บันทึกไฟล์', () => { const url = URL.createObjectURL(file); el('a', { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'go'), btn('ย้อนกลับ', picker)));
  }
  function recovery(r) {
    const code = el('output', { class: 'code' }, r.recovery), copy = btn('คัดลอก', () => navigator.clipboard?.writeText(r.recovery).then(() => copy.textContent = 'คัดลอกแล้ว', () => { }));
    view(el('h2', {}, 'จดรหัสกู้คืนนี้ไว้'), el('p', {}, 'ใช้ตั้งรหัสผ่านใหม่เมื่อลืม รหัสนี้จะแสดงครั้งเดียว'), code, el('div', { class: 'row' }, copy, btn('จดแล้ว ไปต่อ', () => signedIn(r), 'go')));
    $('bGate').hidden = !current; // รหัสแสดงครั้งเดียว ไม่ให้กดกลับก่อนจด
  }
  function signedIn(r) { user = r.user; students = r.students; current = null; chip(); flushQueue(); students.length ? picker() : studentForm(); }

  function picker() {
    view(el('h2', {}, 'ใครจะเล่น'),
      el('div', { class: 'kids' }, ...students.map(s => el('button', { type: 'button', class: current && s.id === current.id ? 'on' : '', onclick: () => { select(s); $('account').close(); } }, face(s.avatar), el('b', {}, s.name))),
        el('button', { type: 'button', class: 'add', onclick: () => studentForm() }, el('i', {}, '+'), el('b', {}, 'เพิ่มนักเรียน'))),
      el('div', { class: 'row' }, students.length ? btn('ผลการฝึก', reports, 'go') : null),
      el('div', { class: 'links' }, el('span', {}, 'บัญชี ' + user), device && link('สำรองหรือย้ายเครื่อง', takeOut), link('ออกจากระบบ', logout), link('ลบบัญชี', deleteAccount)));
  }
  function studentForm(s) {
    const avatars = el('div', { class: 'avatars' }, ...Animals.keys.map((k, i) => el('label', {}, el('input', { type: 'radio', name: 'avatar', value: k, ...((s ? s.avatar === k : i === 0) ? { checked: '' } : {}) }), face(k))));
    form(s ? 'แก้ไขนักเรียน' : 'เพิ่มนักเรียน', [field('ชื่อเล่น', 'name', 'text', { maxlength: 24, autocomplete: 'off', value: s ? s.name : '' }), el('p', { class: 'note' }, 'ใช้ชื่อเล่นก็พอ ไม่ต้องใส่ชื่อจริงหรือนามสกุล'), avatars], 'บันทึก',
      async d => { const r = await call(s ? 'students/edit' : 'students/add', { id: s && s.id, name: d.name, avatar: d.avatar }); students = r.students; if (current) current = students.find(x => x.id === current.id) || null; chip(); picker(); }, link('ย้อนกลับ', picker));
  }
  function select(s) { flushNow(); current = s; local.set('siang-last', { user, id: s.id }); chip(); Game.useProfile({ settings: { animal: s.avatar, ...s.settings }, done: s.done }); }

  async function logout() { await flushNow(); try { await call('logout', {}); } catch (e) { if (e.status !== 401) return Game.toast(e.message); } user = null; students = []; current = null; chip(); Game.useProfile(null); login(); }
  function deleteAccount() {
    form('ลบบัญชีถาวร', [el('p', {}, `บัญชี ${user} นักเรียน ${students.length} คน และผลการฝึกทั้งหมดจะหายไป เรียกคืนไม่ได้`), field('ใส่รหัสผ่านเพื่อยืนยัน', 'password', 'password', { autocomplete: 'current-password' })], 'ลบบัญชีถาวร',
      async d => { await call('account/delete', d); local.set('siang-queue', (local.get('siang-queue') || []).filter(e => e.user !== user)); user = null; students = []; current = null; chip(); Game.useProfile(null); login(); Game.toast('ลบบัญชีแล้ว'); }, link('ไม่ลบ ย้อนกลับ', picker));
  }

  /* ---------- ผลการฝึก ---------- */
  const SETS = [['vowel', 'สระไทย'], ['thai', 'ก–ฮ'], ['en', 'A–Z']];
  const nameOf = id => { for (const [k] of SETS) { const it = LESSONS[k].items.find(i => i.id === id); if (it) return [LESSONS[k].title, it.show]; } return ['', id.slice(1)]; };
  const day = t => new Date(t * 1000).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
  async function reports(sid) {
    const s = students.find(x => x.id === sid) || current || students[0]; let items;
    try { await flushQueue(); items = (await call('results/list', { id: s.id })).items; } catch (e) { if (e.status === 401) { $('account').close(); return expired(); } return Game.toast(e.message); }
    const pick = el('select', { 'aria-label': 'เลือกนักเรียน', onchange: e => reports(+e.target.value) }, ...students.map(x => el('option', { value: x.id, ...(x.id === s.id ? { selected: '' } : {}) }, x.name)));
    const bars = SETS.map(([k, label]) => { const all = LESSONS[k].items, n = all.filter(i => items.some(r => r.item === i.id)).length, bar = el('i'); bar.style.width = n / all.length * 100 + '%'; return el('div', { class: 'prog' }, el('span', {}, label), el('div', { class: 'bar' }, bar), el('span', {}, `${n}/${all.length}`)); });
    const table = items.length ? el('table', {}, el('thead', {}, el('tr', {}, ...['ตัว', 'ยาวสุด (วิ)', 'ครั้ง', 'ล่าสุด'].map(t => el('th', {}, t)))), el('tbody', {}, ...items.map(r => el('tr', {}, el('td', {}, nameOf(r.item)[1]), el('td', {}, r.best > .1 ? r.best.toFixed(1) : 'ช่วยกด'), el('td', {}, String(r.n)), el('td', {}, day(r.last)))))) : el('p', { class: 'note' }, 'ยังไม่มีผลการฝึก เมื่อพาสัตว์กลับถึงบ้าน ผลจะมาอยู่ตรงนี้');
    view(el('h2', {}, 'ผลการฝึก'), pick, ...bars, table,
      el('div', { class: 'row' }, items.length ? btn('ดาวน์โหลดตาราง', () => csv(s, items), 'go') : null, btn('ย้อนกลับ', picker)),
      el('div', { class: 'links' }, link('แก้ไขชื่อหรือรูป', () => studentForm(s)), link('ลบนักเรียนคนนี้', () => removeStudent(s))));
  }
  function csv(s, items) {
    const cell = v => '"' + String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const rows = [['นักเรียน', 'ชุด', 'ตัว', 'ยาวสุด (วินาที)', 'จำนวนครั้ง', 'ฝึกล่าสุด'], ...items.map(r => [s.name, ...nameOf(r.item), r.best > .1 ? r.best.toFixed(1) : 'ช่วยกด', r.n, day(r.last)])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    el('a', { href: url, download: `ผลการฝึก-${s.name}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function removeStudent(s) {
    form('ลบนักเรียนถาวร', [el('p', {}, `${s.name} และผลการฝึกทั้งหมดของคนนี้จะหายไป เรียกคืนไม่ได้`), field('ใส่รหัสผ่านเพื่อยืนยัน', 'password', 'password', { autocomplete: 'current-password' })], 'ลบถาวร',
      async d => { students = (await call('students/delete', { id: s.id, password: d.password })).students; if (current && current.id === s.id) { current = null; pending = null; Game.useProfile(null); } else if (current) current = students.find(x => x.id === current.id) || null; chip(); picker(); }, link('ไม่ลบ ย้อนกลับ', () => reports(s.id)));
  }

  function chip() {
    const b = $('who'); b.hidden = !online;
    b.replaceChildren(...current ? [face(current.avatar), el('span', {}, current.name)] : [el('span', {}, user ? 'เลือกนักเรียน' : 'เข้าสู่ระบบ')]);
  }
  async function init() {
    $('who').onclick = () => user ? picker() : login();
    addEventListener('online', flushQueue);
    addEventListener('pagehide', () => { if (device) flushNow(); else if (pending && user) fetch('api/students/settings', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Siang': '1' }, body: JSON.stringify(pending) }); });
    try { device = (location.protocol === 'file:' || (await fetch('api/me')).status === 404) && !!(window.crypto && crypto.subtle); } catch (e) { } // ไม่มีเซิร์ฟเวอร์: เก็บบัญชีในเครื่องแทน
    let me; try { me = await call('me'); } catch (e) { tried = true; return gate(); }
    online = true;
    if (!me.user) { chip(); return gate(); }
    user = me.user; students = me.students; flushQueue(); const last = local.get('siang-last'), s = last && last.user === user && students.find(x => x.id === last.id);
    if (s) select(s); else { chip(); students.length ? picker() : studentForm(); }
  }
  return { init, gate, record, saveSettings, clearResults, get active() { return !!current; } };
})();
