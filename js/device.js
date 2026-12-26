/* บัญชีแบบเก็บในเครื่อง ใช้เมื่อเว็บอยู่บนโฮสต์ที่ไม่มีเซิร์ฟเวอร์ (เช่น GitHub Pages) ตอบคำขอแบบเดียวกับ server.py */
const Device = (() => {
  const KEY = 'siang-accounts', WHO = 'siang-signed-in', ROUNDS = 600000, MAX = 60;
  const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  function load() { const t = localStorage.getItem(KEY); return t ? JSON.parse(t) : { users: [] }; }
  function save(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { fail(507, 'ที่เก็บข้อมูลในเครื่องเต็มหรือถูกปิดอยู่ ลองปิดโหมดส่วนตัวของเบราว์เซอร์'); } }
  const find = (db, name) => db.users.find(u => same(u.name, name));

  async function digest(secret, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: ROUNDS }, key, 256));
  }
  async function seal(secret) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return salt + '$' + await digest(secret, salt); }
  async function matches(secret, stored) { const [salt, d] = stored.split('$'); return await digest(secret, salt) === d; }
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function newCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(16)); return [...r].map((x, i) => (i && i % 4 === 0 ? '-' : '') + a[x % 32]).join(''); }
  const newId = () => crypto.getRandomValues(new Uint32Array(1))[0] * 1024 + crypto.getRandomValues(new Uint8Array(1))[0];

  const okName = v => typeof v === 'string' && /^[\w.\-\u0E00-\u0E7F]{3,30}$/.test(v);
  const okAnimal = v => Animals.keys.includes(v);
  const okItem = v => typeof v === 'string' && /^[vce][\u0E00-\u0E7FA-Z]{1,8}$/.test(v);
  const okSec = v => typeof v === 'number' && v >= 0 && v <= 600;
  const VOWELS = ['a', 'i', 'ue', 'u', 'e', 'ae', 'o', 'aw', 'oe'], bool = v => typeof v === 'boolean';
  const RULES = {
    animal: okAnimal, scene: v => ['ar', 'meadow'].includes(v), sec: v => [3, 6, 10, 16, 25].includes(v), margin: v => [6, 10, 16].includes(v),
    voiced: bool, hold: bool, calm: bool, sound: bool, strict: v => [0, 1, 2].includes(v),
    prints: v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, a]) => VOWELS.includes(k) && Array.isArray(a) && a.length === 12 && a.every(x => typeof x === 'number' && Math.abs(x) <= 200))
  };
  const settings = s => Object.fromEntries(Object.entries(s || {}).filter(([k, v]) => Object.hasOwn(RULES, k) && RULES[k](v)));
  function fields(d) {
    const name = String(d.name || '').trim(); if (!name || name.length > 24) fail(400, 'ใส่ชื่อเล่น 1–24 ตัว');
    if (!okAnimal(d.avatar)) fail(400, 'เลือกรูปสัตว์ก่อนนะ'); return { name, avatar: d.avatar };
  }
  function roster(u) {
    return u.students.map(s => { const done = {}; for (const r of s.results) done[r.item] = Math.max(done[r.item] || 0, r.sec); return { id: s.id, name: s.name, avatar: s.avatar, settings: s.settings, done }; });
  }
  function enter(u, extra) { localStorage.setItem(WHO, u.name); navigator.storage?.persist?.().catch(() => { }); return { ...extra, user: u.name, students: roster(u) }; }

  /* ไฟล์ย้ายเครื่องมาจากข้างนอก ตรวจทุกช่องก่อนใช้ */
  function readFile(text) {
    let f; try { f = JSON.parse(text); } catch (e) { fail(400, 'ไฟล์นี้ไม่ใช่ไฟล์บัญชีของเสียงพาว่าย'); }
    const u = f && f.app === 'siang-pa-wai' && f.account, sealed = v => typeof v === 'string' && /^[0-9a-f]{32}\$[0-9a-f]{64}$/.test(v);
    if (!u || !okName(u.name) || !sealed(u.pw) || !sealed(u.recovery) || !Array.isArray(u.students) || u.students.length > MAX) fail(400, 'ไฟล์นี้ไม่ใช่ไฟล์บัญชีของเสียงพาว่าย');
    return {
      name: u.name, pw: u.pw, recovery: u.recovery, students: u.students.filter(s => s && Number.isSafeInteger(s.id)).map(s => ({
        id: s.id, ...fields(s), settings: settings(s.settings),
        results: (Array.isArray(s.results) ? s.results : []).filter(r => r && okItem(r.item) && okSec(r.sec) && Number.isFinite(r.at) && typeof r.ref === 'string' && r.ref.length <= 64).map(({ item, sec, at, ref }) => ({ item, sec, at, ref }))
      }))
    };
  }

  async function call(path, d = {}) {
    const me = localStorage.getItem(WHO) || '';
    if (path === 'me') { const u = me && find(load(), me); return u ? { user: u.name, students: roster(u) } : { user: null }; }
    if (path === 'signup' || path === 'reset') { if (typeof d.password !== 'string' || d.password.length < 8 || d.password.length > 200) fail(400, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'); }
    const name = String(d.username || '').trim();
    if (path === 'signup') {
      if (!okName(name)) fail(400, 'ชื่อผู้ใช้ต้องยาว 3–30 ตัว ใช้ตัวอักษร ตัวเลข จุด และขีด');
      if (find(load(), name)) fail(409, 'ในเครื่องนี้มีชื่อผู้ใช้นี้แล้ว ลองชื่ออื่น');
      const code = newCode(), u = { name, pw: await seal(d.password), recovery: await seal(norm(code)), students: [] };
      const db = load(); if (find(db, name)) fail(409, 'ในเครื่องนี้มีชื่อผู้ใช้นี้แล้ว ลองชื่ออื่น');
      db.users.push(u); save(db); return enter(u, { recovery: code });
    }
    if (path === 'login') {
      const u = find(load(), name); if (!u) fail(401, 'ไม่พบบัญชีนี้ในเครื่องนี้ ถ้าสมัครจากเครื่องอื่น ให้ย้ายบัญชีมาก่อน');
      if (!await matches(d.password || '', u.pw)) fail(401, 'รหัสผ่านไม่ถูกต้อง'); return enter(u);
    }
    if (path === 'reset') {
      const u = find(load(), name); if (!u || !await matches(norm(d.code), u.recovery)) fail(401, 'ชื่อผู้ใช้หรือรหัสกู้คืนไม่ถูกต้อง');
      const code = newCode(), pw = await seal(d.password), recovery = await seal(norm(code)), db = load(), v = find(db, name); if (!v) fail(404, 'ไม่พบบัญชีนี้');
      v.pw = pw; v.recovery = recovery; save(db); return enter(v, { recovery: code });
    }
    if (path === 'import') {
      const f = readFile(d.text); if (!await matches(d.password || '', f.pw)) fail(403, 'รหัสผ่านไม่ตรงกับบัญชีในไฟล์');
      const old = find(load(), f.name); if (old && !await matches(d.password, old.pw)) fail(403, 'ในเครื่องนี้มีบัญชีชื่อเดียวกันที่ใช้รหัสผ่านอื่น');
      const db = load(); let u = find(db, f.name);
      if (!u) db.users.push(u = f);
      else for (const s of f.students) { // มีบัญชีอยู่แล้ว: รวมผลเข้าด้วยกัน ไม่ทับของเดิม
        const o = u.students.find(x => x.id === s.id); if (!o) { if (u.students.length < MAX) u.students.push(s); continue; }
        const seen = new Set(o.results.map(r => r.ref)); o.results.push(...s.results.filter(r => !seen.has(r.ref)));
      }
      save(db); return enter(u);
    }

    /* ส่วนนี้ต้องเข้าสู่ระบบก่อน */
    let db = load(), u = me && find(db, me); if (!u) fail(401, 'กรุณาเข้าสู่ระบบก่อน');
    if (path === 'logout') { localStorage.removeItem(WHO); return {}; }
    if (path === 'export') return { app: 'siang-pa-wai', account: u };
    if (path === 'account/delete' || path === 'students/delete') { if (!await matches(d.password || '', u.pw)) fail(403, 'รหัสผ่านไม่ถูกต้อง'); db = load(); u = find(db, me); if (!u) fail(404, 'ไม่พบบัญชีนี้'); }
    if (path === 'account/delete') { db.users = db.users.filter(x => x !== u); save(db); localStorage.removeItem(WHO); return {}; }
    if (path === 'students/add') {
      const f = fields(d); if (u.students.length >= MAX) fail(400, `เพิ่มได้ไม่เกิน ${MAX} คนต่อบัญชี`);
      u.students.push({ id: newId(), ...f, settings: { animal: f.avatar }, results: [] }); save(db); return { students: roster(u) };
    }
    const s = u.students.find(x => x.id === d.id); if (!s) fail(404, 'ไม่พบนักเรียนคนนี้');
    if (path === 'students/edit') { Object.assign(s, fields(d)); save(db); return { students: roster(u) }; }
    if (path === 'students/settings') { s.settings = settings(d.settings); save(db); return {}; }
    if (path === 'students/delete') { u.students = u.students.filter(x => x !== s); save(db); return { students: roster(u) }; }
    if (path === 'results/add') {
      if (!okItem(d.item) || !okSec(d.seconds) || typeof d.ref !== 'string') fail(400, 'ผลการฝึกไม่ถูกต้อง');
      if (!s.results.some(r => r.ref === d.ref)) { s.results.push({ item: d.item, sec: d.seconds, at: Date.now() / 1000, ref: d.ref }); save(db); } return {};
    }
    if (path === 'results/list') {
      const m = {}; for (const r of s.results) { const x = m[r.item] ||= { item: r.item, best: 0, n: 0, last: 0 }; x.best = Math.max(x.best, r.sec); x.n++; x.last = Math.max(x.last, r.at); }
      return { items: Object.values(m).sort((a, b) => b.last - a.last) };
    }
    if (path === 'results/clear') { s.results = []; save(db); return {}; }
    fail(404, 'ไม่พบคำขอนี้');
  }
  return { call };
})();
