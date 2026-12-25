/* ตรวจว่าเครื่องและเบราว์เซอร์นี้เล่นได้ไหม แล้วบอกวิธีแก้ */
(() => {
  // แอป LINE เปิดเว็บในหน้าต่างของตัวเองซึ่งใช้ไมค์ไม่ได้: ให้ย้ายไปเบราว์เซอร์จริง
  if (/\bLine\//.test(navigator.userAgent) && !location.search.includes('openExternalBrowser')) { location.replace(location.pathname + '?openExternalBrowser=1'); return; }
  const say = t => document.getElementById('loadText').textContent = t;
  if (!window.WebGL2RenderingContext || !window.HTMLDialogElement) say('เบราว์เซอร์นี้เก่าเกินไป อัปเดตเครื่อง หรือเปิดด้วย Safari หรือ Chrome รุ่นใหม่');
  else if (!window.THREE) say('ต้องต่ออินเทอร์เน็ตเพื่อโหลดเกม ลองต่อแล้วเปิดใหม่อีกครั้ง');
})();
