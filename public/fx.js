/* 動態效果 ─ 直接沿用「拍賣場交貨助手」(auction-bid-app) 的程式與 CSS 做法，只改名稱／顏色／小鴨主題。
   對照來源（auction-bid-app/app.js）：
   - reducedMotion()            ← app.js 9074
   - buzz()（含 buzzHoldUntil） ← app.js 7423
   - pressFlashTarget / startPressFlash（按下去的金色光暈，250ms 淡出） ← app.js 9314–9360
   - armHoldFill（長按時按鈕由左到右填滿）＋ onPressStart 的長按計時       ← app.js 12290、12335
   - 換頁：document.startViewTransition(paint) ＋ page-enter 退路          ← app.js 9674、9308
   - remoteFlash（對方裝置寫進來的資料閃一下 2.2 秒）                       ← sync.js 26、1883、1943
   CSS 對照 styles.css：press-flash、view-transition/page-enter、hold-btn、dupshake、remote-flash、sync-pulse、復原 toast */
(function () {
  'use strict';
  const FX = {};
  let vibrateOn = () => true;
  FX.setVibrate = (fn) => { vibrateOn = fn; };

  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
  }
  FX.reducedMotion = reducedMotion;

  let buzzHoldUntil = 0;
  FX.holdBuzz = (ms) => { buzzHoldUntil = Date.now() + (ms || 500); };
  function buzz(pattern) {
    if (!vibrateOn()) return;
    /* a short tap buzz right after a long alert must not cut its vibration */
    if (typeof pattern === 'number' && Date.now() < buzzHoldUntil) return;
    try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
  }
  FX.buzz = buzz;

  /* ---- 按下光暈 ---- */
  const PRESS_SEL = 'button, .qa, .sw, .lrow, .chip, .micbig, .kp button, .btn';
  function pressFlashTarget(e) {
    const t = e.target && e.target.closest && e.target.closest(PRESS_SEL);
    if (!t || t.disabled) return null;
    if (t.closest('input, textarea, select')) return null;
    if (t.closest('.tabs, .fabs')) return null; // 底部分頁列與浮動按鈕固定不動，不放光暈
    return t;
  }
  function startPressFlash(e) {
    if (reducedMotion()) return;
    if (e.button != null && e.button !== 0) return;
    const t = pressFlashTarget(e);
    if (!t) return;
    let layer = document.getElementById('press-flash-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'press-flash-layer';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    const r = t.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const el = document.createElement('span');
    el.className = 'press-flash';
    el.style.left = r.left + 'px';
    el.style.top = r.top + 'px';
    el.style.width = r.width + 'px';
    el.style.height = r.height + 'px';
    el.style.borderRadius = getComputedStyle(t).borderRadius;
    layer.appendChild(el);
    const fade = () => {
      if (!el.isConnected || el.classList.contains('is-out')) return;
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 260);
    };
    const up = () => {
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      fade();
    };
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    setTimeout(() => { if (el.isConnected && !el.classList.contains('is-out')) fade(); }, 2000);
  }
  document.addEventListener('pointerdown', startPressFlash, { capture: true, passive: true });

  /* ---- 長按填滿 ---- */
  function armHoldFill(btn, ms) {
    if (!btn) return;
    btn.classList.toggle('hold-static', !!reducedMotion());
    btn.style.setProperty('--hold-ms', (ms || 500) + 'ms');
    btn.classList.remove('holding');
    void btn.offsetWidth;
    btn.classList.add('holding');
  }
  FX.armHoldFill = armHoldFill;
  // 長按：按住 holdMs 後呼叫 onHold(btn)；之後那一下 click 會被 FX.holdFired() 吃掉
  let holdTimer = 0, holdAt = 0, holdBtn = null, hx = 0, hy = 0;
  const clearHold = () => { clearTimeout(holdTimer); holdTimer = 0; if (holdBtn) { holdBtn.classList.remove('holding'); holdBtn = null; } };
  FX.holdFired = () => Date.now() - holdAt < 700;
  FX.bindHold = (sel, holdMs, onHold) => {
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target && e.target.closest && e.target.closest(sel);
      if (!btn || (e.target.closest && e.target.closest('.qe'))) return;
      clearHold(); holdBtn = btn; hx = e.clientX; hy = e.clientY;
      armHoldFill(btn, holdMs);
      holdTimer = setTimeout(() => { holdTimer = 0; btn.classList.remove('holding'); holdBtn = null; holdAt = Date.now(); onHold(btn); }, holdMs);
    }, { capture: true, passive: true });
    ['pointerup', 'pointercancel', 'scroll'].forEach((n) => document.addEventListener(n, clearHold, true));
    document.addEventListener('pointermove', (e) => { if (holdTimer && Math.abs(e.clientX - hx) + Math.abs(e.clientY - hy) > 10) clearHold(); }, { passive: true });
  };

  /* ---- 換頁動畫：View Transition，不支援就用 page-enter ---- */
  const PAGE_SEL = '.hero, .ph, .body, .page';
  function applyPageEnterFallback() { document.querySelectorAll(PAGE_SEL).forEach((el) => { el.classList.add('page-enter'); }); }
  FX.pageTransition = (paint) => {
    const anim = !reducedMotion();
    if (anim && document.startViewTransition) {
      try {
        const vt = document.startViewTransition(paint);
        if (vt) ['finished', 'ready', 'updateCallbackDone'].forEach((k) => { if (vt[k] && vt[k].catch) vt[k].catch(() => {}); });
      } catch { paint(); applyPageEnterFallback(); }
    } else { paint(); if (anim) applyPageEnterFallback(); }
  };

  /* ---- 對方裝置寫進來的資料閃一下 ---- */
  const remoteFlash = {};
  FX.flashRemote = (id) => { remoteFlash[id] = Date.now() + 2200; };
  FX.hasFlash = (id) => !!(remoteFlash[id] && remoteFlash[id] > Date.now());
  FX.onFlashExpire = null;
  setInterval(() => {
    if (document.hidden) return;
    const now = Date.now(); let expired = false;
    for (const id of Object.keys(remoteFlash)) { if (remoteFlash[id] <= now) { delete remoteFlash[id]; expired = true; } }
    if (expired && FX.onFlashExpire) FX.onFlashExpire();
  }, 800);

  window.DuckFX = FX;
})();
