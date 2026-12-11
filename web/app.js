/* PlantRail front end - plain JavaScript, no build step.
   Talks only to the Python server (/api/...), which relays to the ESP32 controller and camera. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id) => `<svg class="ic"><use href="#i-${id}"/></svg>`;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // interface language (i18n.js): dates in the chosen language, confirm boxes translated
  const I18N = window.PR_I18N || { lang: 'en', t: (x) => x, locale: () => undefined, onChange: () => {} };
  const LOC = () => I18N.locale();   // (not "L": the charts use L for their left margin)
  const tt = (x) => I18N.t(x);
  const ask = (q) => window.confirm(tt(q));
  const NS = 'http://www.w3.org/2000/svg';
  const POT_COLORS = ['#3f9a48', '#d9672c', '#2f7fe0'];
  const RING_LEN = 2 * Math.PI * 52;
  const TABS = ['home', 'diagnosis', 'care', 'history'];

  const S = {
    status: null,        // last /api/status reply
    scans: [],
    tab: 'home',
    range: 24,
    days: 7,             // Trends: water used + plant health timeline
    live: false,
    camOk: null,
    scanning: false,
    dirty: false,        // unsaved edits in the settings form
    prevState: null,
    potCount: 3,
    serverDown: false,   // the browser cannot reach the Python server
  };

  /* ------------------------------------------------------------------ helpers */
  async function api(path, { method = 'GET', body, form } = {}) {
    const opt = { method, headers: {} };
    if (form) opt.body = form;
    else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opt); } catch { setServerDown(true); throw new Error(NET_ERR); }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const j = await res.json(); msg = j.detail || j.error || msg; } catch { /* keep default */ }
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
    return res.json();
  }

  const NET_ERR = 'Cannot reach the PlantRail server';

  function toast(msg, kind = '') {
    if (S.serverDown && msg === NET_ERR) return;   // the banner already says so; do not stack red toasts
    const t = document.createElement('div');
    t.className = 'toast' + (kind === 'err' ? ' err' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => {
      t.classList.add('out');
      t.addEventListener('animationend', () => t.remove(), { once: true });
      setTimeout(() => t.remove(), 600);   // in case animations are off
    }, kind === 'err' ? 5500 : 3200);
  }

  function ago(sec) {
    if (sec == null || sec < 0) return 'never';
    if (sec < 90) return 'just now';
    if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
    if (sec < 86400) return `${Math.round(sec / 3600)} h ago`;
    return `${Math.round(sec / 86400)} d ago`;
  }
  const agoTs = (ts) => ago(Math.floor(Date.now() / 1000) - ts);
  const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });

  /* ------------------------------------------------------------------ dark / light theme */
  const THEME_KEY = 'plantrail.theme';
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function savedTheme() { try { return localStorage.getItem(THEME_KEY); } catch { return null; } }
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = t === 'dark' ? '#0f1712' : '#f4f7f1';
    const btn = $('#themeBtn');
    const next = t === 'dark' ? 'light' : 'dark';
    btn.setAttribute('aria-label', `Switch to ${next} mode`);
    btn.title = `${next[0].toUpperCase()}${next.slice(1)} mode`;
  }
  // both icons live in the button; CSS turns one into the other
  $('#themeBtn').innerHTML = `<svg class="ic t-sun"><use href="#i-sun"/></svg><svg class="ic t-moon"><use href="#i-moon"/></svg>`;
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let themeBusy = false;

  /* Fallback for browsers without View Transitions: every colour cross-fades for a moment. */
  function fadeTheme(t) {
    const root = document.documentElement;
    root.classList.add('theme-fade');
    applyTheme(t);
    clearTimeout(fadeTheme.timer);
    fadeTheme.timer = setTimeout(() => root.classList.remove('theme-fade'), 600);
  }

  /* Smooth switch: the new theme grows as a circle out of the button that was pressed. */
  async function switchTheme(t, origin) {
    if (themeBusy || document.documentElement.dataset.theme === t) return;
    if (reduceMotion.matches) { applyTheme(t); return; }
    if (!document.startViewTransition) { fadeTheme(t); return; }
    themeBusy = true;
    const r = origin ? origin.getBoundingClientRect() : null;
    const x = r ? r.left + r.width / 2 : innerWidth / 2;
    const y = r ? r.top + r.height / 2 : 0;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    try {
      const vt = document.startViewTransition(() => applyTheme(t));
      await vt.ready;
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(.65, 0, .35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
      await vt.finished;
    } catch {
      applyTheme(t);   // the transition was skipped (e.g. tab hidden): the theme is still applied
    } finally {
      themeBusy = false;
    }
  }

  $('#themeBtn').addEventListener('click', (e) => {
    if (themeBusy) return;   // ignore clicks while the reveal is still running
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, t); } catch { /* storage blocked: still switch for this visit */ }
    switchTheme(t, e.currentTarget);
  });
  // follow the operating system until the user picks a theme themselves
  if (darkQuery) darkQuery.addEventListener('change', (e) => { if (!savedTheme()) fadeTheme(e.matches ? 'dark' : 'light'); });

  /* ------------------------------------------------------------------ server connection banner */
  let downSince = 0;
  function netText() {
    if (!navigator.onLine) {
      $('#netTitle').textContent = 'This device is offline';
      $('#netSub').textContent = 'Check the Wi-Fi of this phone or PC. The page reconnects by itself.';
      return;
    }
    $('#netTitle').textContent = 'Lost connection to the PlantRail server';
    const secs = downSince ? Math.round((Date.now() - downSince) / 1000) : 0;
    $('#netSub').textContent = `Reconnecting automatically…${secs >= 5 ? ` (${secs < 120 ? secs + ' s' : Math.round(secs / 60) + ' min'})` : ''} Is the server still running on the PC?`;
  }
  function setServerDown(down) {
    if (down === S.serverDown) { if (down) netText(); return; }
    S.serverDown = down;
    downSince = down ? Date.now() : 0;
    document.body.classList.toggle('server-down', down);
    $('#netBar').hidden = !down;
    if (down) {
      netText();
      $$('[data-act], [data-export], #saveSettings, #calDryAll, #calWetAll').forEach((b) => { b.disabled = true; });
      const ctl = $('#pillCtl');
      ctl.className = 'pill bad';
      $('span', ctl).textContent = 'Server offline';
      $('#pillAi').className = 'pill';
    } else {
      $$('[data-export], #saveSettings, #calDryAll, #calWetAll').forEach((b) => { b.disabled = false; });
      toast('Reconnected to the PlantRail server');
      loadScans();
      if (S.tab === 'history') loadHistory();
      camTick();
    }
  }
  $('#netRetry').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = 'Trying…';
    await refreshStatus();
    b.disabled = false;
    b.textContent = 'Retry now';
  });
  window.addEventListener('offline', () => refreshStatus());   // a server on this PC (localhost) may still answer
  window.addEventListener('online', () => refreshStatus());

  /* ------------------------------------------------------------------ alerts: bell, list, browser notifications
     The server raises alerts (pot dry, watering failed, disease found, controller offline). Every status reply says how
     many are unread and the newest id; anything newer than what this browser has seen pops up as a notification. */
  const SEEN_KEY = 'plantrail.alertSeen';
  const ALERT_ICON = { dry: 'drop', error: 'warn', disease: 'shield', offline: 'cloud-off', test: 'bell' };
  let alertSeen = Number((() => { try { return localStorage.getItem(SEEN_KEY); } catch { return null; } })()) || null;
  let alertFetching = false;
  const panel = $('#alertPanel');
  const notifySupported = 'Notification' in window;

  function setBadge(n) {
    const b = $('#bellBadge');
    b.hidden = !n;
    b.textContent = n > 9 ? '9+' : String(n);
    $('#bellBtn').classList.toggle('has-unread', n > 0);
    $('#bellBtn').setAttribute('aria-label', n ? `Alerts, ${n} unread` : 'Alerts');
  }

  async function showSystemNotification(a) {
    if (!notifySupported || Notification.permission !== 'granted') return;
    const opts = { body: tt(a.body), icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', tag: 'plantrail-' + a.id };
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) { await reg.showNotification(tt(a.title), opts); return; }   // phones need the service worker way
      const n = new Notification(tt(a.title), opts);
      n.onclick = () => { window.focus(); openAlerts(); n.close(); };
    } catch { /* notifications blocked: the toast and the bell still show it */ }
  }

  async function onAlertCounts({ unread, last_id: last }) {
    setBadge(unread);
    if (alertSeen === null) { alertSeen = last; saveSeen(); return; }   // first visit: old alerts are not news
    if (last <= alertSeen || alertFetching) return;
    alertFetching = true;
    try {
      const r = await api(`/api/alerts?after=${alertSeen}&limit=20`);
      r.alerts.slice().reverse().forEach((a) => {
        toast(`${a.title}: ${a.body}`, a.kind === 'test' ? '' : 'err');
        showSystemNotification(a);
      });
      alertSeen = r.last_id;
      saveSeen();
      if (!panel.hidden) openAlerts();   // reload the whole list
    } catch { /* next status reply tries again */ } finally { alertFetching = false; }
  }
  function saveSeen() { try { localStorage.setItem(SEEN_KEY, String(alertSeen)); } catch { /* ignore */ } }

  function renderNotifyRow() {
    const box = $('#apNotify');
    if (!notifySupported) { box.innerHTML = '<small>This browser cannot show notifications.</small>'; return; }
    if (Notification.permission === 'granted') { box.innerHTML = `<small class="ok-text">${icon('check')}Browser notifications are on.</small>`; return; }
    if (Notification.permission === 'denied') { box.innerHTML = '<small>Notifications are blocked: allow them in the browser\'s site settings (the icon left of the address).</small>'; return; }
    box.innerHTML = `<button class="btn primary sm" id="notifyOn" type="button">${icon('bell')}Turn on browser notifications</button>`;
  }

  function renderAlerts(r) {
    const ch = r.channels || {};
    $('#apChannels').textContent = `Telegram ${ch.telegram ? 'on' : 'off'} · E-mail ${ch.email ? 'on' : 'off'}`;
    $('#alertList').innerHTML = r.alerts.length
      ? r.alerts.map((a) => `<li class="${a.read ? '' : 'unread'} k-${esc(a.kind)}"><span class="badge">${icon(ALERT_ICON[a.kind] || 'bell')}</span>
          <div><b>${esc(a.title)}</b><small>${esc(a.body)}</small></div><time title="${new Date(a.ts * 1000).toLocaleString(LOC())}">${agoTs(a.ts)}</time></li>`).join('')
      : `<li class="ap-empty">${icon('check')}<span>No alerts. You will be told here when a pot stays dry, a watering fails, a disease is found or the controller goes offline.</span></li>`;
    renderNotifyRow();
  }

  async function openAlerts() {
    panel.hidden = false;
    $('#bellBtn').setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => panel.classList.add('open'));
    try {
      const r = await api('/api/alerts?limit=30');
      renderAlerts(r);
      if (r.unread) { await api('/api/alerts/read', { method: 'POST', body: { upto: r.last_id } }); setBadge(0); }
    } catch (e) { $('#alertList').innerHTML = `<li class="ap-empty"><span>${esc(e.message)}</span></li>`; }
  }
  function closeAlerts() {
    if (panel.hidden) return;
    panel.classList.remove('open');
    $('#bellBtn').setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 220);
  }
  $('#bellBtn').addEventListener('click', (e) => { e.stopPropagation(); if (panel.hidden) openAlerts(); else closeAlerts(); });
  document.addEventListener('click', (e) => { if (!panel.hidden && !e.target.closest('.bell-wrap')) closeAlerts(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAlerts(); });
  panel.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'notifyOn') {
      const p = await Notification.requestPermission();
      renderNotifyRow();
      if (p === 'granted') toast('Browser notifications are on');
    } else if (b.id === 'alertsRead') {
      await api('/api/alerts/read', { method: 'POST', body: {} }).catch((err) => toast(err.message, 'err'));
      setBadge(0);
      $$('#alertList li.unread').forEach((li) => li.classList.remove('unread'));
    } else if (b.id === 'alertsClear') {
      if (!ask('Delete all alerts?')) return;
      await api('/api/alerts', { method: 'DELETE' }).catch((err) => toast(err.message, 'err'));
      setBadge(0);
      openAlerts();
    } else if (b.id === 'alertsTest') {
      b.disabled = true;
      try {
        const r = await api('/api/alerts/test', { method: 'POST' });
        const sent = Object.entries(r.sent || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
        toast(sent ? 'Test alert: ' + sent : 'Test alert created (Telegram and e-mail are not set up)');
        await refreshStatus();
      } catch (err) { toast(err.message, 'err'); } finally { b.disabled = false; }
    }
  });
  if ('serviceWorker' in navigator) {   // a click on a phone notification opens the alerts
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'open-alerts') openAlerts(); });
  }

  /* ------------------------------------------------------------------ installable app (PWA) */
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* site still works */ }));
  }
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {   // Chrome / Edge / Android: offer our own install button
    e.preventDefault();
    installPrompt = e;
    $('#installBtn').hidden = false;
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    $('#installBtn').hidden = true;
    if (outcome === 'accepted') toast('PlantRail is being installed');
  });
  window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

  /* ------------------------------------------------------------------ CSV export */
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (ts) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fileStamp = () => stamp(Date.now() / 1000).replace(' ', '_').replace(':', '-');
  function toCsv(rows) {
    const cell = (v) => {
      const t = v == null ? '' : String(v);
      return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    return rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }
  function download(name, text) {
    // the BOM makes Excel read Bangla text as UTF-8
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const EXPORTS = {
    async moisture() {
      const { points } = await api(`/api/history/moisture?hours=${S.range}`);
      const range = S.range >= 168 ? '7d' : S.range + 'h';
      return [`plantrail-moisture-${range}-${fileStamp()}.csv`,
        [['time', 'pot 1 moisture %', 'pot 2 moisture %', 'pot 3 moisture %'], ...points.map((p) => [stamp(p.ts), ...[0, 1, 2].map((i) => p.p[i])])]];
    },
    async events() {
      const { events } = await api('/api/history/events?limit=300');
      return [`plantrail-activity-${fileStamp()}.csv`,
        [['time', 'event', 'pot', 'pump seconds', 'soil moisture %', 'message'],
          ...events.map((e) => [stamp(e.ts), (EVENT_VIEW[e.type] ? EVENT_VIEW[e.type][2](e) : e.type), e.pot || '', e.secs || '', e.moisture ?? '', e.msg || ''])]];
    },
    async scans() {
      const { scans } = await api('/api/scans?limit=100');
      return [`plantrail-scans-${fileStamp()}.csv`,
        [['time', 'pot', 'source', 'plant', 'scientific name', 'health', 'urgency', 'identification %', 'problems found', 'summary', 'watering advice', 'demo'],
          ...scans.map((s) => {
            const r = s.result || {};
            return [stamp(s.ts), s.pot || '', s.source || '', r.plant_common_name || '', r.plant_scientific_name || '', healthChip(r.health_status)[1],
              r.health_status === 'healthy' ? '' : (r.urgency || ''), Math.round(clamp(r.identification_confidence || 0, 0, 1) * 100),
              (r.issues || []).map((i) => i.name).join('; '), r.summary || '', r.watering_advice || '', s.demo ? 'yes' : ''];
          })]];
    },
  };
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-export]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const [name, rows] = await EXPORTS[b.dataset.export]();
      if (rows.length < 2) { toast('Nothing to export yet'); return; }
      download(name, toCsv(rows));
      toast(`Downloaded ${name} (${rows.length - 1} row${rows.length === 2 ? '' : 's'})`);
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      b.disabled = S.serverDown;
    }
  });

  /* ------------------------------------------------------------------ print / save the diagnosis as PDF */
  let themeBeforePrint = null;
  function printReport() {
    if (!S.currentScan) return;
    $('#printDate').textContent = `Scan from ${new Date(S.currentScan.ts * 1000).toLocaleString(LOC())}${S.currentScan.pot ? ' · Pot ' + S.currentScan.pot : ''} · printed ${new Date().toLocaleString(LOC())}`;
    document.body.classList.add('print-report');
    window.print();
  }
  // paper is white: always print in the light theme, then switch back
  window.addEventListener('beforeprint', () => {
    themeBeforePrint = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'light';
  });
  window.addEventListener('afterprint', () => {
    if (themeBeforePrint) document.documentElement.dataset.theme = themeBeforePrint;
    themeBeforePrint = null;
    document.body.classList.remove('print-report');
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-print]')) printReport(); });

  /* ------------------------------------------------------------------ home: the phone tilts towards the pointer
     Rest pose comes from CSS (--rx/--ry/--rz on .phone-stage). Only while the mouse is over the phone itself does it
     ease a few degrees towards the pointer (the light on the glass slides with it); anywhere else it rests.
     The hit test uses the phone's untilted layout box, so the turning edge can never make it flicker on and off. */
  (function phoneTilt() {
    const stage = $('#phoneStage');
    const phone = stage && $('.phone', stage);
    const finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!stage || !phone || !finePointer) return;
    const deg = (name) => parseFloat(getComputedStyle(stage).getPropertyValue(name)) || 0;
    const cur = { rx: 0, ry: 0, gx: 30 };
    const goal = { rx: 0, ry: 0, gx: 30 };
    let base = null, raf = 0, last = 0;

    function frame(now) {
      const dt = Math.min(64, now - (last || now));
      last = now;
      const k = 1 - Math.exp(-dt / 140);            // smooth, frame-rate independent easing
      let moving = false;
      for (const key of ['rx', 'ry', 'gx']) {
        cur[key] += (goal[key] - cur[key]) * k;
        if (Math.abs(goal[key] - cur[key]) > 0.01) moving = true;
      }
      stage.style.setProperty('--rx', cur.rx.toFixed(2) + 'deg');
      stage.style.setProperty('--ry', cur.ry.toFixed(2) + 'deg');
      stage.style.setProperty('--gx', cur.gx.toFixed(1) + '%');
      if (moving) raf = requestAnimationFrame(frame);
      else { raf = 0; last = 0; }
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const rest = () => { if (base) { Object.assign(goal, base); kick(); } };

    stage.addEventListener('pointermove', (e) => {
      if (reduceMotion.matches) return;
      if (!base) {                                   // read the resting pose from the stylesheet once
        base = { rx: deg('--rx'), ry: deg('--ry'), gx: 30 };
        Object.assign(cur, base);
      }
      // the phone's own box without the tilt / float (offset* ignore transforms)
      const r = stage.getBoundingClientRect();
      const left = r.left + phone.offsetLeft, top = r.top + phone.offsetTop;
      const w = phone.offsetWidth, h = phone.offsetHeight;
      const nx = (e.clientX - left) / w * 2 - 1;     // -1 .. 1 across the phone
      const ny = (e.clientY - top) / h * 2 - 1;
      if (Math.abs(nx) > 1 || Math.abs(ny) > 1) { rest(); return; }   // on the stage, but not on the phone
      goal.ry = base.ry + nx * 10;                   // turn left / right with the pointer
      goal.rx = base.rx - ny * 7;                    // nod up / down
      goal.gx = base.gx + nx * 30;                   // light follows
      kick();
    });
    stage.addEventListener('pointerleave', rest);
  })();

  /* ------------------------------------------------------------------ motion helpers */
  // sliding highlight behind the active tab in the header
  const tabsNav = $('.tabs');
  const tabInk = document.createElement('span');
  tabInk.className = 'tab-ink';
  tabInk.setAttribute('aria-hidden', 'true');
  tabsNav.prepend(tabInk);
  tabsNav.classList.add('has-ink');
  function moveTabInk() {
    const a = $('a.on', tabsNav);
    if (!a || !a.offsetWidth) { tabInk.style.opacity = 0; return; }
    const r = a.getBoundingClientRect(), n = tabsNav.getBoundingClientRect();   // sub-pixel exact
    tabInk.style.opacity = 1;
    tabInk.style.width = r.width + 'px';
    tabInk.style.transform = `translateX(${r.left - n.left - tabsNav.clientLeft}px)`;
  }
  window.addEventListener('resize', moveTabInk);
  // tab widths change when the web font arrives (or on zoom): re-measure whenever any tab changes size
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => moveTabInk()); $$('a', tabsNav).forEach((a) => ro.observe(a)); }
  else if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveTabInk);
  requestAnimationFrame(() => requestAnimationFrame(() => tabsNav.classList.add('ink-ready')));   // no slide on first paint

  // header gets a soft shadow once the page scrolls
  const topbar = $('.topbar');
  const onScroll = () => topbar.classList.toggle('scrolled', window.scrollY > 6);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // the intro animation of the home page plays once, on the first load only
  setTimeout(() => document.documentElement.classList.remove('intro'), 1800);

  // numbers count to their new value (used for the moisture rings)
  function countTo(el, to) {
    cancelAnimationFrame(el._raf);
    if (to == null || Number.isNaN(Number(to))) { el._val = null; el.textContent = '--'; return; }
    const from = el._val == null ? 0 : el._val;
    if (from === to || reduceMotion.matches) { el._val = to; el.textContent = to; return; }
    const t0 = performance.now(), dur = 800;   // same length as the ring's stroke animation
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      el.textContent = v;
      el._val = k < 1 ? v : to;
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  // sections fade up as they scroll into view (first time each one appears)
  const revealIO = 'IntersectionObserver' in window && !reduceMotion.matches
    ? new IntersectionObserver((entries) => {
      let k = 0;
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const el = e.target;
        el.style.setProperty('--d', Math.min(k++ * 70, 350) + 'ms');   // stagger items that appear together
        el.classList.add('in');
        revealIO.unobserve(el);
        el.addEventListener('animationend', function done(ev) {
          if (ev.target !== el || ev.animationName !== 'reveal-up') return;
          el.removeEventListener('animationend', done);
          el.classList.remove('reveal', 'in');
          el.style.removeProperty('--d');
        });
      });
    }, { rootMargin: '0px 0px -5% 0px', threshold: 0.06 })
    : null;
  if (revealIO) {
    document.documentElement.classList.add('reveal-on');
    $$('main .section-title, main .view-title, main .view-sub, main .card, main .rings, main .tiles, main .overview, main .gallery, main .pill-banner, main .card-head:not(.card .card-head)')
      .forEach((el) => { if (!el.closest('.hero')) { el.classList.add('reveal'); revealIO.observe(el); } });
  }

  /* ------------------------------------------------------------------ tabs */
  function showTab(name) {
    const t = TABS.includes(name) ? name : 'home';
    S.tab = t;
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'view-' + t));
    $$('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
    $$('.app-nav button').forEach((b) => b.classList.toggle('on', b.dataset.go === t));
    moveTabInk();
    window.scrollTo({ top: 0 });
    if (t === 'care') { loadScanProfile(); loadWifi(); }
    if (t === 'history') loadHistory();
    if (t === 'diagnosis' || t === 'home') camTick(true);
  }
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));

  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      if (location.hash.slice(1) === go.dataset.go) showTab(go.dataset.go);
      else location.hash = go.dataset.go;
    }
  });

  /* ------------------------------------------------------------------ commands to the controller */
  async function act(action, params = {}, btn) {
    if (btn) btn.disabled = true;
    try {
      const r = await api('/api/device/' + action, { method: 'POST', body: params });
      toast(r.msg || 'Done');
      await refreshStatus();
      scheduleStatus();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      if (btn) btn.disabled = !(S.status && S.status.online);
    }
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.confirm && !ask(b.dataset.confirm)) return;
    act(b.dataset.act, b.dataset.params ? JSON.parse(b.dataset.params) : {}, b);
  });

  /* ------------------------------------------------------------------ camera */
  let camTimer = 0;
  let camUrl = '';
  function setCam(ok) {
    S.camOk = ok;
    $$('.viewfinder .vf-empty').forEach((el) => { el.hidden = ok; });
    const pill = $('#pillCam');
    pill.className = 'pill ' + (ok ? 'ok' : 'bad');
    $('span', pill).textContent = ok ? 'Camera' : 'Camera offline';
  }

  let camId = 0;   // id of the newest frame we show; the server answers as soon as a newer one exists
  async function camTick() {
    clearTimeout(camTimer);
    const wanted = !document.hidden && (S.tab === 'home' || S.tab === 'diagnosis') && !(S.live && S.tab === 'diagnosis');
    if (!wanted) { camTimer = setTimeout(camTick, 1500); return; }
    try {
      const r = await fetch('/api/camera/snapshot?after=' + camId, { cache: 'no-store' });
      if (!r.ok) throw new Error('camera');
      const id = Number(r.headers.get('X-Frame-Id')) || 0;
      const isNew = id !== camId;
      if (isNew) {
        const url = URL.createObjectURL(await r.blob());
        $$('img.live').forEach((img) => { img.src = url; });
        if (camUrl) URL.revokeObjectURL(camUrl);
        camUrl = url;
        camId = id;
      }
      setCam(true);
      camTimer = setTimeout(camTick, isNew ? 150 : 800);
    } catch {
      setCam(false);
      camTimer = setTimeout(camTick, 5000);
    }
  }

  $('#liveToggle').addEventListener('change', (e) => {
    const big = $('.viewfinder.big img.live');
    const url = S.status && S.status.cam && S.status.cam.stream_url;
    if (e.target.checked) {
      if (!url) { toast('Live stream is not available (simulator or no CAM_STREAM_URL)', 'err'); e.target.checked = false; return; }
      S.live = true;
      big.onerror = () => { toast('Could not open the live stream', 'err'); e.target.checked = false; S.live = false; camTick(true); };
      big.src = url;
    } else {
      S.live = false;
      big.onerror = null;
      camTick(true);
    }
  });

  /* ------------------------------------------------------------------ AI diagnosis */
  const HEALTH = { healthy: ['ok', 'Healthy'], stressed: ['warn', 'Stressed'], diseased: ['bad', 'Diseased'], unknown: ['info', 'Unknown'] };
  const healthChip = (h) => HEALTH[h] || ['info', h || 'Unknown'];

  const URGENCY = { low: ['ok', 'Low urgency'], medium: ['warn', 'Act this week'], high: ['bad', 'Act today'] };

  /* ---- answer language (Bangla / English), remembered in this browser ---- */
  const langSel = $('#langSel');
  try { langSel.value = localStorage.getItem('plantrail.lang') || 'bn'; } catch { /* storage may be blocked */ }
  langSel.addEventListener('change', () => { try { localStorage.setItem('plantrail.lang', langSel.value); } catch { /* ignore */ } });
  const lang = () => langSel.value;

  /* ---- voice input ----
     With the Gemini key the AI listens (Bangla and English): the microphone records, the page turns the recording into a
     16 kHz WAV and /api/transcribe returns the words. Without it the browser's speech recognition (Chrome / Edge) is used.
     Both need http://localhost:8000 (a secure page). */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const aiVoice = () => !!(S.status && (S.status.mock || (S.status.ai && S.status.ai.provider === 'gemini')));
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

  function wavBlob(pcm, rate) {  // mono Float32Array -> 16-bit PCM WAV
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const x = Math.max(-1, Math.min(1, pcm[i]));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

  async function toWav16k(blob) {
    const data = await blob.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    let decoded;
    try { decoded = await ctx.decodeAudioData(data); } finally { ctx.close(); }
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const out = await off.startRendering();
    return wavBlob(out.getChannelData(0), rate);
  }

  async function recordForAi(btn, box, hold) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { toast('Allow the microphone in the browser address bar', 'err'); return; }
    const chunks = [];
    const mr = new MediaRecorder(stream);
    hold(mr);
    btn.classList.add('listening');
    btn.title = 'Tap again to stop';
    const limit = setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, 60000);
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      hold(null);
      btn.classList.remove('listening');
      btn.title = '';
      const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
      if (blob.size < 1200) { toast('Nothing recorded: tap the microphone, speak, tap it again', 'err'); return; }
      btn.disabled = true;
      btn.classList.add('busy');
      toast('The AI is listening to your voice…');
      try {
        const fd = new FormData();
        fd.append('file', await withTimeout(toWav16k(blob), 20000, 'Could not read the recording - try again'), 'voice.wav');
        fd.append('lang', lang());
        const ac = new AbortController();
        const killer = setTimeout(() => ac.abort(), 150000);
        let r;
        try { r = await fetch('/api/transcribe', { method: 'POST', body: fd, signal: ac.signal }); }
        catch { throw new Error('The AI took too long to answer - try again'); }
        finally { clearTimeout(killer); }
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.detail || 'The AI could not understand the recording');
        box.value = (box.value.trim() ? box.value.trim() + ' ' : '') + j.text;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.focus();
      } catch (e) {
        toast(String(e.message || e), 'err');
      } finally {
        btn.disabled = false;
        btn.classList.remove('busy');
      }
    };
    mr.start();
  }

  function setupMic(btn, box) {
    let rec = null;   // browser speech recognition in progress
    let mr = null;    // AI recording in progress
    btn.addEventListener('click', () => {
      if (mr) { mr.stop(); return; }
      if (rec) { rec.stop(); return; }
      if (!window.isSecureContext) { toast('Voice input works on http://localhost:8000 (on the PC), not on a phone over Wi-Fi', 'err'); return; }
      if (aiVoice() && canRecord) { recordForAi(btn, box, (m) => { mr = m; }); return; }
      if (!SR) { toast('Voice input needs Chrome or Edge, or the free GEMINI_API_KEY for AI voice', 'err'); return; }
      rec = new SR();
      rec.lang = lang() === 'bn' ? 'bn-BD' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      const base = box.value.trim() ? box.value.trim() + ' ' : '';
      btn.classList.add('listening');
      rec.onresult = (ev) => { let text = ''; for (const r of ev.results) text += r[0].transcript; box.value = base + text; };
      rec.onerror = (ev) => toast(ev.error === 'not-allowed' ? 'Allow the microphone in the browser address bar' : 'Voice input stopped: ' + ev.error, 'err');
      rec.onend = () => { btn.classList.remove('listening'); rec = null; };
      try { rec.start(); } catch { rec = null; btn.classList.remove('listening'); }
    });
  }
  setupMic($('#micNote'), $('#noteText'));
  setupMic($('#micAsk'), $('#askText'));

  /* ---- read aloud ---- */
  if ('speechSynthesis' in window) window.speechSynthesis.getVoices();  // primes the voice list
  function speak(text) {
    if (!('speechSynthesis' in window)) { toast('This browser cannot read aloud', 'err'); return; }
    const synth = window.speechSynthesis;
    synth.cancel();
    const want = lang();
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(want));
    if (!voice && want === 'bn') toast('No Bangla voice found on this computer (Microsoft Edge usually has one). Using the default voice.', 'err');
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : (want === 'bn' ? 'bn-BD' : 'en-US');
    synth.speak(u);
  }
  const speechText = (scan) => {
    const r = scan.result || {};
    const parts = [r.plant_common_name, r.summary];
    (r.issues || []).forEach((i) => { parts.push(i.name, i.symptoms_seen, i.likely_cause, ...(i.treatment || [])); });
    parts.push(...(r.prevention || []), r.watering_advice);
    return parts.filter(Boolean).join('. ');
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-speak]');
    if (b && S.currentScan) speak(speechText(S.currentScan));
  });

  /* ---- scanning ---- */
  function setScanBusy(b, text) {
    S.scanning = b;
    const vf = $('.viewfinder.big');
    vf.classList.toggle('busy', b);
    $('.vf-busy', vf).hidden = !b;
    if (text) $('#busyText').textContent = text;
    ['#scanBtn', '#sweepScanBtn', '#uploadBtn'].forEach((id) => { $(id).disabled = b; });
    $('#scanProgress').hidden = !b || !S.sweeping;
  }

  async function pollProgress() {
    try {
      const p = await api('/api/scan/progress');
      if (!p.running) return;
      $('#progressText').textContent = p.text;
      $('#busyText').textContent = p.text;
      $('#progressBar').style.width = (p.total ? (100 * p.step) / p.total : 0) + '%';
    } catch { /* the next tick will try again */ }
  }

  function scanForm(file) {
    const fd = new FormData();
    const pot = $('#scanPot').value;
    if (pot) fd.append('pot', pot);
    const note = $('#noteText').value.trim();
    if (note) fd.append('note', note);
    fd.append('lang', lang());
    if (file) fd.append('file', file);
    return fd;
  }

  async function runScan(kind, file) {
    if (S.scanning) return;
    S.sweeping = kind === 'sweep';
    setScanBusy(true, S.sweeping ? 'Turning the plant and taking photos…' : 'Analysing…');
    const timer = S.sweeping ? setInterval(pollProgress, 1000) : 0;
    try {
      const scan = await api(S.sweeping ? '/api/scan/sweep' : '/api/diagnose', { method: 'POST', form: scanForm(file) });
      S.scans.unshift(scan);
      renderResult(scan);
      renderScans();
      renderPhone();
      toast('Scan complete');
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      if (timer) clearInterval(timer);
      S.sweeping = false;
      setScanBusy(false);
    }
  }
  $('#sweepScanBtn').addEventListener('click', () => runScan('sweep'));
  $('#scanBtn').addEventListener('click', () => runScan('one'));
  $('#uploadBtn').addEventListener('click', () => $('#uploadInput').click());
  $('#uploadInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) runScan('one', f);
  });

  /* ---- follow-up questions about the result ---- */
  function addBubble(kind, text, speakable) {
    const log = $('#askLog');
    const b = document.createElement('div');
    b.className = 'bubble ' + kind;
    b.textContent = text;
    if (speakable) {
      const s = document.createElement('button');
      s.className = 'icon-btn';
      s.type = 'button';
      s.setAttribute('aria-label', 'Read aloud');
      s.innerHTML = icon('speaker');
      s.addEventListener('click', () => speak(text));
      b.append(s);
    }
    log.append(b);
    b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async function askQuestion() {
    const box = $('#askText');
    const q = box.value.trim();
    if (!q) return;
    box.value = '';
    addBubble('q', q);
    const btn = $('#askBtn');
    btn.disabled = true;
    try {
      const r = await api('/api/ask', { method: 'POST', body: { question: q, scan_id: S.currentScan ? S.currentScan.id : null, lang: lang() } });
      addBubble('a', r.answer, true);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      btn.disabled = false;
    }
  }
  $('#askBtn').addEventListener('click', askQuestion);
  $('#askText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askQuestion(); } });

  function renderResult(scan) {
    const r = scan.result || {};
    const [cls, label] = healthChip(r.health_status);
    const conf = Math.round(clamp(r.identification_confidence || 0, 0, 1) * 100);
    const issues = (r.issues || []).map((i) => `
      <div class="issue">
        <div class="issue-head"><h4>${esc(i.name)}</h4><em class="chip ${i.confidence >= 0.6 ? 'bad' : 'warn'}">${esc(i.category)} · ${Math.round((i.confidence || 0) * 100)}%</em></div>
        <p><b>Seen:</b> ${esc(i.symptoms_seen)}</p>
        <p><b>Likely cause:</b> ${esc(i.likely_cause)}</p>
        ${(i.treatment || []).length ? `<ol>${i.treatment.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
      </div>`).join('');
    const tips = (r.care_tips || []).map((t) => `<li>${icon('sprout')}<span>${esc(t)}</span></li>`).join('');
    const prevent = (r.prevention || []).map((t) => `<li>${icon('shield')}<span>${esc(t)}</span></li>`).join('');
    const meta = [`Identification ${conf}%`, `photo ${esc(r.image_quality || 'n/a')}`, scan.pot ? `Pot ${scan.pot}` : null, hhmm(scan.ts)].filter(Boolean).join(' · ');
    const urgency = r.health_status !== 'healthy' && URGENCY[r.urgency] ? `<em class="chip ${URGENCY[r.urgency][0]}">${URGENCY[r.urgency][1]}</em>` : '';
    const urls = scan.image_urls && scan.image_urls.length ? scan.image_urls : [scan.image_url];
    const photos = urls.length > 1
      ? `<div class="photo-strip">${urls.map((u, i) => `<figure><img src="${esc(u)}" alt="" loading="lazy"><figcaption>${esc((scan.labels || [])[i] || '')}</figcaption></figure>`).join('')}</div>`
      : `<img class="res-photo" src="${esc(urls[0])}" alt="Scanned photo">`;
    S.currentScan = scan;
    $('#resultBody').innerHTML = `
      ${scan.demo ? '<div class="demo-note">Demo result. Add a free GEMINI_API_KEY to the .env file for real AI diagnosis.</div>' : ''}
      <div class="res-head">
        <div><h3>${esc(r.plant_common_name || 'Unknown plant')}</h3><div class="latin">${esc(r.plant_scientific_name || '')}</div></div>
        <div class="chips"><em class="chip ${cls}">${label}</em>${urgency}</div>
      </div>
      <div class="conf"><i style="width:${conf}%"></i></div>
      <div class="res-meta">${meta}</div>
      ${photos}
      ${scan.note ? `<blockquote class="user-note">${esc(scan.note)}</blockquote>` : ''}
      ${r.needs_retake ? '<div class="retake-note">The photo is not clear enough. Please retake it with better light and focus.</div>' : ''}
      <p class="res-summary">${esc(r.summary)}</p>
      <div class="btn-row wrap res-actions"><button class="btn ghost sm" type="button" data-speak>${icon('speaker')}Read aloud</button><button class="btn ghost sm" type="button" data-print>${icon('printer')}Print / save PDF</button></div>
      ${issues ? `<div class="block-title">Disease details and treatment</div>${issues}` : ''}
      ${prevent ? `<div class="block-title">How to prevent it</div><ul class="tips">${prevent}</ul>` : ''}
      ${tips ? `<div class="block-title">Care tips</div><ul class="tips">${tips}</ul>` : ''}
      ${r.watering_advice ? `<div class="water-advice">${icon('can')}<span>${esc(r.watering_advice)}</span></div>` : ''}`;
    if (scan.id) $('#resultBody').insertAdjacentHTML('beforeend', `<div class="btn-row"><button class="btn ghost sm" data-del="${scan.id}" type="button">Delete this scan</button></div>`);
    const rb = $('#resultBody');
    rb.classList.remove('enter');
    void rb.offsetWidth;   // restart the entrance animation
    rb.classList.add('enter');
    $('#askBox').hidden = false;
    $('#askLog').replaceChildren();
  }

  function renderScans() {
    const card = (s) => {
      const [cls, label] = healthChip(s.result.health_status);
      return `<div class="shot-wrap" style="position:relative"><button class="shot-del" data-del="${s.id}" title="Delete this scan" aria-label="Delete this scan" type="button">×</button><button class="shot" data-scan="${s.id}">
        <img src="${esc(s.image_url)}?w=360" alt="" loading="lazy" decoding="async">
        <div><b>${esc(s.result.plant_common_name || 'Unknown plant')}</b><span><em class="chip ${cls}">${label}</em></span>
        <small>${agoTs(s.ts)}${s.pot ? ' · Pot ' + s.pot : ''}${s.source === 'upload' ? ' · upload' : ''}${s.demo ? ' · demo' : ''}</small></div></button></div>`;
    };
    const none = '<p class="none">No scans yet.</p>';
    $('#gallery').innerHTML = S.scans.length ? S.scans.slice(0, 6).map(card).join('') : none;
    $('#gallery2').innerHTML = S.scans.length ? S.scans.map(card).join('') : none;
    renderOverview();
  }

  /* ------------------------------------------------------------------ home: plant health overview */
  const lastScanFor = (pot) => S.scans.find((s) => Number(s.pot) === pot);

  function renderOverview() {
    if (!S.status && !S.serverDown) return;   // first status not here yet: keep the loading placeholders
    const d = S.status && S.status.online ? S.status.device : null;
    const pots = d ? d.pots || [] : [];
    const tiles = [];

    if (!d) {
      tiles.push(['drop', 'Pots needing water', '-', S.serverDown ? 'Server offline' : 'Controller offline', 'muted']);
    } else {
      const dry = pots.filter((p) => p.enabled && p.sensor_ok && p.moisture <= p.threshold);
      const noSensor = pots.filter((p) => !p.sensor_ok);
      tiles.push(['drop', 'Pots needing water', String(dry.length),
        dry.length ? dry.map((p) => `Pot ${p.id} at ${p.moisture}%`).join(' · ') : (noSensor.length ? `${noSensor.length} sensor${noSensor.length > 1 ? 's' : ''} not reading` : 'All pots are moist enough'),
        dry.length ? 'warn' : 'ok']);
    }

    const latest = [1, 2, 3].map(lastScanFor).filter(Boolean);
    if (!latest.length) {
      tiles.push(['shield', 'Plant health', 'No scans', 'Scan a leaf to check for disease', 'muted']);
    } else {
      const count = (h) => latest.filter((s) => s.result.health_status === h).length;
      const sick = count('diseased'), stressed = count('stressed'), ok = count('healthy');
      const parts = [ok && `${ok} healthy`, stressed && `${stressed} stressed`, sick && `${sick} diseased`].filter(Boolean);
      tiles.push(['shield', 'Plant health', sick ? `${sick} diseased` : stressed ? `${stressed} stressed` : 'Healthy',
        `${parts.join(' · ') || 'unknown'} (latest scan of ${latest.length} pot${latest.length > 1 ? 's' : ''})`, sick ? 'bad' : stressed ? 'warn' : 'ok']);
    }

    if (d) {
      const total = pots.reduce((n, p) => n + (p.count_today || 0), 0);
      tiles.push(['can', 'Waterings in 24 h', String(total), total ? pots.filter((p) => p.count_today).map((p) => `Pot ${p.id}: ${p.count_today}`).join(' · ') : 'No watering needed yet', '']);
      const watered = pots.filter((p) => p.last_water_s >= 0).sort((a, b) => a.last_water_s - b.last_water_s)[0];
      tiles.push(['clock', 'Last watered', watered ? ago(watered.last_water_s) : 'Never', watered ? `Pot ${watered.id}` : 'since the controller started', '']);
    } else {
      tiles.push(['can', 'Waterings in 24 h', '-', 'Controller offline', 'muted']);
      tiles.push(['clock', 'Last watered', '-', 'Controller offline', 'muted']);
    }

    $('#overview').innerHTML = tiles.map(([ic, k, v, sub, cls]) =>
      `<div class="ov ${cls}"><span class="ov-ic">${icon(ic)}</span><div><span>${esc(k)}</span><b>${esc(v)}</b><small>${esc(sub)}</small></div></div>`).join('');

    // the latest diagnosis inside each pot's ring card
    [1, 2, 3].forEach((n) => {
      const box = $(`.ring-card[data-pot="${n}"] .ring-scan`);
      if (!box) return;
      const s = lastScanFor(n);
      if (!s) {
        box.innerHTML = `<span class="rs-none">No scan of this pot yet</span><button class="rs-link" type="button" data-scanpot="${n}">Scan pot ${n}</button>`;
        return;
      }
      const [cls, label] = healthChip(s.result.health_status);
      box.innerHTML = `<button class="rs-card" type="button" data-scan="${s.id}" title="Open this diagnosis">
        <img src="${esc(s.image_url)}?w=120" alt="" loading="lazy"><span><b>${esc(s.result.plant_common_name || 'Unknown plant')}</b><small>${agoTs(s.ts)}</small></span><em class="chip ${cls}">${label}</em></button>`;
    });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scanpot]');
    if (!b) return;
    $('#scanPot').value = b.dataset.scanpot;
    location.hash = 'diagnosis';
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scan]');
    if (!b) return;
    const open = (scan) => { renderResult(scan); if (S.tab !== 'diagnosis') location.hash = 'diagnosis'; $('#resultPanel').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    const scan = S.scans.find((s) => String(s.id) === b.dataset.scan);
    if (scan) open(scan);
    else api('/api/scans/' + encodeURIComponent(b.dataset.scan)).then(open).catch((err) => toast(err.message, 'err'));   // older than the loaded list
  });

  function computeTip() {
    const d = S.status && S.status.device;
    if (d) {
      const dry = (d.pots || []).find((p) => p.enabled && p.sensor_ok && p.moisture <= p.threshold);
      if (dry) return `Pot ${dry.id} is at ${dry.moisture}%. It will be watered at the next check, or tap Water now.`;
    }
    const last = S.scans[0];
    const tip = last && last.result && (last.result.care_tips || [])[0];
    return tip || 'Water when the top inch of soil is dry.';
  }

  function renderPhone() {
    const s = S.scans[0];
    const card = $('#phoneResult');
    if (s) {
      const [cls, label] = healthChip(s.result.health_status);
      card.innerHTML = `<div class="thumb"><img src="${esc(s.image_url)}" alt=""></div>
        <div><b>${esc(s.result.plant_common_name || 'Unknown plant')}</b><span>${esc(s.result.plant_scientific_name || '')}</span></div>
        <em class="chip ${cls}">${label}</em>`;
    }
    $('#phoneTip').textContent = computeTip();
  }

  /* ------------------------------------------------------------------ soil rings, tiles */
  function buildRings() {
    $('#rings').innerHTML = [1, 2, 3].map((n) => `
      <article class="ring-card" data-pot="${n}">
        <div class="ring"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" stroke-dasharray="${RING_LEN}" stroke-dashoffset="${RING_LEN}"/></svg>
          <div class="val"><b><span class="pct">--</span><small>%</small></b><i>moisture</i></div></div>
        <div class="ring-info">
          <h4>Pot ${n} <em class="chip st">-</em></h4>
          <ul><li class="l-last">Last watered: -</li><li class="l-thr">Waters below -</li><li class="l-cnt"></li></ul>
          <div class="ring-scan"></div>
          <button class="btn ghost" data-act="water" data-params='{"pot":${n}}'>${icon('drop')}Water now</button>
        </div>
      </article>`).join('');
  }

  const potStatus = (p) => {
    if (!p.sensor_ok) return ['off', 'No sensor', ''];
    if (p.moisture <= p.threshold) return ['dry', 'Needs water', 'warn'];
    if (p.moisture >= 80) return ['wet', 'Saturated', 'info'];
    return ['ok', 'Healthy', 'ok'];
  };

  function updateRings(d) {
    if (!d) {
      $$('.ring-card').forEach((card) => {
        countTo($('.pct', card), null);
        const st = $('.st', card);
        st.textContent = 'Offline';
        st.className = 'chip st';
        $('.fg', card).style.strokeDashoffset = RING_LEN;
      });
    }
    (d ? d.pots : []).forEach((p) => {
      const card = $(`.ring-card[data-pot="${p.id}"]`);
      if (!card) return;
      const [state, label, chip] = potStatus(p);
      const ring = $('.ring', card);
      ring.className = 'ring ' + (state === 'ok' ? '' : state);
      $('.fg', card).style.strokeDashoffset = RING_LEN * (1 - clamp(p.moisture, 0, 100) / 100);
      countTo($('.pct', card), p.sensor_ok ? p.moisture : null);
      const st = $('.st', card);
      st.textContent = label;
      st.className = 'chip st ' + chip;
      $('.l-last', card).textContent = 'Last watered: ' + ago(p.last_water_s);
      $('.l-thr', card).textContent = `Waters below ${p.threshold}%${p.enabled ? '' : ' (disabled)'}`;
      $('.l-cnt', card).textContent = p.count_today ? `${p.count_today} watering${p.count_today > 1 ? 's' : ''} in 24 h` : '';
      card.classList.toggle('busy', d.active_pot === p.id && (d.state === 'watering'));
    });
  }

  function updateTiles(s) {
    const d = s.device;
    if (!d) { $('#tiles').innerHTML = '<div class="tile bad"><span>Controller</span><b>Offline</b><small>Check power, Wi-Fi and ESP32_URL</small></div>'; return; }
    const pct = d.rail_steps > 0 ? Math.round((d.pos / d.rail_steps) * 100) : null;
    const rssiQ = d.rssi > -60 ? 'Strong' : d.rssi > -75 ? 'Good' : 'Weak';
    const next = d.auto && d.calibrated && d.next_check_s >= 0 ? `Next check in ${Math.max(1, Math.round(d.next_check_s / 60))} min` : '';
    const tiles = [
      ['Controller', d.state[0].toUpperCase() + d.state.slice(1), d.message, d.state === 'error' ? 'bad' : d.state === 'idle' ? 'ok' : 'warn'],
      ['Carriage', pct == null ? '-' : pct + '%', `${d.pos} steps${d.homed ? '' : ' · not homed'}`, d.homed ? '' : 'warn'],
      ['Ultrasonic', d.distance_cm > 0 ? d.distance_cm.toFixed(1) + ' cm' : '-', d.baseline_cm > 0 ? `empty base ${d.baseline_cm.toFixed(1)} cm` : 'not calibrated', ''],
      ['Pump', d.pump ? 'ON' : 'Off', d.pump ? 'Watering' : 'Idle', d.pump ? 'warn' : ''],
      ['IR sensors', d.ir_home ? 'At Home' : d.ir_end ? 'At End' : 'Between', `Home ${d.ir_home ? '●' : '○'}  End ${d.ir_end ? '●' : '○'}`, ''],
      ['Auto watering', d.auto ? 'On' : 'Off', next || (d.calibrated ? '' : 'calibrate first'), d.auto ? 'ok' : ''],
      ['Wi-Fi', rssiQ, `${d.rssi} dBm · ${d.ip}`, ''],
    ];
    $('#tiles').innerHTML = tiles.map(([k, v, sub, c]) => `<div class="tile ${c}"><span>${k}</span><b>${esc(v)}</b><small>${esc(sub)}</small></div>`).join('');
    $('#nextCheck').textContent = next;
  }

  /* ------------------------------------------------------------------ carriage animation
     The controller reports its position a few times a second. Instead of jumping to every reading, the drawing glides
     from where it is to the new reading in the time that passed between the two readings, at constant speed. While the
     carriage keeps moving, those segments join into one smooth motion (about half a second behind the real carriage). */
  const BUSY_STATES = ['homing', 'moving', 'calibrating', 'watering'];
  const deviceBusy = (d) => !!d && (BUSY_STATES.includes(d.state) || !!d.pump || !!(d.turntable && d.turntable.busy));
  const carAnim = { x: null, from: 0, to: 0, t0: 0, dur: 0, ease: false, sample: 0, raf: 0 };
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);

  function drawCarriage() { $('#carriage').setAttribute('transform', `translate(${carAnim.x.toFixed(2)} 0)`); }

  function carriageFrame(now) {
    const k = carAnim.dur ? clamp((now - carAnim.t0) / carAnim.dur, 0, 1) : 1;
    carAnim.x = carAnim.from + (carAnim.to - carAnim.from) * (carAnim.ease ? easeOut(k) : k);
    drawCarriage();
    carAnim.raf = k < 1 ? requestAnimationFrame(carriageFrame) : 0;
  }

  function moveCarriage(x, sampleTs, moving) {
    if (carAnim.x === null || reduceMotion.matches) {          // first drawing: no slide in from the left
      carAnim.x = carAnim.from = carAnim.to = x;
      carAnim.sample = sampleTs || 0;
      drawCarriage();
      return;
    }
    if (x === carAnim.to && (!sampleTs || sampleTs === carAnim.sample)) return;   // same reading again
    const gap = sampleTs && carAnim.sample ? (sampleTs - carAnim.sample) * 1000 : 500;
    carAnim.sample = sampleTs || 0;
    carAnim.from = carAnim.x;
    carAnim.to = x;
    carAnim.t0 = performance.now();
    // moving: linear over the reading interval, so segments chain at constant speed.
    // a single jump while idle (e.g. "Set Home here"): a short eased slide.
    carAnim.ease = !moving;
    carAnim.dur = moving ? clamp(gap, 150, 1200) : 450;
    if (Math.abs(x - carAnim.from) < 0.05) { carAnim.x = x; drawCarriage(); return; }
    if (!carAnim.raf) carAnim.raf = requestAnimationFrame(carriageFrame);
  }

  /* ------------------------------------------------------------------ rail drawing */
  function buildRail() {
    const g = $('#pots');
    g.innerHTML = [1, 2, 3].map((n) => `
      <g class="pot-g" data-pot="${n}" transform="translate(0 0)">
        <rect class="pot-lid" x="-34" y="266" width="68" height="9" rx="4.5"/>
        <path class="pot-body" d="M-36 286H36L28 336H-28Z"/>
        <ellipse class="pot-soil" cx="0" cy="286" rx="36" ry="7"/>
        <text class="pot-num" x="0" y="322" text-anchor="middle">${n}</text>
        <text class="pot-label" x="0" y="360" text-anchor="middle">Pot ${n}</text>
        <rect class="pot-track" x="-32" y="368" width="64" height="7" rx="3.5"/>
        <rect class="pot-fill" x="-32" y="368" width="0" height="7" rx="3.5"/>
      </g>`).join('');
  }

  function updateRail(d) {
    if (!d) return;
    const rail = d.rail_steps;
    const xOf = (steps) => 100 + (rail > 0 ? clamp(steps / rail, 0, 1) : 0) * 520;
    (d.pots || []).forEach((p, i) => {
      const g = $(`.pot-g[data-pot="${p.id}"]`);
      const x = d.calibrated ? xOf(p.pos) : [170, 360, 550][i];
      g.setAttribute('transform', `translate(${x} 0)`);
      const [state] = potStatus(p);
      g.setAttribute('class', `pot-g ${state === 'dry' ? 'dry' : state === 'wet' ? 'wet' : ''} ${d.active_pot === p.id && d.state !== 'idle' ? 'active' : ''}`);
      $('.pot-fill', g).setAttribute('width', 64 * clamp(p.moisture, 0, 100) / 100);
      $('.pot-label', g).textContent = p.sensor_ok ? `Pot ${p.id} · ${p.moisture}%` : `Pot ${p.id}`;
    });
    const car = $('#carriage');
    moveCarriage(xOf(d.pos), S.status.sample_ts, deviceBusy(d));
    car.classList.toggle('faded', !d.homed);
    car.classList.toggle('pumping', !!d.pump);
    $('#irHome .ir').classList.toggle('on', d.ir_home);
    $('#irEnd .ir').classList.toggle('on', d.ir_end);
    $('#coneVal').textContent = d.distance_cm > 0 ? d.distance_cm.toFixed(1) + ' cm' : (d.state === 'idle' ? '-' : 'scanning');

    const chip = $('#railState');
    chip.textContent = d.state;
    chip.className = 'state-chip ' + (d.state === 'error' ? 'error' : d.state === 'idle' ? '' : 'busy');
    $('#railMsg').textContent = d.state === 'error' ? d.error : d.message + (d.queue > 1 ? ` · ${d.queue - 1} more queued` : '');
    const auto = $('#autoToggle');
    if (document.activeElement !== auto) auto.checked = !!d.auto;
    const tt = d.turntable;
    $('#turnDeg').textContent = tt ? (tt.sweeping ? ` Sweeping… now at ${tt.deg}°.` : ` Now at ${tt.deg}° from its start position.`) : '';
    $('#teachPos').textContent = d.pos;
    $('#teachSensors').textContent = `· IR 1 ${d.ir_home ? '●' : '○'}  IR 2 ${d.ir_end ? '●' : '○'}${d.homed ? '' : ' · home not set'}`;
    $('#sweepBtn').dataset.busy = tt && tt.busy ? '1' : '';
    $('#sweepBtn').disabled = !!(tt && tt.busy) || !S.status.online;
  }

  /* ------------------------------------------------------------------ settings form */
  function buildPotTable() {
    $('#potTable').innerHTML = [1, 2, 3].map((n) => `
      <div class="pot-row" data-pot="${n}">
        <div class="pot-row-head">
          <b>Pot ${n}</b>
          <label class="switch"><input type="checkbox" data-setting="e${n}"><span class="knob"></span>Enabled</label>
        </div>
        <div class="pot-row-grid">
          <label class="slider-field">Water when moisture is below <output>35%</output>
            <input type="range" min="5" max="90" step="1" data-setting="t${n}"></label>
          <label class="field">Pump time <span class="unit">seconds</span><input type="number" min="1" max="30" data-setting="s${n}"></label>
        </div>
        <div class="pot-actions">
          <button class="btn ghost sm" data-act="goto" data-params='{"pot":${n}}'>Go to pot</button>
          <button class="btn ghost sm" data-act="water" data-params='{"pot":${n}}'>${icon('drop')}Water now</button>
          <button class="btn ghost sm" data-act="soilcal" data-params='{"pot":${n},"point":"dry"}' title="Hold the sensor in the AIR first">Set dry <span class="raw-dry"></span></button>
          <button class="btn ghost sm" data-act="soilcal" data-params='{"pot":${n},"point":"wet"}' title="Put the sensor in WATER first">Set wet <span class="raw-wet"></span></button>
          <span class="hint" style="margin:0;align-self:center">raw <b class="raw-now">-</b> · distance <b class="dist-now">-</b></span>
        </div>
      </div>`).join('');
  }

  function fillSettings(d) {
    if (!d) return;
    $$('.pot-row').forEach((row) => {
      const p = d.pots[row.dataset.pot - 1];
      $('.raw-now', row).textContent = p.raw;
      $('.dist-now', row).textContent = p.dist_cm > 0 ? p.dist_cm.toFixed(1) + ' cm' : '-';
      $('.raw-dry', row).textContent = `(${p.dry})`;
      $('.raw-wet', row).textContent = `(${p.wet})`;
    });
    if (S.dirty) return;
    const set = (key, val) => {
      const el = $(`[data-setting="${key}"]`);
      if (!el || document.activeElement === el) return;
      if (el.type === 'checkbox') el.checked = !!val; else el.value = val;
      const out = el.closest('label') && $('output', el.closest('label'));
      if (out) out.textContent = val + '%';
    };
    const c = d.settings;
    set('check_min', c.check_min); set('soak_min', c.soak_min); set('nozzle_offset', c.nozzle_offset);
    set('delta_cm', c.delta_cm); set('pot_closer', c.pot_closer ? '1' : '0'); set('park', c.park ? '1' : '0'); set('verify', c.verify ? '1' : '0');
    set('pump_low', c.pump_mode !== undefined ? c.pump_mode : (c.pump_active_low ? 1 : 0)); set('rail_speed', c.rail_speed); set('scan_speed', c.scan_speed);
    d.pots.forEach((p) => { set('e' + p.id, p.enabled); set('t' + p.id, p.threshold); set('s' + p.id, p.water_secs); });
  }

  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-setting]');
    if (!el) return;
    S.dirty = true;
    const out = el.closest('label') && $('output', el.closest('label'));
    if (out) out.textContent = el.value + '%';
  });

  $('#saveSettings').addEventListener('click', async (e) => {
    const params = {};
    $$('[data-setting]').forEach((el) => { params[el.dataset.setting] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value; });
    await act('settings', params, e.currentTarget);
    S.dirty = false;
  });

  $('#autoToggle').addEventListener('change', (e) => act('auto', { on: e.target.checked ? 1 : 0 }));

  /* ------------------------------------------------------------------ status polling */
  function renderStatus() {
    const s = S.status;
    const d = s.device;
    const ctl = $('#pillCtl');
    ctl.className = 'pill ' + (s.online ? 'ok' : 'bad');
    $('span', ctl).textContent = s.online ? 'Controller' : 'Controller offline';
    const ai = $('#pillAi');
    ai.className = 'pill ' + (s.ai.demo ? 'warn' : 'ok');
    $('span', ai).textContent = s.ai.demo ? 'AI demo' : 'AI ready';
    $('#aiHint').textContent = s.ai.demo
      ? 'AI is in demo mode: add a free GEMINI_API_KEY to the .env file for real diagnoses.'
      : `Diagnosis by ${s.ai.provider === 'gemini' ? 'Google Gemini' : 'Claude'} (${s.ai.model}).${s.auto_scan_hours ? ` Automatic scan every ${s.auto_scan_hours} h.` : ''}`;
    renderAiUsage(s.ai);
    if (s.alerts) onAlertCounts(s.alerts);
    $('#footMode').textContent = s.mock ? 'Simulator mode' : (d ? `Controller ${d.ip}` : 'Controller offline');

    const bar = $('#alertBar');
    let alert = null;
    if (!s.online) alert = ['', 'The controller is offline. Check its power, the Wi-Fi and ESP32_URL in the .env file.'];
    else if (d.state === 'error') alert = ['', 'Controller error: ' + d.error];
    else if (!d.calibrated) alert = ['warn', 'The rail is not set up yet. Open Care and use “Manual setup” (or “Calibrate rail”) so the carriage knows where the pots are.'];
    bar.hidden = !alert;
    if (alert) { bar.className = 'banner-alert ' + alert[0]; bar.textContent = alert[1]; }

    $$('[data-act]').forEach((b) => { if (!b.dataset.busy) b.disabled = !s.online; });
    updateRings(d);
    updateTiles(s);
    updateRail(d);
    fillSettings(d);
    renderPhone();
    renderOverview();

    if (d) {
      if (S.prevState === 'calibrating' && d.state !== 'calibrating') loadScanProfile();
      S.prevState = d.state;
    }
  }

  /* ------------------------------------------------------------------ AI free budget */
  function renderAiUsage(ai) {
    const box = $('#aiUsage');
    const u = ai && ai.usage;
    if (!u) { box.hidden = true; $$('#sweepScanBtn, #scanBtn, #uploadBtn').forEach((b) => { b.title = ''; }); return; }
    box.hidden = false;
    const pct = u.day_limit > 0 ? clamp(u.day_left / u.day_limit, 0, 1) * 100 : 0;
    $('#aiLeft').textContent = `AI requests left today: ${u.day_left} of ${u.day_limit}`;
    const h = Math.floor(u.resets_in_s / 3600), m = Math.floor((u.resets_in_s % 3600) / 60);
    $('#aiReset').textContent = `resets in ${h} h ${m} min`;
    $('#aiBar').style.width = pct + '%';
    box.classList.toggle('low', u.day_left <= Math.max(2, Math.round(u.day_limit * 0.2)) && u.day_left > 0);
    box.classList.toggle('out', u.day_left <= 0);
    $('#aiUsageNote').textContent = `A 360° scan (4 photos), a single photo, a question and a voice clip each use 1 request. ` +
      `Photos sent today: ${u.photos_today}. Per minute: ${u.minute_left} of ${u.minute_limit} left.` + (u.learned ? ' (limits read from Google)' : ' (limits set in .env; see aistudio.google.com/rate-limit)');
    const blocked = u.day_left <= 0;
    $$('#sweepScanBtn, #scanBtn, #uploadBtn').forEach((b) => { b.title = blocked ? 'Today\'s free AI budget is used up' : ''; });
  }

  /* ------------------------------------------------------------------ delete history */
  document.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    const clr = e.target.closest('[data-clear]');
    if (!del && !clr) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (del) {
        if (!ask('Delete this scan and its photos?')) return;
        await api('/api/scans/' + del.dataset.del, { method: 'DELETE' });
        S.scans = S.scans.filter((s) => String(s.id) !== del.dataset.del);
        if (S.currentScan && String(S.currentScan.id) === del.dataset.del) {
          S.currentScan = null;
          $('#resultBody').innerHTML = '<div class="empty"><h3>Scan deleted</h3></div>';
          $('#askBox').hidden = true;
        }
        renderScans();
        toast('Scan deleted');
      } else {
        const what = clr.dataset.clear;
        const text = { scans: 'Delete ALL scans and their photos?', events: 'Clear the whole activity list?', moisture: 'Clear all soil moisture chart data?' }[what];
        if (!ask(text + ' This cannot be undone.')) return;
        await api(what === 'scans' ? '/api/scans' : '/api/history/' + what, { method: 'DELETE' });
        toast('Deleted');
        if (what === 'scans') { S.scans = []; renderScans(); $('#resultBody').innerHTML = '<div class="empty"><h3>No scans</h3></div>'; $('#askBox').hidden = true; }
        else loadHistory();
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  }, true);

  /* ------------------------------------------------------------------ soil sensors: all together */
  async function calibrateAll(point, btn) {
    if (!ask(point === 'dry' ? 'Are all 3 sensors held in the AIR (dry, not touching anything)?' : 'Are all 3 sensors standing in WATER up to the white line?')) return;
    btn.disabled = true;
    try {
      for (const pot of [1, 2, 3]) await api('/api/device/soilcal', { method: 'POST', body: { pot, point } });
      toast(point === 'dry' ? 'Dry level saved for all 3 sensors' : 'Wet level saved for all 3 sensors');
      await refreshStatus();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = !(S.status && S.status.online);
    }
  }
  $('#calDryAll').addEventListener('click', (e) => calibrateAll('dry', e.currentTarget));
  $('#calWetAll').addEventListener('click', (e) => calibrateAll('wet', e.currentTarget));

  /* ------------------------------------------------------------------ Wi-Fi of the boards */
  const WIFI_BOARDS = [['controller', 'Controller (rail, pump, soil)'], ['camera', 'Camera (ESP32-CAM)']];
  function renderWifiBoards(info = {}) {
    $('#wifiBoards').innerHTML = WIFI_BOARDS.map(([id, name]) => {
      const i = info[id] || {};
      const now = i.ok === false || !i.ssid && i.mode !== 'ap'
        ? (i.error ? esc(i.error) : 'not reachable')
        : (i.mode === 'ap' ? 'Setup mode: it opened its own Wi-Fi PlantRail-Setup' : `Connected to <b>${esc(i.ssid)}</b> · signal ${i.rssi} dBm · ${esc(i.ip || '')}`);
      return `<div class="wifi-board" data-board="${id}">
        <h4>${name}</h4>
        <div class="now">${now}</div>
        <div class="wifi-row"><select class="wifi-list"><option value="">Choose a network…</option></select><button class="btn ghost sm wifi-scan" type="button">Scan</button></div>
        <input class="wifi-ssid" type="text" placeholder="or type the Wi-Fi name" autocomplete="off" maxlength="32">
        <input class="wifi-pass" type="password" placeholder="Wi-Fi password" autocomplete="off" maxlength="63">
        <button class="btn primary wifi-go" type="button">Connect ${id === 'camera' ? 'camera' : 'controller'} to this Wi-Fi</button>
      </div>`;
    }).join('');
  }
  async function loadWifi() {
    renderWifiBoards();
    try { renderWifiBoards(await api('/api/wifi')); } catch (e) { toast(e.message, 'err'); }
  }
  $('#wifiReload').addEventListener('click', loadWifi);
  $('#wifiBoards').addEventListener('click', async (e) => {
    const board = e.target.closest('.wifi-board');
    if (!board) return;
    const id = board.dataset.board;
    if (e.target.closest('.wifi-scan')) {
      const btn = e.target.closest('.wifi-scan');
      btn.disabled = true; btn.textContent = 'Scanning…';
      try {
        const r = await api('/api/wifi/scan?target=' + id);
        const list = $('.wifi-list', board);
        list.innerHTML = '<option value="">Choose a network…</option>' +
          (r.networks || []).filter((n) => n.ssid).map((n) => `<option value="${esc(n.ssid)}">${esc(n.ssid)} (${n.rssi} dBm${n.secure ? ', locked' : ''})</option>`).join('');
        toast((r.networks || []).length + ' networks found');
      } catch (err) { toast(err.message, 'err'); }
      btn.disabled = false; btn.textContent = 'Scan';
    }
    if (e.target.closest('.wifi-go')) {
      const ssid = ($('.wifi-ssid', board).value || $('.wifi-list', board).value).trim();
      const password = $('.wifi-pass', board).value;
      if (!ssid) { toast('Choose or type the Wi-Fi name first', 'err'); return; }
      if (!ask(`Connect the ${id} to "${ssid}"?\n\nIt restarts now. Use a network this PC is on too, otherwise this page cannot reach it any more.`)) return;
      try {
        const r = await api('/api/wifi', { method: 'POST', body: { target: id, ssid, password } });
        toast(r.msg || 'Sent. The board restarts and joins the new Wi-Fi in about 20 seconds.');
        $('.wifi-pass', board).value = '';
        setTimeout(loadWifi, 25000);
      } catch (err) { toast(err.message, 'err'); }
    }
  });
  $('#wifiBoards').addEventListener('change', (e) => {
    if (e.target.classList.contains('wifi-list')) $('.wifi-ssid', e.target.closest('.wifi-board')).value = e.target.value;
  });

  async function refreshStatus() {
    try {
      S.status = await api('/api/status');
      if (!S.status.online) S.status.device = null;   // never show old moisture values as if they were live
      setServerDown(false);
      renderStatus();
    } catch {
      setServerDown(true);
      renderOverview();
    }
  }

  /* ------------------------------------------------------------------ charts */
  function svgEl(name, attrs = {}, text) {
    const el = document.createElementNS(NS, name);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    if (text != null) el.textContent = text;
    return el;
  }

  function drawScan(data) {
    const box = $('#scanChart');
    const dist = (data && data.dist) || [];
    const valid = dist.filter((v) => v > 0).map((v) => v / 10);
    if (dist.length < 5 || !valid.length) {
      box.innerHTML = '<div class="none">No scan data yet. Press “Calibrate rail” to scan.</div>';
      return;
    }
    const W = 720, H = 260, L = 46, R = 12, T = 14, B = 32;
    const lo = Math.floor(Math.min(...valid) - 2), hi = Math.ceil(Math.max(...valid) + 2);
    const x = (i) => L + (i / (dist.length - 1)) * (W - L - R);
    const y = (cm) => T + (1 - (cm - lo) / (hi - lo)) * (H - T - B);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Ultrasonic scan along the rail' });

    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4;
      svg.append(svgEl('line', { class: 'grid-line', x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#e6ece3' }));
      svg.append(svgEl('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, v.toFixed(0) + ' cm'));
    }
    const base = data.baseline_cm, thr = data.threshold_cm;
    if (base > 0) {
      svg.append(svgEl('rect', { x: L, width: W - L - R, y: y(Math.min(hi, base + thr)), height: Math.max(0, y(Math.max(lo, base - thr)) - y(Math.min(hi, base + thr))), fill: 'rgba(60,90,60,.07)' }));
      svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(base), y2: y(base), stroke: '#6a8f5b', 'stroke-dasharray': '5 4' }));
      svg.append(svgEl('text', { x: W - R, y: y(base) - 5, 'text-anchor': 'end', 'font-size': 11, fill: '#6a8f5b' }, `empty base ${base.toFixed(1)} cm`));
    }
    (data.pots || []).forEach((p, i) => {
      svg.append(svgEl('rect', { x: x(p.s), width: Math.max(3, x(p.e) - x(p.s)), y: T, height: H - T - B, fill: 'rgba(79,154,74,.18)', rx: 4 }));
      svg.append(svgEl('text', { x: (x(p.s) + x(p.e)) / 2, y: T + 14, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: POT_COLORS[i % 3] }, 'Pot ' + (i + 1)));
    });
    let dPath = '', pen = false;
    dist.forEach((v, i) => {
      if (v <= 0) { pen = false; return; }
      dPath += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v / 10).toFixed(1)}`;
      pen = true;
    });
    svg.append(svgEl('path', { class: 'scan-line', d: dPath, fill: 'none', stroke: '#2f6b3a', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    [0, 0.5, 1].forEach((f) => {
      svg.append(svgEl('text', { x: L + f * (W - L - R), y: H - 8, 'text-anchor': f === 0 ? 'start' : f === 1 ? 'end' : 'middle', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, Math.round(f * dist.length * data.step) + ' steps'));
    });
    box.replaceChildren(svg);
  }

  async function loadScanProfile() {
    try { drawScan(await api('/api/device/scan')); }
    catch { $('#scanChart').innerHTML = '<div class="none">Scan data is not available (controller offline).</div>'; }
  }
  $('#reloadScan').addEventListener('click', loadScanProfile);

  function drawMoisture(points, waterings = []) {
    const box = $('#moistChart');
    if (points.length < 2) {
      box.innerHTML = '<div class="none">Collecting data. The server stores one reading per minute while the controller is online.</div>';
      return;
    }
    const W = 720, H = 270, L = 40, R = 12, T = 12, B = 30;
    const t1 = Math.floor(Date.now() / 1000), t0 = t1 - S.range * 3600;
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const y = (v) => T + (1 - v / 100) * (H - T - B);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Soil moisture over time' });
    [0, 25, 50, 75, 100].forEach((v) => {
      svg.append(svgEl('line', { class: 'grid-line', x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#e6ece3' }));
      svg.append(svgEl('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, v + '%'));
    });
    for (let k = 0; k <= 4; k++) {
      const t = t0 + ((t1 - t0) * k) / 4;
      const dt = new Date(t * 1000);
      const label = S.range > 24 ? dt.toLocaleDateString(LOC(), { day: 'numeric', month: 'short' }) : hhmm(t);
      svg.append(svgEl('text', { x: x(t), y: H - 8, 'text-anchor': k === 0 ? 'start' : k === 4 ? 'end' : 'middle', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, label));
    }
    for (let i = 0; i < 3; i++) {
      let d = '', pen = false;
      points.forEach((p) => {
        if (p.p[i] == null) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.p[i]).toFixed(1)}`;
        pen = true;
      });
      svg.append(svgEl('path', { d, fill: 'none', stroke: POT_COLORS[i], 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    // a ring where each watering happened, at the soil moisture it had when the pump started
    const marks = waterings.filter((e) => e.ts >= t0 && e.ts <= t1 && e.pot >= 1 && e.pot <= 3);
    marks.forEach((e) => {
      const g = svgEl('g', { class: 'wmark' });
      g.append(svgEl('title', {}, `${hhmm(e.ts)} · Watered pot ${e.pot} · ${e.secs} s`));
      g.append(svgEl('circle', { cx: x(e.ts), cy: y(clamp(e.moisture ?? 0, 0, 100)), r: 5.5, stroke: POT_COLORS[e.pot - 1], 'stroke-width': 2.5 }));
      svg.append(g);
    });
    const cursor = svgEl('line', { class: 'chart-cursor', y1: T, y2: H - B, stroke: '#1c4a2a', 'stroke-width': 1, opacity: 0 });
    svg.append(cursor);
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    box.replaceChildren(svg, tip);
    svg.addEventListener('pointermove', (ev) => {
      const r = svg.getBoundingClientRect();
      const t = t0 + (((ev.clientX - r.left) / r.width) * W - L) / (W - L - R) * (t1 - t0);
      const p = points.reduce((a, b) => (Math.abs(b.ts - t) < Math.abs(a.ts - t) ? b : a));
      cursor.setAttribute('x1', x(p.ts)); cursor.setAttribute('x2', x(p.ts)); cursor.setAttribute('opacity', 1);
      tip.hidden = false;
      tip.style.left = (x(p.ts) / W) * r.width + 'px';
      tip.style.top = '30px';
      const near = marks.filter((e) => Math.abs(e.ts - p.ts) <= (t1 - t0) / 80).map((e) => `watered pot ${e.pot}`);
      tip.textContent = `${hhmm(p.ts)} · ${p.p.map((v, i) => `P${i + 1} ${v == null ? '-' : v + '%'}`).join(' · ')}${near.length ? ' · ' + near.join(', ') : ''}`;
    });
    svg.addEventListener('pointerleave', () => { cursor.setAttribute('opacity', 0); tip.hidden = true; });
  }

  const EVENT_VIEW = {
    water: ['drop', 'ok', (e) => `Watered pot ${e.pot}`, (e) => `${e.secs} s of water`],
    pump: ['drop', '', (e) => `Pump started, pot ${e.pot}`, (e) => `${e.secs} s · soil was at ${e.moisture}%`],
    auto: ['pulse', 'ok', () => 'Automatic check', (e) => e.msg],
    calibrated: ['ruler', 'ok', () => 'Rail calibrated', (e) => e.msg],
    error: ['warn', 'err', () => 'Error', (e) => e.msg],
    moved: ['warn', '', () => 'Carriage moved - going Home', (e) => e.msg],
    recover: ['ruler', '', () => 'Position recovered', (e) => e.msg],
  };

  async function loadHistory() {
    try {
      const [m, ev, sc, wr, sum] = await Promise.all([
        api(`/api/history/moisture?hours=${S.range}`),
        api('/api/history/events?limit=60'),
        api('/api/scans?limit=24'),
        api(`/api/history/events?limit=500&hours=${S.range}`),
        api(`/api/history/summary?days=${S.days}`),
      ]);
      drawMoisture(m.points, wr.events.filter((e) => e.type === 'water'));
      drawWater(sum);
      drawHealth(sum);
      $('#eventLog').innerHTML = ev.events.length
        ? ev.events.map((e) => {
          const [ic, cls, title, sub] = EVENT_VIEW[e.type] || ['pulse', '', () => e.type, (x) => x.msg];
          return `<li><span class="badge ${cls}">${icon(ic)}</span><div><b>${esc(title(e))}</b><small>${esc(sub(e))}</small></div><time title="${new Date(e.ts * 1000).toLocaleString(LOC())}">${agoTs(e.ts)}</time></li>`;
        }).join('')
        : '<li><span class="none">No activity yet.</span></li>';
      S.scans = sc.scans;
      renderScans();
      renderPhone();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  /* ---- Trends: water used per day (stacked by pot) ---- */
  const dayLabel = (iso, long) => {
    const d = new Date(iso + 'T12:00:00');
    return long ? d.toLocaleDateString(LOC(), { weekday: 'short', day: 'numeric', month: 'short' }) : d.toLocaleDateString(LOC(), S.days > 7 ? { day: 'numeric', month: 'numeric' } : { weekday: 'short' });
  };
  function drawWater(sum) {
    const box = $('#waterChart');
    const ml = sum.ml_per_sec > 0;
    const val = (c) => (ml ? c.ml : c.secs) || 0;
    const unit = ml ? 'ml' : 's';
    const totals = sum.days.map((d) => d.pots.reduce((a, c) => a + val(c), 0));
    const grand = totals.reduce((a, b) => a + b, 0);
    const count = sum.days.reduce((a, d) => a + d.pots.reduce((b, c) => b + c.count, 0), 0);
    $('#waterTotal').textContent = grand ? `${grand} ${unit} · ${count} watering${count === 1 ? '' : 's'}` : '';
    $('#waterHint').textContent = ml
      ? `Based on a pump flow of ${sum.ml_per_sec} ml per second (PUMP_ML_PER_SEC in .env).`
      : 'Shown as pump seconds. Measure your pump (run "Pump 5 s" into a measuring cup) and set PUMP_ML_PER_SEC in .env to see millilitres.';
    if (!grand) { box.innerHTML = `<div class="none">No watering in the last ${S.days} days.</div>`; return; }
    const W = 720, H = 250, L = 44, R = 10, T = 22, B = 30;
    const n = sum.days.length;
    const step = Math.max(...totals) <= 10 ? 2 : Math.pow(10, Math.floor(Math.log10(Math.max(...totals)))) / 2;
    const top = Math.max(step, Math.ceil(Math.max(...totals) / step) * step);
    const bw = (W - L - R) / n;
    const y = (v) => T + (1 - v / top) * (H - T - B);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Water used per day' });
    for (let k = 0; k <= 4; k++) {
      const v = (top * k) / 4;
      svg.append(svgEl('line', { class: 'grid-line', x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#e6ece3' }));
      svg.append(svgEl('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, Math.round(v) + ' ' + unit));
    }
    sum.days.forEach((d, i) => {
      const x0 = L + i * bw + bw * 0.18, w = bw * 0.64;
      let acc = 0;
      d.pots.forEach((c, pi) => {
        const v = val(c);
        if (!v) return;
        const r = svgEl('rect', { class: 'wbar', x: x0, width: w, y: y(acc + v), height: Math.max(1, y(acc) - y(acc + v)), fill: POT_COLORS[pi], rx: 3, style: `--i:${i}` });
        r.append(svgEl('title', {}, `${dayLabel(d.date, true)} · Pot ${pi + 1}: ${v} ${unit} (${c.count} watering${c.count === 1 ? '' : 's'})`));
        svg.append(r);
        acc += v;
      });
      if (totals[i]) svg.append(svgEl('text', { x: x0 + w / 2, y: y(totals[i]) - 6, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#667a6a', class: 'axis-text' }, totals[i]));
      if (n <= 14 || i % 2 === 0 || i === n - 1) svg.append(svgEl('text', { x: x0 + w / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, dayLabel(d.date)));
    });
    box.replaceChildren(svg);
  }

  /* ---- Trends: plant health timeline (one row per pot, one dot per diagnosis) ---- */
  function drawHealth(sum) {
    const box = $('#healthChart');
    const scans = sum.timeline || [];
    if (!scans.length) { box.innerHTML = `<div class="none">No diagnoses in the last ${S.days} days. Scan a plant on the Diagnosis page.</div>`; return; }
    const rows = [['Pot 1', 1], ['Pot 2', 2], ['Pot 3', 3]];
    if (scans.some((s) => !s.pot)) rows.push(['Other', 0]);
    const W = 720, L = 64, R = 16, T = 12, B = 30, RH = 44;
    const H = T + rows.length * RH + B;
    const t0 = new Date(sum.days[0].date + 'T00:00:00').getTime() / 1000;
    const t1 = Math.max(Date.now() / 1000, t0 + 3600);
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Plant health timeline' });
    sum.days.forEach((d, i) => {   // day columns
      const tx = new Date(d.date + 'T00:00:00').getTime() / 1000;
      svg.append(svgEl('line', { class: 'grid-line', x1: x(tx), x2: x(tx), y1: T, y2: H - B, stroke: '#e6ece3' }));
      if (sum.days.length <= 14 || i % 2 === 0) svg.append(svgEl('text', { x: x(tx) + 3, y: H - 8, 'font-size': 11, fill: '#667a6a', class: 'axis-text' }, dayLabel(d.date)));
    });
    rows.forEach(([label, pot], r) => {
      const cy = T + r * RH + RH / 2;
      svg.append(svgEl('line', { class: 'hl-track', x1: L, x2: W - R, y1: cy, y2: cy }));
      svg.append(svgEl('text', { x: 0, y: cy + 4, 'font-size': 12, 'font-weight': 700, class: 'hl-label' }, label));
      scans.filter((s) => (s.pot || 0) === pot).forEach((s, k) => {
        const c = svgEl('circle', { class: 'hl-dot ' + (healthChip(s.health)[0]), cx: x(s.ts), cy, r: 7.5, 'data-scan': s.id, tabindex: 0, style: `--i:${k}` });
        c.append(svgEl('title', {}, `${new Date(s.ts * 1000).toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${s.plant || 'Unknown plant'} · ${healthChip(s.health)[1]}${s.demo ? ' (demo)' : ''}`));
        svg.append(c);
      });
    });
    box.replaceChildren(svg);
  }
  document.addEventListener('keydown', (e) => {   // the dots open with Enter too
    if (e.key === 'Enter' && e.target.matches && e.target.matches('.hl-dot')) e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  $('#daysSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-d]');
    if (!b) return;
    S.days = Number(b.dataset.d);
    $$('#daysSeg button').forEach((x) => x.classList.toggle('on', x === b));
    loadHistory();
  });

  $('#rangeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-h]');
    if (!b) return;
    S.range = Number(b.dataset.h);
    $$('#rangeSeg button').forEach((x) => x.classList.toggle('on', x === b));
    loadHistory();
  });

  /* status: every 2 s normally, 4x per second while the rail, pump or turntable is busy */
  let statusTimer = 0;
  let statusRunning = false;
  function scheduleStatus() {
    clearTimeout(statusTimer);
    const fast = !S.serverDown && S.status && deviceBusy(S.status.device);
    statusTimer = setTimeout(statusLoop, fast ? 250 : 2000);
  }
  async function statusLoop() {
    if (statusRunning) return;
    statusRunning = true;
    try { if (!document.hidden) await refreshStatus(); } finally { statusRunning = false; scheduleStatus(); }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) statusLoop(); });

  async function loadScans(first) {
    try {
      const r = await api('/api/scans?limit=24');
      S.scans = r.scans;
      renderScans();
      renderPhone();
      if (first && r.scans[0] && !S.currentScan) renderResult(r.scans[0]);
    } catch { /* the banner shows the problem */ }
  }

  I18N.onChange((l) => {
    langSel.value = l;   // AI answers follow the interface language (can still be changed on the Diagnosis page)
    try { localStorage.setItem('plantrail.lang', l); } catch { /* ignore */ }
    toast(l === 'bn' ? 'ভাষা: বাংলা' : 'Language: English');
    if (S.status) renderStatus();
    renderScans();
    if (S.tab === 'history') loadHistory();
    if (S.tab === 'care') loadScanProfile();
  });

  /* ------------------------------------------------------------------ start */
  buildRings();
  buildRail();
  buildPotTable();
  showTab(location.hash.slice(1));
  statusLoop();
  setInterval(() => { if (!document.hidden && S.tab === 'history') loadHistory(); }, 30000);
  loadScans(true);
})();
