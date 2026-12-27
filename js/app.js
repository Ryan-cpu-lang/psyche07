/* ============================================================
   异常精神状态研究总局 · 前端逻辑
   纯静态，无依赖，file:// 直接打开可用。
   ============================================================ */
(function () {
  'use strict';

  /* ---------- 工具 ---------- */
  const $ = (s, root) => (root || document).querySelector(s);
  const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const now = () => new Date();
  const fmtClock = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const levelMeta = (lv) => LEVELS[lv] || LEVELS[1];

  const NAILS = [
    { path: '/overview', label: '总览态势', glyph: '◈' },
    { path: '/tasks', label: '任务成长', glyph: '▲' },
    { path: '/cases', label: '病例档案', glyph: '▤' },
    { path: '/spectrum', label: '症状图谱', glyph: '◉' },
    { path: '/logs', label: '观测日志', glyph: '≋' },
    { path: '/self-test', label: '症状自测', glyph: '✚' },
    { path: '/chat', label: '通讯频道', glyph: '✉' },
    { path: '/about', label: '研究须知', glyph: '⚑' }
  ];

  const state = {
    caseQuery: '',
    caseLevel: 'all',
    caseStatus: 'all',
    logFilter: 'all',
    logs: [],
    logTimer: null,
    audio: null,
    audioOn: false,
    entered: false,
    tasksBooted: false,
    loginRecorded: false,
    chatUnsub: null,
    chatTimer: null,
    chatPoll: null
  };

  /* 公网部署时禁止本地演示登录；file:// / localhost 预览保留 */
  const CLOUD_ONLY = !(location.protocol === 'file:' ||
    location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '');
  /* 登录页也带版本号，避免更新后浏览器仍用缓存里的旧 login.html（版本与 index.html 资源参数保持一致） */
  const LOGIN_PAGE = 'login.html?v=20261227d';

  /* ---------- 等级 / 管理员 ---------- */
  /* 只保存密钥的 SHA-256 哈希，源码里不存在明文密钥 */
  const ADMIN_KEY_HASHES = [
    '449cf1cc110c9de3a471fde75cc414de0ad3bd8688de1cec4b69e4b915632f90',
    '9b0376a2d9ae584685d72a96446ea901fd89fb63e2738ace03d0844fa5cf1ddd'
  ];
  const ADMIN_STORE = 'psyche.admin.v1';

  /* 纯 JS SHA-256：不依赖 crypto.subtle，因此在纯 http 下同样可用 */
  function sha256Hex(str) {
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
               0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
               0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
               0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
               0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
               0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
               0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
               0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) { bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c < 0xd800 || c >= 0xe000) { bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      else {
        i++;
        const c2 = str.charCodeAt(i);
        const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      }
    }
    const len = bytes.length;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(len / 536870912), lo = (len * 8) >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255,
               (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    const w = new Array(64);
    for (let off = 0; off < bytes.length; off += 64) {
      for (let t = 0; t < 16; t++) {
        w[t] = (bytes[off + t * 4] << 24) | (bytes[off + t * 4 + 1] << 16) | (bytes[off + t * 4 + 2] << 8) | bytes[off + t * 4 + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  function checkAdminKey(input) {
    const v = String(input || '').trim();
    if (!v) return false;
    try { return ADMIN_KEY_HASHES.indexOf(sha256Hex(v)) !== -1; } catch (e) { return false; }
  }

  function adminUnlocked() {
    try { return localStorage.getItem(ADMIN_STORE) === '1'; } catch (e) { return false; }
  }
  function isAdmin() {
    if (adminUnlocked()) return true;
    try {
      const u = window.Auth && Auth.current();
      return !!(u && (u.role === 'admin' || u.isAdmin));
    } catch (e) { return false; }
  }
  function clampLevel(v) {
    const n = Number(v) || 1;
    return Math.max(1, Math.min(100, Math.round(n)));
  }
  function userLevel() {
    if (isAdmin()) return 100;
    try {
      const u = window.Auth && Auth.current();
      return clampLevel(u && u.level);
    } catch (e) { return 1; }
  }
  function userLevelColor(lv) {
    const n = clampLevel(lv);
    if (n >= 80) return 'red';
    if (n >= 60) return 'orange';
    if (n >= 40) return 'amber';
    if (n >= 20) return 'mint';
    return 'dim';
  }
  function requiredLevel(c) {
    return clampLevel((Number(c.level) || 1) * 20);
  }
  function canReadSealed(c) {
    return isAdmin() || userLevel() >= requiredLevel(c);
  }

  /* ---------- 品牌徽章 ---------- */
  function emblem(size) {
    const s = size || 120;
    return `
<svg viewBox="0 0 120 120" width="${s}" height="${s}" fill="none" stroke="currentColor" aria-hidden="true">
  <circle cx="60" cy="60" r="54" stroke-width="1.2" opacity=".85"/>
  <circle cx="60" cy="60" r="46" stroke-width="1" opacity=".5" stroke-dasharray="3 5"/>
  <circle cx="60" cy="60" r="34" stroke-width="1.4" opacity=".9"/>
  <path d="M34 60c7-10 15-15 26-15s19 5 26 15c-7 10-15 15-26 15s-19-5-26-15z" stroke-width="1.4"/>
  <circle cx="60" cy="60" r="7.5" stroke-width="1.4"/>
  <circle cx="60" cy="60" r="2.6" fill="currentColor" stroke="none"/>
  <path d="M60 4v9M60 107v9M4 60h9M107 60h9" stroke-width="1.3"/>
  <path d="M60 18v6M60 96v6M18 60h6M96 60h6" stroke-width="1" opacity=".5"/>
  <path d="M27 27l5 5M88 88l5 5M93 27l-5 5M32 88l-5 5" stroke-width="1" opacity=".45"/>
  <text x="60" y="76" font-family="monospace" font-size="7" letter-spacing="1.6" text-anchor="middle" fill="currentColor" stroke="none" opacity=".7">PSYCHE-07</text>
</svg>`;
  }

  /* ---------- 启动序列 ---------- */
  function boot() {
    const lines = [
      '&gt; PSYCHE-07 终端接入中 <b>......</b>',
      '&gt; 校验观测员凭证 <b>OK</b>',
      '&gt; 同步临床档案库 <b>1,309</b> 份',
      '&gt; 检测到 <b style="color:#ff5b5b">1</b> 个未登记阅读者',
      '&gt; 欢迎回来，值班员 07-Δ'
    ];
    const box = $('#boot');
    const frag = document.createDocumentFragment();
    lines.forEach((l) => {
      const el = document.createElement('div');
      el.className = 'boot-line';
      el.innerHTML = l;
      frag.appendChild(el);
    });
    box.appendChild(frag);
    const els = $$('#boot .boot-line');
    let i = 0;
    const step = () => {
      if (i >= els.length) {
        setTimeout(finishBoot, 320);
        return;
      }
      els[i].classList.add('show');
      i += 1;
      setTimeout(step, i === 3 ? 520 : 300);
    };
    setTimeout(step, 180);
    box.addEventListener('click', finishBoot);
    setTimeout(finishBoot, 3400);
  }

  function finishBoot() {
    const b = $('#boot');
    if (!b || b.classList.contains('done')) return;
    b.classList.add('done');
    setTimeout(() => { b.style.display = 'none'; }, 800);
  }

  /* ---------- 页面骨架 ---------- */
  function renderShell() {
    const app = $('#app');
    app.innerHTML = `
      <div class="brand">
        <span style="color:var(--green)">${emblem(30)}</span>
        <div class="brand-text">
          <b>${SITE.name}</b>
          <span>${SITE.code} · INTERNAL</span>
        </div>
      </div>
      <header class="topbar">
        <div class="topbar-left">
          <span class="led"></span>
          <span class="crumb" id="crumb">${SITE.code}</span>
          <span class="ticker"><span id="tickerText">◆ 红色态势：华东区污染指数 78，第七观测站 B 区夜间异常持续。全体人员进入二级值守。 ◆ 档案室调阅申请第 7 次被驳回。 ◆ 请勿在 23:00 后独自经过 B 区盥洗室。</span></span>
        </div>
        <div class="topbar-right">
          <div class="user-wrap" style="position:relative">
            <button class="user-chip" id="userChip" style="display:none" aria-haspopup="true" aria-expanded="false">
              <span class="uname">--</span><span class="lvl">Lv.--</span>
            </button>
            <div class="user-menu" id="userMenu"></div>
          </div>
          <span class="clock" id="clock">--</span>
          <button class="icon-btn" id="audioBtn" title="环境音（低音噪）" aria-label="切换环境音">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 8.5a5 5 0 010 7" opacity=".6"/></svg>
          </button>
        </div>
      </header>
      <aside class="sidebar">
        <div>
          <div class="nav-label">OBSERVATION</div>
          <nav class="nav" id="nav">
            ${NAILS.map((n) => `<a href="#${n.path}" data-path="${n.path}"><span class="dot"></span>${n.label}${n.path === '/logs' ? '<span class="badge">28</span>' : ''}</a>`).join('')}
          </nav>
        </div>
        <div class="side-card">
          <div class="k">ON DUTY</div>
          <div class="officer">
            <div class="ava">07</div>
            <div><b>${SHIFT.officer}</b><span>${SHIFT.shift}</span></div>
          </div>
          <div class="hint">${SHIFT.since}<br>今日已完成 3 次床位核对</div>
        </div>
        <div class="side-card warn-card">
          <div class="k">WARNING</div>
          <p>听到推车声时不要睁眼。<br>如本页出现第 8 条记录，请刷新。</p>
        </div>
        <div class="side-foot">
          ${SITE.en}<br>${SITE.version} · ${SITE.build}<br>
          <a href="#/admin" style="color:var(--dimmer);text-decoration:underline">管理员核验</a> · 本站为虚构创作
        </div>
      </aside>
      <nav class="mobile-nav" id="mobileNav">
        ${NAILS.map((n) => `<a href="#${n.path}" data-path="${n.path}"><span class="glyph">${n.glyph}</span>${n.label.slice(0, 2)}</a>`).join('')}
      </nav>
      <main class="main" id="main"><div class="view" id="view"></div></main>
    `;
    $('#audioBtn').addEventListener('click', toggleAudio);

    const chip = $('#userChip');
    const menu = $('#userMenu');
    if (chip) {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = menu.classList.toggle('open');
        chip.setAttribute('aria-expanded', String(open));
      });
    }
    document.addEventListener('click', () => {
      if (menu) menu.classList.remove('open');
      if (chip) chip.setAttribute('aria-expanded', 'false');
    });
    updateUserChip();
  }

  /* ---------- 模式 / 用户 ---------- */
  function setMode(mode) {
    document.body.classList.remove('landing-mode', 'app-mode', 'auth-mode');
    document.body.classList.add(mode);
  }

  function updateUserChip() {
    if (!window.Auth) return;
    const user = Auth.current();
    const chip = $('#userChip');
    const menu = $('#userMenu');
    if (!chip || !menu) return;
    if (!user) {
      chip.style.display = 'none';
      menu.classList.remove('open');
      menu.innerHTML = '';
      return;
    }
    chip.style.display = 'inline-flex';
    $('.uname', chip).textContent = String(user.name || user.id).replace('值班员 ', '');
    $('.lvl', chip).textContent = 'Lv.' + userLevel();
    menu.innerHTML = `
      <div class="who">
        <b>${esc(user.name || user.id)}</b>
        <span>${esc(user.id)} · 权限 Lv.${userLevel()}${isAdmin() ? ' · 管理员' : ''}</span>
      </div>
      <button type="button" data-action="about">研究须知</button>
      <button type="button" data-action="logout" class="danger">退出登录</button>`;
    $$('button', menu).forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.remove('open');
      if (btn.dataset.action === 'logout') logout();
      if (btn.dataset.action === 'about') location.hash = '#/about';
    }));
  }

  function logout() {
    if (!window.Auth) return;
    const wasCloud = !!(Auth.hasCloud && Auth.hasCloud());
    Auth.logout();
    closeModal();
    updateUserChip();
    state.entered = false;
    state._enteredOnce = false;
    state.tasksBooted = false;
    state.loginRecorded = false;
    try { sessionStorage.removeItem('psyche.next'); } catch (e) {}
    if (wasCloud) {
      window.location.href = LOGIN_PAGE;
      return;
    }
    location.hash = '#/login';
    toast('会话已终止。观测记录保留。');
  }

  /* ---------- 着陆页 ---------- */
  function renderLanding() {
    const el = $('#landing');
    el.innerHTML = `
      <div class="landing-inner">
        <div class="emblem">${emblem(128)}</div>
        <h1 id="landTitle">${SITE.name}</h1>
        <p class="en">${SITE.en} · ${SITE.code}</p>
        <div class="classified">${SITE.clearance}</div>
        <p class="lede">${SITE.desc}</p>
        <p class="motto">${SITE.motto}</p>
        <div class="quotes" id="quotes">
          <div class="quote-line" id="quoteLine"></div>
          <div class="quote-line" style="text-align:center;margin-top:10px"><span class="caret"></span></div>
        </div>
        <div class="landing-actions">
          <button class="btn primary" id="enterBtn">进入档案库</button>
          <a class="btn ghost" href="#/about" id="aboutBtn">研究须知</a>
        </div>
        <p class="landing-foot">
          机密系统 · 未经授权禁止访问 · ${SITE.version}<br>
          本站为虚构创作，所有机构、病例与数据均不存在，请勿当真。
        </p>
      </div>`;
    typeQuotes();
    $('#enterBtn').addEventListener('click', enterApp);
    $('#aboutBtn').addEventListener('click', (e) => {
      e.preventDefault();
      enterApp('/about');
    });
  }

  function typeQuotes() {
    const target = $('#quoteLine');
    if (!target) return;
    let qi = 0;
    const type = (text, cb) => {
      let i = 0;
      target.textContent = '';
      const t = setInterval(() => {
        target.textContent = text.slice(0, i);
        i += 1;
        if (i > text.length) {
          clearInterval(t);
          setTimeout(cb, 2600);
        }
      }, 55 + Math.random() * 40);
    };
    const next = () => {
      qi = (qi + 1) % SITE.quotes.length;
      type(SITE.quotes[qi], next);
    };
    type(SITE.quotes[0], next);
  }

  function enterApp(path) {
    finishBoot();
    if (window.Auth && !Auth.current()) {
      try { sessionStorage.setItem('psyche.next', path || '/overview'); } catch (e) {}
      if (CLOUD_ONLY) { window.location.href = LOGIN_PAGE; return; }
      location.hash = '#/login';
      renderAuth('login');
      return;
    }
    const before = (window.Auth && Auth.current) ? Auth.current() : null;
    const beforeKey = before ? (before.level + ':' + before.role + ':' + before.name) : '';
    if (window.Auth && Auth.refreshProfile) {
      Auth.refreshProfile().then((u) => {
        updateUserChip();
        if (state.tasksBooted && window.PsycheTasks) PsycheTasks.refresh().catch(() => {});
        if (!u) return;
        if ((u.level + ':' + u.role + ':' + u.name) !== beforeKey) route();
      }).catch(() => {});
    }
    state.entered = true;
    setMode('app-mode');
    $('#app').classList.add('ready');
    if (path) location.hash = '#' + path;
    else if (!location.hash || location.hash === '#/' || location.hash === '#/about') location.hash = '#/overview';
    else route();
    afterEnter();
  }

  function afterEnter() {
    if (state._enteredOnce) return;
    state._enteredOnce = true;
    startTasksForUser();
    setTimeout(() => toast('你的访问已写入 B 区观测日志。', true), 5200);
    setTimeout(() => toast('提示：你可以按 ESC 关闭任何档案。'), 14000);
    scheduleWhisper();
    setInterval(glitchRandom, 17000);
    setInterval(() => {
      const el = $('#pollution');
      if (el) {
        const v = STATS.pollutionIndex + (Math.random() * 1.2 - 0.6);
        STATS.pollutionIndex = Math.round(v * 10) / 10;
        el.textContent = STATS.pollutionIndex.toFixed(1) + '%';
      }
    }, 9000);
  }

  /* ---------- 身份核验 ---------- */
  const AUTH_MODES = { '/login': 'login', '/register': 'register', '/forgot': 'forgot' };
  let captchaCode = '';

  function randomCode(len) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function drawCaptcha() {
    const cv = $('#captchaCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = 118, h = 42;
    cv.width = w * dpr;
    cv.height = h * dpr;
    ctx.scale(dpr, dpr);
    captchaCode = randomCode(4);
    ctx.fillStyle = '#050a07';
    ctx.fillRect(0, 0, w, h);
    // 噪点
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = 'rgba(70,224,122,' + (0.05 + Math.random() * 0.16) + ')';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
    }
    // 干扰线
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = 'rgba(70,224,122,' + (0.1 + Math.random() * 0.18) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
      ctx.stroke();
    }
    // 字符
    const chars = captchaCode.split('');
    chars.forEach((ch, i) => {
      ctx.save();
      const x = 14 + i * 25;
      const y = 27 + (Math.random() * 6 - 3);
      ctx.translate(x, y);
      ctx.rotate((Math.random() * 0.5 - 0.25));
      ctx.font = 'bold ' + (20 + Math.floor(Math.random() * 4)) + 'px "Courier New", monospace';
      ctx.fillStyle = 'rgba(143,240,176,' + (0.72 + Math.random() * 0.26) + ')';
      ctx.shadowColor = 'rgba(70,224,122,.6)';
      ctx.shadowBlur = 6;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
  }

  function authLayout(mode) {
    const isLogin = mode === 'login';
    const isRegister = mode === 'register';
    const title = isLogin ? '身份核验' : isRegister ? '登记观测员' : '凭证找回';
    const sub = isLogin ? 'IDENTITY VERIFICATION · 值班终端' : isRegister ? 'NEW OBSERVER REGISTRATION' : 'CREDENTIAL RECOVERY';
    const quote = SITE.quotes[Math.floor(Math.random() * SITE.quotes.length)];
    return `
      <div class="auth-left">
        <div class="auth-brand">
          <div class="emblem">${emblem(88)}</div>
          <h2>${SITE.name}</h2>
          <p class="en">${SITE.en} · ${SITE.code}</p>
          <div class="classified">${SITE.clearance}</div>
          <p class="lede">${SITE.desc}</p>
          <p class="quote-line">${quote}</p>
          <div class="auth-status">
            <div class="row"><i></i>系统状态<span>在线</span></div>
            <div class="row"><i></i>在册观测员<span>${window.Auth ? Auth.count() : '—'} 人</span></div>
            <div class="row"><i></i>当前班次<span>夜班 · B 区</span></div>
            <div class="row warn"><i></i>未登记会话<span>1</span></div>
            <div class="row"><i></i>数据同步<span>本地缓存</span></div>
          </div>
        </div>
      </div>
      <div class="auth-right">
        <div class="auth-card">
          <div class="auth-card-bar"><span class="dots"><i></i><i></i><i></i></span>PSYCHE-07 · SECURE ACCESS</div>
          <div class="auth-card-body">
            <h3 class="auth-title">${title}</h3>
            <p class="auth-sub">${sub}</p>
            <div class="auth-tabs">
              <a href="#/login" class="${isLogin ? 'active' : ''}">登录</a>
              <a href="#/register" class="${isRegister ? 'active' : ''}">注册</a>
              <a href="#/about" style="margin-left:auto;color:var(--dimmer)">研究须知</a>
            </div>
            <form id="authForm" novalidate>
              ${isRegister ? `
              <div class="field">
                <label for="afId">观测员编号 <span class="hint">3–16 位字母 / 数字 / - _</span></label>
                <input class="input" id="afId" name="id" autocomplete="username" placeholder="例如：07-DELTA" maxlength="16">
              </div>
              <div class="field">
                <label for="afName">显示名 <span class="hint">2–16 字</span></label>
                <input class="input" id="afName" name="name" autocomplete="nickname" placeholder="值班时显示的名字" maxlength="16">
              </div>` : `
              <div class="field">
                <label for="afId">观测员编号 <span class="hint">编号 / 邮箱</span></label>
                <input class="input" id="afId" name="id" autocomplete="username" placeholder="例如：07-DELTA" maxlength="64">
              </div>`}
              ${isLogin ? `
              <div class="field">
                <label for="afPwd">访问凭证 <span class="hint">区分大小写</span></label>
                <div class="pass-wrap">
                  <input class="input" id="afPwd" name="password" type="password" autocomplete="current-password" placeholder="••••••••">
                  <button class="pass-toggle" type="button" id="passToggle" aria-label="显示或隐藏密码">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>
                  </button>
                </div>
              </div>` : ''}
              ${isRegister ? `
              <div class="field">
                <label for="afPwd">设置凭证 <span class="hint">6–20 位</span></label>
                <div class="pass-wrap">
                  <input class="input" id="afPwd" name="password" type="password" autocomplete="new-password" placeholder="至少 6 位">
                  <button class="pass-toggle" type="button" id="passToggle" aria-label="显示或隐藏密码">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>
                  </button>
                </div>
              </div>
              <div class="field">
                <label for="afPwd2">确认凭证</label>
                <input class="input" id="afPwd2" name="password2" type="password" autocomplete="new-password" placeholder="再输入一次">
              </div>` : ''}
              ${mode !== 'forgot' ? `
              <div class="field">
                <label for="afCode">核验码 <span class="hint">点击图片可更换</span></label>
                <div class="captcha-row">
                  <input class="input" id="afCode" name="code" placeholder="输入右侧 4 位字符" maxlength="4" autocomplete="off" spellcheck="false">
                  <canvas id="captchaCanvas" width="118" height="42" title="点击更换核验码" role="img" aria-label="图形核验码，点击更换"></canvas>
                </div>
              </div>` : ''}
              ${isLogin ? `
              <label class="checkbox"><input type="checkbox" id="afRemember" checked> 在此终端保持登录</label>` : ''}
              ${isRegister ? `
              <label class="checkbox"><input type="checkbox" id="afAgree"> 我已阅读并同意《观测员守则》与《归档条例》</label>` : ''}
              <p class="form-error" id="authError" role="alert"></p>
              <button class="btn primary block" type="submit" id="authSubmit">${isLogin ? '核验并进入' : isRegister ? '提交登记' : '提交找回申请'}</button>
            </form>
            ${isLogin ? `
            <div class="auth-links">
              <a href="#/register">注册新观测员</a>
              <a href="#/forgot">忘记凭证？</a>
            </div>
            <div class="auth-hint">
              演示凭证：编号 <b>07-DELTA</b> ／ 凭证 <b>psyche07</b><br>
              也可以在「注册」里创建本地观测员，数据仅保存在这台设备。
            </div>` : isRegister ? `
            <div class="auth-links">
              <span>已登记过？<a href="#/login">去登录</a></span>
              <a href="#/forgot">凭证找回</a>
            </div>
            <div class="auth-hint">注册信息仅保存在这台设备的浏览器中，不会上传。接入云端数据库后由服务端校验。</div>` : `
            <div class="auth-links"><span>想起来了？<a href="#/login">返回登录</a></span></div>
            <div class="auth-hint">提交后，值班主管会在 24 小时内核准。演示模式下不会真的发送重置凭证。</div>`}
            <div class="auth-foot">
              连续 5 次核验失败将临时锁定访问。<br>
              <span class="warn">所有访问行为均写入观测日志。</span>
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderAuth(mode) {
    setMode('auth-mode');
    closeModal();
    const el = $('#auth');
    el.innerHTML = authLayout(mode);
    if (mode !== 'forgot') drawCaptcha();
    const cv = $('#captchaCanvas');
    if (cv) cv.addEventListener('click', drawCaptcha);
    const toggle = $('#passToggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        const inp = $('#afPwd');
        if (!inp) return;
        const isPwd = inp.type === 'password';
        inp.type = isPwd ? 'text' : 'password';
        toggle.style.color = isPwd ? 'var(--green)' : '';
      });
    }
    const form = $('#authForm');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (mode === 'login') doLogin();
        else if (mode === 'register') doRegister();
        else doForgot();
      });
    }
    const first = $('#afId');
    if (first) setTimeout(() => first.focus(), 120);
  }

  function authError(msg) {
    const el = $('#authError');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.remove('show');
    if (msg) { void el.offsetWidth; el.classList.add('show'); }
    if (msg) {
      const input = $('#afId');
      if (input) input.classList.add('err');
      setTimeout(() => { if (input) input.classList.remove('err'); }, 1200);
    }
  }

  function setLoading(loading) {
    const btn = $('#authSubmit');
    if (!btn) return;
    if (loading) {
      btn.dataset.label = btn.textContent;
      btn.disabled = true;
      btn.innerHTML = '核验中<span class="dots-loading">...</span>';
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
    }
  }

  function checkCaptcha() {
    const input = $('#afCode');
    if (!input) return true;
    const val = input.value.trim().toUpperCase();
    if (val !== captchaCode) {
      authError('核验码不正确，请重新输入。');
      drawCaptcha();
      input.value = '';
      return false;
    }
    return true;
  }

  function doLogin() {
    const id = ($('#afId') || {}).value.trim();
    const pwd = ($('#afPwd') || {}).value;
    const remember = ($('#afRemember') || {}).checked;
    if (!id) { authError('请输入观测员编号。'); return; }
    if (!pwd) { authError('请输入访问凭证。'); return; }
    if (!checkCaptcha()) return;
    authError('');
    setLoading(true);
    Auth.login(id, pwd, remember).then((user) => {
      onLoginSuccess(user);
    }).catch((err) => {
      setLoading(false);
      if (err && err.code === 'locked') {
        authError(`访问已临时锁定，请 ${err.seconds || 30} 秒后再试。`);
        return;
      }
      if (err && err.code === 'bad_credentials') {
        const n = err.attempts || 1;
        authError(`编号或凭证不正确。这是第 ${n} 次失败，已记录。`);
        if (n >= 3) showWhisper('第 ' + n + ' 次失败已写入观测日志。');
        drawCaptcha();
        return;
      }
      authError((err && err.message) || '核验失败，请稍后重试。');
      drawCaptcha();
    });
  }

  function doRegister() {
    const id = ($('#afId') || {}).value.trim();
    const name = ($('#afName') || {}).value.trim();
    const pwd = ($('#afPwd') || {}).value;
    const pwd2 = ($('#afPwd2') || {}).value;
    const agree = ($('#afAgree') || {}).checked;
    if (!/^[A-Za-z0-9_\-]{3,16}$/.test(id)) { authError('编号需为 3–16 位字母、数字、- 或 _。'); return; }
    if (name.length < 2) { authError('显示名至少 2 个字。'); return; }
    if (pwd.length < 6) { authError('凭证至少 6 位。'); return; }
    if (pwd !== pwd2) { authError('两次输入的凭证不一致。'); return; }
    if (!agree) { authError('请先勾选同意《观测员守则》。'); return; }
    if (!checkCaptcha()) return;
    authError('');
    setLoading(true);
    Auth.register({ id: id, name: name, password: pwd, remember: true }).then((user) => {
      onLoginSuccess(user, true);
    }).catch((err) => {
      setLoading(false);
      const map = {
        exists: '该编号已被登记。如果你就是本人，请直接登录。',
        bad_id: '编号格式不正确。',
        bad_name: '显示名长度需为 2–16 字。',
        bad_password: '凭证长度需为 6–20 位。'
      };
      authError((err && map[err.code]) || (err && err.message) || '登记失败，请稍后重试。');
      drawCaptcha();
    });
  }

  function doForgot() {
    const id = ($('#afId') || {}).value.trim();
    if (!id) { authError('请输入需要找回的观测员编号。'); return; }
    const btn = $('#authSubmit');
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提交中...';
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = original;
      authError('');
      const card = $('.auth-card-body');
      if (card) {
        card.insertAdjacentHTML('beforeend', `<div class="auth-hint" style="margin-top:14px;border-style:solid;border-color:rgba(70,224,122,.3)">
          申请已提交：<b>${esc(id)}</b><br>值班主管将在 24 小时内核准。演示模式不会真的发送重置凭证。
        </div>`);
      }
    }, 900);
  }

  function onLoginSuccess(user, isNew) {
    const next = (function () {
      try { return sessionStorage.getItem('psyche.next'); } catch (e) { return null; }
    })();
    try { sessionStorage.removeItem('psyche.next'); } catch (e) {}
    const box = $('#authTransition');
    box.innerHTML = `
      <div class="t-title">身份核验通过</div>
      <div class="t-line">&gt; 读取值班档案 <b>OK</b></div>
      <div class="t-line">&gt; 权限等级 <b>Lv.${user.level || 1}</b></div>
      <div class="t-line">&gt; 欢迎回来，<b>${esc(user.name || user.id)}</b></div>`;
    box.classList.add('show');
    setTimeout(() => {
      box.classList.remove('show');
      setMode('app-mode');
      $('#app').classList.add('ready');
      updateUserChip();
      const target = next || '/overview';
      location.hash = '#' + target;
      route();
      afterEnter();
      startTasksForUser();
      toast(isNew ? '登记完成。你的档案已建立。' : '欢迎回来，' + (user.name || user.id));
    }, 1500);
  }

  /* ---------- 路由 ---------- */
  function currentPath() {
    const h = location.hash.replace(/^#/, '');
    return h || '/';
  }

  function clearLogTimer() {
    if (state.logTimer) {
      clearInterval(state.logTimer);
      state.logTimer = null;
    }
  }

  function route() {
    const raw = currentPath();

    if (AUTH_MODES[raw] && CLOUD_ONLY) {
      window.location.href = LOGIN_PAGE;
      return;
    }

    if (AUTH_MODES[raw]) {
      if (window.Auth && Auth.current() && raw === '/login') {
        location.replace('#/overview');
        return;
      }
      renderAuth(AUTH_MODES[raw]);
      return;
    }

    if (raw === '/' || raw === '') {
      if (state.entered) { enterApp('/overview'); return; }
      setMode('landing-mode');
      return;
    }

    /* 公共频道允许访客只读；其他页面仍需要登录 */
    if (raw !== '/chat' && window.Auth && !Auth.current()) {
      try { sessionStorage.setItem('psyche.next', raw); } catch (e) {}
      if (CLOUD_ONLY) { window.location.href = LOGIN_PAGE; return; }
      location.replace('#/login');
      renderAuth('login');
      return;
    }

    const m = raw.match(/^\/cases\/(.+)$/);
    const path = m ? '/cases' : raw;
    const view = VIEWS[path] || VIEWS['/overview'];
    state.entered = true;
    setMode('app-mode');
    $('#app').classList.add('ready');
    $$('#nav a, #mobileNav a').forEach((a) => a.classList.toggle('active', a.dataset.path === path));
    const crumb = $('#crumb');
    if (crumb) crumb.textContent = `${SITE.code} / ${(NAILS.find((n) => n.path === path) || {}).label || '总览态势'}`;
    const box = $('#view');
    if (!box) return;
    clearLogTimer();
    if (state.chatUnsub) { state.chatUnsub(); state.chatUnsub = null; }
    if (state.chatTimer) { clearTimeout(state.chatTimer); state.chatTimer = null; }
    if (state.chatPoll) { clearInterval(state.chatPoll); state.chatPoll = null; }
    box.innerHTML = view.html();
    box.scrollTop = 0;
    $('#main').scrollTop = 0;
    view.mount && view.mount(box);
    if (m) openCase(decodeURIComponent(m[1]));
    if (window.Auth && Auth.current() && !state.tasksBooted) startTasksForUser();
    if (!state._enteredOnce) afterEnter();
  }

  /* ---------- 视图：总览 ---------- */
  const VIEWS = {
    '/overview': {
      html() {
        const stats = [
          { k: '在册病例 / REGISTERED', v: STATS.registered, d: '本月新增 <span class="up">+23</span>', cls: '' },
          { k: '活跃异常 / ACTIVE', v: STATS.active, d: '较昨日 <span class="up">+4</span>', cls: '' },
          { k: '失联档案 / MISSING', v: STATS.missing, d: '72 小时内 <span class="up">+1</span>', cls: 'danger' },
          { k: '全球污染指数 / INDEX', v: STATS.pollutionIndex + '%', d: '华东区 <span class="up">78</span> · 极危', cls: '' }
        ];
        const latest = CASES.slice(0, 6);
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 总览态势 <span class="bracket">]</span></h2>
            <p>GLOBAL ANOMALOUS COGNITION OVERVIEW · LIVE FEED</p>
          </div>
          <div class="duty-strip">
            <div class="duty-strip-info">
              <span class="k">DUTY CHECK-IN · 值班签到</span>
              <b id="checkinStreak">连续 0 天 · 今日未签到</b>
              <div class="duty-exp">
                <span class="duty-lv" id="dutyLevel">Lv.1</span>
                <div class="bar"><i id="dutyExpBar" style="width:0%"></i></div>
                <span class="duty-exp-text" id="dutyExpText">读取经验中…</span>
              </div>
            </div>
            <div class="duty-strip-actions">
              <a class="btn tiny ghost" href="#/tasks">任务中心</a>
              <button class="btn tiny" id="checkinBtn" type="button">值班签到</button>
            </div>
          </div>
          <div class="stat-grid">
            ${stats.map((s) => `
              <div class="stat ${s.cls}">
                <div class="k">${s.k}</div>
                <div class="v" data-count="${typeof s.v === 'number' ? s.v : ''}">${typeof s.v === 'number' ? '0' : s.v}</div>
                <div class="d">${s.d}</div>
              </div>`).join('')}
          </div>
          <div class="grid-2">
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">区域污染态势</span>
                <span class="panel-sub">${BRIEFING.date} 21:00 更新</span>
              </div>
              ${REGIONS.map((r) => `
                <div class="region-row">
                  <div class="region-top">
                    <span class="region-name">${r.name}<span class="n">${r.cases} 例</span></span>
                    <span class="region-index"><b>${r.index}</b> / 100</span>
                  </div>
                  <div class="bar ${r.level}"><i data-w="${r.index}"></i></div>
                  <div class="region-note">${r.note}</div>
                </div>`).join('')}
            </div>
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">值班终端</span>
                <span class="panel-sub">B 区 · 夜班</span>
              </div>
              <div class="shift-meta">
                <div class="cell"><span>当前值班</span><b>${SHIFT.officer}</b></div>
                <div class="cell"><span>连续值守</span><b>${STATS.shiftDays} 天</b></div>
                <div class="cell"><span>本班时长</span><b>${STATS.watchHours} h</b></div>
                <div class="cell"><span>床位核对</span><b>7 / 8</b></div>
              </div>
              <div class="terminal">
                <div class="terminal-bar"><span class="dots"><i></i><i></i><i></i></span>PSYCHE-07 · 实时日志</div>
                <div class="terminal-body" id="miniLog">
                  ${LOGS.slice(0, 9).map((l) => `
                    <div class="line ${l.level}">
                      <span class="t">${l.t}</span><span class="tg">[${l.tag}]</span>
                      <span class="msg">${esc(l.text)}</span>
                    </div>`).join('')}
                </div>
              </div>
            </div>
          </div>
          <div class="grid-2 reverse">
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">每日简报</span>
                <span class="panel-sub">${BRIEFING.title}</span>
              </div>
              <ul class="duty-list">
                ${BRIEFING.items.map((t) => `<li>${t}</li>`).join('')}
              </ul>
            </div>
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">最新档案事件</span>
                <a class="panel-sub" href="#/cases">查看全部 →</a>
              </div>
              <table>
                <thead><tr><th>编号</th><th>代号</th><th>等级</th><th>状态</th></tr></thead>
                <tbody>
                  ${latest.map((c) => `
                    <tr data-case="${c.code}">
                      <td class="td-code">${c.code}</td>
                      <td class="td-name">${esc(c.alias)}<span class="sub">${c.gender}${c.age ? ' · ' + c.age + ' 岁' : ''} · ${esc(c.station.split('·').pop().trim())}</span></td>
                      <td><span class="tag ${levelMeta(c.level).color}">Lv.${c.level} ${levelMeta(c.level).label}</span></td>
                      <td><span class="tag dim">${c.status}</span></td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>`;
      },
      mount(root) {
        initCheckin(root);
        $$('[data-count]', root).forEach((el) => {
          const to = Number(el.dataset.count);
          if (!to) return;
          const t0 = performance.now();
          const dur = 900;
          const tick = (t) => {
            const p = Math.min(1, (t - t0) / dur);
            const eased = 1 - Math.pow(1 - p, 3);
            el.textContent = Math.round(to * eased).toLocaleString('en-US');
            if (p < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        setTimeout(() => $$('.bar i', root).forEach((i) => { i.style.width = i.dataset.w + '%'; }), 80);
        $$('[data-case]', root).forEach((tr) => tr.addEventListener('click', () => openCase(tr.dataset.case)));
        const mini = $('#miniLog');
        if (mini) mini.scrollTop = 0;
      }
    },

    /* ---------- 视图：任务成长 ---------- */
    '/tasks': {
      html() {
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 任务成长 <span class="bracket">]</span></h2>
            <p>DUTY MISSIONS · OBSERVATION EXP · LEVEL UP</p>
          </div>
          <div class="panel task-hero" id="taskHero"></div>
          <div class="panel task-board">
            <div class="panel-head">
              <span class="panel-title">每日任务</span>
              <span class="panel-sub" id="taskMode">同步中…</span>
            </div>
            <div class="task-list" id="taskList"></div>
          </div>
          <p class="task-foot">任务奖励每日 0 点刷新；每 100 经验提升 1 级，等级只升不降。管理员手工设定的高等级不会被任务折算覆盖。若云端尚未安装任务函数，进度会暂存在本机浏览器，安装后重新从云端累计。</p>`;
      },
      mount() {
        ensureTasks();
        renderTasksView();
      }
    },

    /* ---------- 视图：病例档案 ---------- */
    '/cases': {
      html() {
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 病例档案 <span class="bracket">]</span></h2>
            <p>CLINICAL CASE ARCHIVE · ${CASES.length} RECORDS ONLINE</p>
          </div>
          <div class="filters">
            <div class="search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input id="caseSearch" placeholder="搜索代号 / 编号 / 症状关键词..." value="${esc(state.caseQuery)}" autocomplete="off">
            </div>
            <select id="caseLevel">
              <option value="all">全部等级</option>
              ${Object.keys(LEVELS).map((lv) => `<option value="${lv}" ${state.caseLevel === lv ? 'selected' : ''}>Lv.${lv} ${LEVELS[lv].label}</option>`).join('')}
            </select>
            <select id="caseStatus">
              <option value="all">全部状态</option>
              ${[...new Set(CASES.map((c) => c.status))].map((s) => `<option value="${s}" ${state.caseStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            <span class="count" id="caseCount"></span>
          </div>
          <div class="case-grid" id="caseGrid"></div>`;
      },
      mount(root) {
        const renderList = () => {
          const q = state.caseQuery.trim().toLowerCase();
          const list = CASES.filter((c) => {
            if (state.caseLevel !== 'all' && String(c.level) !== state.caseLevel) return false;
            if (state.caseStatus !== 'all' && c.status !== state.caseStatus) return false;
            if (!q) return true;
            return [c.code, c.alias, c.summary, c.station, ...(c.tags || []), ...(c.symptom || [])].join(' ').toLowerCase().includes(q);
          });
          const grid = $('#caseGrid');
          $('#caseCount').textContent = `${list.length} / ${CASES.length} 条记录`;
          if (!list.length) {
            grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1">没有符合条件的档案。有些档案，找不到才是正常的。</div>';
            return;
          }
          grid.innerHTML = list.map((c) => `
            <article class="case-card lv${c.level}" data-case="${c.code}" tabindex="0" role="button" aria-label="打开 ${c.code} ${esc(c.alias)}">
              <header>
                <span class="code">${c.code}</span>
                <span class="tag ${levelMeta(c.level).color}">Lv.${c.level} ${levelMeta(c.level).label}</span>
              </header>
              <h3>${esc(c.alias)}<small>${c.gender}${c.age ? ' / ' + c.age : ''}</small></h3>
              <p class="sum">${esc(c.summary)}</p>
              <footer>
                <span class="tags">${(c.tags || []).slice(0, 2).map((t) => `<span class="tag dim">${t}</span>`).join('')}</span>
                <span class="st">${c.status}</span>
              </footer>
            </article>`).join('');
          $$('[data-case]', grid).forEach((card) => {
            card.addEventListener('click', () => openCase(card.dataset.case));
            card.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCase(card.dataset.case); }
            });
          });
        };
        const search = $('#caseSearch');
        search.addEventListener('input', () => { state.caseQuery = search.value; renderList(); });
        $('#caseLevel').addEventListener('change', (e) => { state.caseLevel = e.target.value; renderList(); });
        $('#caseStatus').addEventListener('change', (e) => { state.caseStatus = e.target.value; renderList(); });
        renderList();
      }
    },

    /* ---------- 视图：症状图谱 ---------- */
    '/spectrum': {
      html() {
        const byLevel = {};
        CASES.forEach((c) => { byLevel[c.level] = (byLevel[c.level] || 0) + 1; });
        const total = CASES.length;
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 症状图谱 <span class="bracket">]</span></h2>
            <p>SYMPTOM SPECTRUM · ANONYMIZED AGGREGATE</p>
          </div>
          <div class="radar-wrap">
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">五维认知偏移</span>
                <span class="panel-sub">n = ${total}</span>
              </div>
              <div class="radar-box">${radarSvg()}</div>
            </div>
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">主要症状分布</span>
                <span class="panel-sub">按报告率</span>
              </div>
              <div class="symptom-list">
                ${SYMPTOMS.map((s) => `
                  <div class="symptom-item">
                    <div class="row"><span>${s.name}</span><b>${s.value}%</b></div>
                    <div class="bar"><i data-w="${s.value}"></i></div>
                  </div>`).join('')}
              </div>
            </div>
          </div>
          <div class="grid-2" style="margin-top:14px">
            <div class="panel">
              <div class="panel-head">
                <span class="panel-title">档案分级构成</span>
                <span class="panel-sub">Lv.1 – Lv.5</span>
              </div>
              <div class="dist">
                ${[1, 2, 3, 4, 5].map((lv) => {
                  const n = byLevel[lv] || 0;
                  const colors = { 1: '#2b8a4c', 2: '#46e07a', 3: '#ffc85c', 4: '#ff9d4d', 5: '#ff5b5b' };
                  return n ? `<i style="width:${(n / total) * 100}%;background:${colors[lv]}"></i>` : '';
                }).join('')}
              </div>
              <div class="legend">
                ${[1, 2, 3, 4, 5].map((lv) => {
                  const colors = { 1: '#2b8a4c', 2: '#46e07a', 3: '#ffc85c', 4: '#ff9d4d', 5: '#ff5b5b' };
                  return `<span><i style="background:${colors[lv]}"></i>Lv.${lv} ${LEVELS[lv].label} · ${byLevel[lv] || 0}</span>`;
                }).join('')}
              </div>
            </div>
            <div class="panel">
              <div class="panel-head"><span class="panel-title">观测说明</span></div>
              <p style="font-size:12px;color:var(--dim);line-height:1.95">
                本图谱为全部在册病例的匿名汇总，不指向任何个体。偏移值越高，代表该维度偏离「清醒基线」越远。
              </p>
              <p style="font-size:12px;color:var(--dim);line-height:1.95;margin-top:10px">
                注意：知觉维度的持续升高，与观测员自身的暴露时长呈正相关。建议每值守 4 小时复核一次自身基线。
              </p>
            </div>
          </div>`;
      },
      mount(root) {
        setTimeout(() => $$('.bar i', root).forEach((i) => { i.style.width = i.dataset.w + '%'; }), 100);
      }
    },

    /* ---------- 视图：观测日志 ---------- */
    '/logs': {
      html() {
        state.logs = LOGS.slice();
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 观测日志 <span class="bracket">]</span></h2>
            <p>OBSERVATION LOG · B-SECTOR · LIVE</p>
          </div>
          <div class="log-toolbar">
            ${[['all', '全部'], ['警报', '警报'], ['观测', '观测'], ['系统', '系统']].map(([k, label]) => `<button class="chip ${state.logFilter === k ? 'on' : ''}" data-filter="${k}">${label}</button>`).join('')}
            <span class="live" style="margin-left:auto"><i></i>LIVE</span>
            <span class="panel-sub">自动滚动 · 仅保留本班记录</span>
          </div>
          <div class="log-feed" id="logFeed"></div>`;
      },
      mount(root) {
        const feed = $('#logFeed');
        const draw = () => {
          const list = state.logFilter === 'all' ? state.logs : state.logs.filter((l) => l.tag === state.logFilter);
          feed.innerHTML = list.map((l) => `
            <div class="row ${l.level}">
              <span class="t">${l.t}</span>
              <span class="tag ${l.level === 'warn' ? 'amber' : l.level === 'err' ? 'red' : 'dim'}">${l.tag}</span>
              <span class="msg">${esc(l.text)}</span>
            </div>`).join('');
          feed.scrollTop = feed.scrollHeight;
        };
        draw();
        $$('.chip[data-filter]', root).forEach((chip) => chip.addEventListener('click', () => {
          state.logFilter = chip.dataset.filter;
          $$('.chip[data-filter]', root).forEach((c) => c.classList.toggle('on', c === chip));
          draw();
        }));
        const extra = [
          { tag: '系统', level: 'dim', text: '整点自检：B 区监控画面正常。走廊无人。' },
          { tag: '警报', level: 'warn', text: 'B 区床位计数 8 / 7，差异已自动忽略。' },
          { tag: '观测', level: 'dim', text: 'CASE-008 病历自动新增 1 行：「他在看这份日志。」' },
          { tag: '系统', level: 'dim', text: '档案室门禁：内部开启 1 次。操作者：无。' },
          { tag: '观测', level: 'dim', text: '值班室镜面反射延迟 2.7 秒。已覆盖。' },
          { tag: '警报', level: 'err', text: '检测到未登记的阅读行为。来源：本机。' },
          { tag: '观测', level: 'dim', text: 'CASE-007 询问：「你昨晚睡了吗？」请勿回答。' },
          { tag: '系统', level: 'dim', text: '台账同步完成。当前阅读人数：1。' }
        ];
        let k = 0;
        state.logTimer = setInterval(() => {
          const d = now();
          const item = extra[k % extra.length];
          k += 1;
          state.logs.push({ t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, tag: item.tag, level: item.level, text: item.text });
          if (state.logs.length > 260) state.logs.shift();
          const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
          draw();
          if (!atBottom) feed.scrollTop = feed.scrollTop;
        }, 4200);
      }
    },


    /* ---------- 视图：症状自测 ---------- */
    '/self-test': {
      html() {
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 症状自测 <span class="bracket">]</span></h2>
            <p>SELF-ASSESSMENT · ${QUIZ.questions.length} ITEMS · 不构成医学诊断</p>
          </div>
          <div class="panel quiz-panel" id="quizPanel"></div>
          <div class="panel quiz-side">
            <div class="panel-head"><span class="panel-title">自测说明</span></div>
            <p class="quiz-note">${QUIZ.disclaimer}</p>
            <p class="quiz-note">测试结果只保存在这台设备的浏览器中，不会上传。值班期间的自测记录仅用于观察偏移趋势。</p>
          </div>`;
      },
      mount(root) {
        quizState = { step: 0, scores: [] };
        renderQuiz(root);
      }
    },

    /* ---------- 视图：内网通讯 ---------- */
    '/chat': {
      html() {
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 通讯频道 <span class="bracket">]</span></h2>
            <p>PUBLIC CHANNEL &amp; PRIVATE MESSAGES · 云端实时同步</p>
          </div>
          <div class="comms">
            <aside class="comms-side panel">
              <div class="comms-label">频道 / CHANNEL</div>
              <button class="comms-channel active" id="chanPublic" type="button"><span class="led"></span># 公共频道</button>
              <div class="comms-label" style="margin-top:16px">成员 / MEMBERS · <span id="memberCount">—</span></div>
              <div class="member-list" id="memberList"><div class="member-empty">读取成员中…</div></div>
              <div class="comms-admin" id="commsAdmin" hidden>
                <div class="comms-label" style="margin-top:16px">管理 / MODERATION</div>
                <p class="comms-note" id="modHint"></p>
                <button class="comms-channel admin-act" type="button" id="btnRefreshMembers">刷新成员</button>
                <button class="comms-channel admin-act danger" type="button" id="btnClearChannel">清空公共频道</button>
                <p class="comms-note">消息悬停后点右侧 ✕ 可删除；点成员进私聊后右上角可禁言。</p>
              </div>
            </aside>
            <section class="comms-main panel">
              <div class="chat-head">
                <div class="chat-title" id="chatTitle"><span class="led"></span># 公共频道</div>
                <div class="chat-meta">
                  <span id="modBar" class="chat-mod"></span>
                  <span id="chatMode" class="tag dim">连接中…</span>
                  <span id="chatCount" class="panel-sub"></span>
                </div>
              </div>
              <div class="chat-feed" id="chatFeed"></div>
              <form class="chat-form" id="chatForm">
                <input class="input" id="chatText" placeholder="输入消息…" maxlength="300" autocomplete="off" aria-label="消息内容">
                <button class="btn primary" type="submit" id="chatSend">发送</button>
              </form>
            </section>
          </div>`;
      },
      mount(root) {
        initChat(root);
      }
    },
    /* ---------- 视图：管理员核验 ---------- */
    '/admin': {
      html() {
        const on = isAdmin();
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 管理员核验 <span class="bracket">]</span></h2>
            <p>ADMINISTRATOR OVERRIDE · API KEY REQUIRED</p>
          </div>
          <div class="panel admin-panel">
            <p class="admin-note">仅限授权管理员。输入 API KEY 后，等级限制、封存附录与档案密级将全部解除。解锁状态只保存在本浏览器。</p>
            <div class="admin-status ${on ? 'on' : ''}"><span class="led"></span>${on ? '管理员模式已启用 · 全部限制解除' : '当前为普通观测员'}</div>
            <form id="adminForm" class="admin-form">
              <input class="input" id="adminKey" placeholder="输入管理员 API KEY" autocomplete="off" spellcheck="false">
              <button class="btn primary" type="submit">核验</button>
            </form>
            <p class="form-error" id="adminError" role="alert"></p>
            ${on ? '<button class="btn ghost small" type="button" id="adminExit">退出管理员模式</button>' : ''}
            <div class="admin-hint">账号等级来自数据库 <code>profiles.level</code>（1–100）。管理员模式可以越过等级与密级，但登录身份必须有效。</div>
          </div>`;
      },
      mount(root) {
        const form = $('#adminForm');
        if (form) {
          form.addEventListener('submit', (e) => {
            e.preventDefault();
            const key = (($('#adminKey') || {}).value || '').trim();
            const err = $('#adminError');
            const btn = form.querySelector('button[type="submit"], button');
            if (err) err.textContent = '';
            if (!checkAdminKey(key)) {
              if (err) err.textContent = 'API KEY 无效。本次尝试已记录。';
              if (btn) btn.disabled = false;
              return;
            }
            try { localStorage.setItem(ADMIN_STORE, '1'); } catch (e) {}
            if (btn) btn.disabled = false;
            updateUserChip();
            toast('管理员模式已启用 · 全部限制解除', true);
            location.hash = '#/overview';
          });
        }
        const exit = $('#adminExit');
        if (exit) {
          exit.addEventListener('click', () => {
            try { localStorage.removeItem(ADMIN_STORE); } catch (e) {}
            updateUserChip();
            toast('已退出管理员模式。');
            location.hash = '#/overview';
          });
        }
      }
    },
    /* ---------- 视图：研究须知 ---------- */
    '/about': {
      html() {
        return `
          <div class="page-head">
            <h2><span class="bracket">[</span> 研究须知 <span class="bracket">]</span></h2>
            <p>BUREAU PROTOCOL · DISCLOSURE</p>
          </div>
          <div class="grid-2">
            <div class="panel">
              <div class="panel-head"><span class="panel-title">机构简介</span><span class="panel-sub">EST. 1977</span></div>
              <div class="about-block">
                ${ABOUT.intro.map((p) => `<p>${p}</p>`).join('')}
              </div>
            </div>
            <div class="panel">
              <div class="panel-head"><span class="panel-title">值班守则</span></div>
              <ul class="duty-list">
                ${SHIFT.duties.map((d) => `<li>${d}</li>`).join('')}
              </ul>
              <div class="note-box" style="margin-top:14px">
                以上守则来自 B 区交接记录。第 4 条在最近 7 次交接中，被不同值班员重复抄写了 7 次。
                <span class="who">— 摘自《B 区夜间值守手册》</span>
              </div>
            </div>
          </div>
          <div class="grid-2" style="margin-top:14px">
            <div class="panel">
              <div class="panel-head"><span class="panel-title">免责与伦理声明</span></div>
              <div class="about-block ethics">
                ${ABOUT.ethics.map((p) => `<p>${p}</p>`).join('')}
              </div>
            </div>
            <div class="panel">
              <div class="panel-head"><span class="panel-title">如需帮助</span><span class="panel-sub">真实世界 · 全天候</span></div>
              <p style="font-size:12px;color:var(--dim);line-height:1.9;margin-bottom:12px">
                如果你或身边的人正经历持续的情绪低落、失眠、幻觉或强烈的失控感，那不是「异常档案」，是可以被帮助的困难。请联系：
              </p>
              <div class="hotlines">
                ${ABOUT.hotlines.map(([n, tel]) => `<div class="hotline"><span>${n}</span><b>${tel}</b></div>`).join('')}
              </div>
              <p style="font-family:var(--mono);font-size:9px;color:var(--dimmer);margin-top:12px;letter-spacing:.1em">
                本页信息真实有效。其余页面的内容均为虚构。
              </p>
            </div>
          </div>
          <div class="panel" style="margin-top:14px">
            <div class="panel-head"><span class="panel-title">版本信息</span></div>
            <div class="shift-meta">
              <div class="cell"><span>站点版本</span><b>${SITE.version}</b></div>
              <div class="cell"><span>构建日期</span><b>${SITE.build}</b></div>
              <div class="cell"><span>档案总数</span><b>${STATS.registered.toLocaleString('en-US')}</b></div>
              <div class="cell"><span>观测站</span><b>${STATS.stations} 座</b></div>
            </div>
          </div>`;
      }
    }
  };

  /* ---------- 雷达图 ---------- */
  function radarSvg() {
    const cx = 200, cy = 185, R = 120;
    const n = SPECTRUM.length;
    const angle = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, r) => [cx + Math.cos(angle(i)) * r, cy + Math.sin(angle(i)) * r];
    const rings = [0.25, 0.5, 0.75, 1];
    const poly = (r) => SPECTRUM.map((_, i) => pt(i, r).map((v) => v.toFixed(1)).join(',')).join(' ');
    const dataPoly = SPECTRUM.map((s, i) => pt(i, (R * s.value) / 100).map((v) => v.toFixed(1)).join(',')).join(' ');
    return `
<svg viewBox="0 0 400 380" role="img" aria-label="五维认知偏移雷达图">
  <defs>
    <radialGradient id="rg" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="rgba(70,224,122,.28)"/>
      <stop offset="100%" stop-color="rgba(70,224,122,.05)"/>
    </radialGradient>
  </defs>
  ${rings.map((r) => `<polygon points="${poly(R * r)}" fill="none" stroke="rgba(70,224,122,.14)" stroke-width="1"/>`).join('')}
  ${SPECTRUM.map((_, i) => {
    const [x, y] = pt(i, R);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(70,224,122,.12)" stroke-width="1"/>`;
  }).join('')}
  <polygon points="${dataPoly}" fill="url(#rg)" stroke="rgba(70,224,122,.9)" stroke-width="1.6" style="filter:drop-shadow(0 0 8px rgba(70,224,122,.35))"/>
  ${SPECTRUM.map((s, i) => {
    const [x, y] = pt(i, (R * s.value) / 100);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="#46e07a"/>`;
  }).join('')}
  ${SPECTRUM.map((s, i) => {
    const [x, y] = pt(i, R + 34);
    return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="11" fill="#8fa397">${s.axis} ${s.value}</text>`;
  }).join('')}
  <circle cx="${cx}" cy="${cy}" r="2.5" fill="#46e07a"/>
  <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-family="monospace" font-size="8" letter-spacing="2" fill="#4b5a50">BASELINE</text>
</svg>`;
  }


  /* ============================================================
     互动：值班签到 / 症状自测 / 内网通讯
     ============================================================ */
  let quizState = { step: 0, scores: [] };

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function yesterdayKey() {
    const d = new Date(Date.now() - 86400000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function checkinInfo() {
    try { return JSON.parse(localStorage.getItem('psyche.checkin.v1') || 'null'); } catch (e) { return null; }
  }
  function saveCheckin(info) {
    try { localStorage.setItem('psyche.checkin.v1', JSON.stringify(info)); } catch (e) {}
  }

  /* ---------- 任务成长 / 观测经验 / 等级 ---------- */
  function ensureTasks() {
    const T = window.PsycheTasks;
    if (!T) return null;
    if (!state.tasksBound) {
      state.tasksBound = true;
      T.subscribe((evt) => {
        updateUserChip();
        if (evt.type === 'reward') onTaskReward(evt);
        if (evt.type === 'reward' || evt.type === 'change') {
          renderCheckin();
          renderDutyExp();
          if (currentPath() === '/tasks') renderTasksView();
        }
      });
    }
    return T;
  }

  function taskLabel(action) {
    const list = window.PsycheTasks ? PsycheTasks.tasks() : [];
    const hit = list.find((x) => x.key === action);
    return hit ? hit.label : action;
  }

  function onTaskReward(evt) {
    if (!evt || evt.reason) return;
    const label = taskLabel(evt.action);
    if (evt.limit) { toast(`今日「${label}」已达上限，明天再来。`); return; }
    if (evt.duplicate) {
      if (evt.action === 'signin') toast('今日已签到，明日再来。');
      return;
    }
    if (!(evt.gained > 0)) return;
    if (evt.upgraded) {
      toast(`等级提升！Lv.${evt.prevLevel} → Lv.${evt.level} · ${label} +${evt.gained} 经验`);
      showWhisper(`权限等级已提升至 Lv.${evt.level}。`);
      return;
    }
    if (evt.action === 'signin') {
      toast(`签到成功 · 连续 ${evt.streak || 1} 天 · 经验 +${evt.gained}`);
    } else if (evt.action === 'login') {
      toast(`每日登录 · 经验 +${evt.gained}`);
    } else {
      toast(`任务完成 · ${label} +${evt.gained} 经验`);
    }
  }

  function startTasksForUser() {
    const T = ensureTasks();
    if (!T || !window.Auth || !Auth.current()) return Promise.resolve(null);
    if (!state.tasksBooted) {
      state.tasksBooted = true;
      T.refresh().then(() => {
        if (!state.loginRecorded && Auth.current()) {
          state.loginRecorded = true;
          return T.record('login', '');
        }
      }).catch(() => { state.tasksBooted = false; });
    }
    return Promise.resolve(T.state());
  }

  function taskRecord(action, ref) {
    if (!window.PsycheTasks || !window.Auth || !Auth.current()) return;
    try { PsycheTasks.record(action, ref).catch(() => {}); } catch (e) {}
  }

  function taskDone(T, t) {
    return T.todayCount(t.key) >= (t.daily || 1);
  }

  function renderDutyExp() {
    const lvEl = $('#dutyLevel');
    const bar = $('#dutyExpBar');
    const txt = $('#dutyExpText');
    if (!lvEl && !bar && !txt) return;
    const T = window.PsycheTasks;
    const owner = isAdmin();
    const st = T ? T.state() : { exp: 0, loaded: false };
    const p = T ? T.progress() : { level: userLevel(), pct: 0, remaining: 100, next: userLevel() < 100 ? userLevel() + 1 : null };
    const lv = owner ? 100 : (T && st.loaded ? p.level : userLevel());
    if (lvEl) lvEl.textContent = 'Lv.' + lv + (owner ? ' · 管理员' : '');
    if (bar) bar.style.width = (owner ? 100 : p.pct) + '%';
    if (txt) {
      if (owner) txt.textContent = `管理员权限 · 累计 ${st.exp || 0} EXP`;
      else if (!T || !st.loaded) txt.textContent = '读取经验中…';
      else if (lv >= 100) txt.textContent = `满级 · 累计 ${st.exp || 0} EXP`;
      else txt.textContent = `累计 ${st.exp || 0} EXP · 距 Lv.${p.next} 还需 ${p.remaining} EXP`;
    }
  }

  function renderCheckin() {
    const label = $('#checkinStreak');
    const btn = $('#checkinBtn');
    if (!label || !btn) return;
    const T = window.PsycheTasks;
    const info = checkinInfo();
    const today = todayKey();
    let done = !!(info && info.last === today);
    if (T && T.state().loaded) done = done || T.todayCount('signin') > 0;
    let streak = (info && info.streak) || 0;
    if (done && (!info || info.last !== today)) {
      streak = Math.max(1, streak);
      saveCheckin({ last: today, streak: streak, total: (info && info.total) || 1 });
    }
    label.textContent = `连续 ${streak} 天 · ${done ? '今日已签到' : '今日未签到'}`;
    btn.textContent = done ? '今日已签到' : '值班签到';
    btn.disabled = done;
  }

  function doSignin(btnArg) {
    const T = ensureTasks();
    if (!T) return;
    if (!window.Auth || !Auth.current()) { toast('请先登录后再签到。'); return; }
    const btn = btnArg || $('#checkinBtn');
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.textContent = '签到中…'; }
    T.record('signin', '').then((res) => {
      if (res && res.ok && res.gained > 0) {
        const info = checkinInfo() || { total: 0 };
        saveCheckin({ last: todayKey(), streak: res.streak || 1, total: (info.total || 0) + 1 });
        showWhisper('签到记录已写入值班日志。');
      } else if (res && res.ok) {
        const info = checkinInfo() || { streak: 1, total: 0 };
        saveCheckin({ last: todayKey(), streak: res.streak || info.streak || 1, total: info.total || 1 });
      } else if (!res || !res.ok) {
        if (res && res.reason === 'login_required') toast('登录状态已失效，请重新登录。', true);
        else if (res && res.reason === 'network') toast('签到失败：网络不可用，请稍后重试。', true);
        else toast('签到失败，请稍后重试。', true);
      }
      renderCheckin();
      renderDutyExp();
      if (currentPath() === '/tasks') renderTasksView();
    }).catch(() => {
      toast('签到失败，请稍后重试。', true);
      renderCheckin();
      renderDutyExp();
    });
  }

  function initCheckin() {
    renderCheckin();
    renderDutyExp();
    const btn = $('#checkinBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (window.PsycheTasks) { doSignin(btn); return; }
      /* 兼容旧缓存：任务模块未加载时退回本地签到 */
      const info = checkinInfo();
      const today = todayKey();
      if (info && info.last === today) {
        toast('今日已签到，明日再来。');
        return;
      }
      const streak = info && info.last === yesterdayKey() ? (info.streak || 0) + 1 : 1;
      saveCheckin({ last: today, streak: streak, total: ((info && info.total) || 0) + 1 });
      renderCheckin();
      toast(`签到成功 · 连续 ${streak} 天 · 观测积分 +${10 + streak * 2}`);
      showWhisper('签到记录已写入值班日志。');
    });
  }

  function renderTasksView() {
    const hero = $('#taskHero');
    const list = $('#taskList');
    if (!hero || !list) return;
    const T = window.PsycheTasks;
    if (!T) {
      hero.innerHTML = '<div class="empty-state">任务模块未加载，请按 Ctrl+F5 强制刷新页面。</div>';
      list.innerHTML = '';
      return;
    }
    const st = T.state();
    const p = T.progress();
    const tasks = T.tasks();
    const owner = isAdmin();
    const lv = owner ? 100 : (st.loaded ? p.level : userLevel());
    const pct = owner ? 100 : p.pct;
    const doneCount = tasks.filter((t) => taskDone(T, t)).length;
    let progressLine;
    if (owner) progressLine = `管理员权限 · 全部调阅限制已解除 · 累计 ${st.exp || 0} EXP`;
    else if (!st.loaded) progressLine = '正在读取任务进度…';
    else if (lv >= 100) progressLine = `已达最高等级 Lv.100 · 累计 ${st.exp || 0} EXP`;
    else progressLine = `累计 ${st.exp || 0} EXP · 距离 Lv.${p.next} 还需 ${p.remaining} 经验`;
    const sourceText = st.source === 'cloud'
      ? '云端结算 · 已同步到账号'
      : '本机存储 · 云端任务函数未就绪，进度暂存于此浏览器';
    const inLevelText = owner
      ? 'ADMIN'
      : (lv >= 100 ? '100 / 100' : (st.exp < (p.level - 1) * 100 ? `还需 ${p.remaining} EXP` : `${p.inLevel} / ${p.need} EXP`));

    hero.innerHTML = `
      <div class="task-hero-top">
        <div class="task-level">
          <span class="task-k">CURRENT CLEARANCE</span>
          <div class="task-lv">Lv.${lv}${owner ? '<small>ADMIN</small>' : ''}</div>
          <p class="task-level-note">${esc(progressLine)}</p>
        </div>
        <div class="task-hero-stats">
          <div class="task-hero-stat"><span>累计经验</span><b>${st.exp || 0} <small>EXP</small></b></div>
          <div class="task-hero-stat"><span>今日获得</span><b>+${st.todayPoints || 0} <small>EXP</small></b></div>
          <div class="task-hero-stat"><span>今日任务</span><b>${doneCount} <small>/ ${tasks.length}</small></b></div>
        </div>
      </div>
      <div class="task-progress">
        <div class="bar task-bar"><i style="width:${pct}%"></i></div>
        <div class="task-progress-meta">
          <span>${owner ? '管理员 · 不受等级限制' : (lv >= 100 ? 'MAX LEVEL' : `Lv.${p.level} → Lv.${p.next}`)}</span>
          <span>${inLevelText}</span>
        </div>
      </div>
      <div class="task-source"><span class="led"></span>${sourceText}</div>`;

    const modeEl = $('#taskMode');
    if (modeEl) modeEl.textContent = st.loaded ? (st.source === 'cloud' ? '云端结算' : '本机暂存') : '同步中…';

    if (!st.loaded) {
      list.innerHTML = '<div class="empty-state">正在同步任务进度…</div>';
      return;
    }

    list.innerHTML = tasks.map((t) => {
      const count = T.todayCount(t.key);
      const done = taskDone(T, t);
      const reward = t.key === 'signin' ? `+${t.points}~30 EXP` : `+${t.points} EXP`;
      let status;
      if (t.key === 'read' || t.key === 'chat') status = `今日 ${count} / ${t.daily}`;
      else if (t.key === 'signin') status = done ? '今日已签到 · 连续签到每天多 +5' : '今日未签到 · 连续签到每天多 +5';
      else if (t.key === 'quiz') status = done ? '今日已完成' : '今日未完成';
      else status = done ? '今日已自动记录' : '进入档案库时自动记录';
      let actionHtml;
      if (t.key === 'signin') {
        actionHtml = `<button class="btn tiny${done ? '' : ' primary'}" type="button" data-task-signin ${done ? 'disabled' : ''}>${done ? '已签到' : '立即签到'}</button>`;
      } else if (t.action === 'href') {
        actionHtml = done
          ? '<button class="btn tiny" type="button" disabled>今日已完成</button>'
          : `<a class="btn tiny primary" href="${t.href}">${esc(t.cta)}</a>`;
      } else {
        actionHtml = `<span class="task-auto${done ? ' on' : ''}">${done ? '已记录' : '自动'}</span>`;
      }
      return `
        <div class="task-row${done ? ' done' : ''}">
          <div class="task-main">
            <div class="task-title"><b>${esc(t.label)}</b><span class="tag ${done ? 'mint' : 'dim'}">${reward}</span></div>
            <p class="task-desc">${esc(t.desc)}</p>
            <div class="task-meta">${status}</div>
          </div>
          <div class="task-action">${actionHtml}</div>
        </div>`;
    }).join('');
    $$('[data-task-signin]', list).forEach((btn) => btn.addEventListener('click', () => doSignin(btn)));
  }

  function renderQuiz() {
    const panel = $('#quizPanel');
    if (!panel) return;
    const total = QUIZ.questions.length;

    if (quizState.step < total) {
      const q = QUIZ.questions[quizState.step];
      panel.innerHTML = `
        <div class="quiz-progress-head">
          <span class="quiz-step">第 ${quizState.step + 1} / ${total} 题</span>
          <span class="quiz-pct">${Math.round((quizState.step / total) * 100)}%</span>
        </div>
        <div class="bar quiz-bar"><i style="width:${(quizState.step / total) * 100}%"></i></div>
        <p class="quiz-q">${esc(q.q)}</p>
        <div class="quiz-opts">
          ${q.opts.map((o, i) => `
            <button class="quiz-opt" type="button" data-score="${o[1]}">
              <span class="idx">${String.fromCharCode(65 + i)}</span>
              <span class="txt">${esc(o[0])}</span>
            </button>`).join('')}
        </div>
        <p class="quiz-intro">${QUIZ.intro}</p>`;
      $$('.quiz-opt', panel).forEach((btn) => btn.addEventListener('click', () => {
        quizState.scores.push(Number(btn.dataset.score));
        quizState.step += 1;
        renderQuiz();
      }));
      return;
    }

    const score = quizState.scores.reduce((a, b) => a + b, 0);
    const band = QUIZ.bands.find((b) => score <= b.max) || QUIZ.bands[QUIZ.bands.length - 1];
    const result = {
      score: score,
      band: band.label,
      at: new Date().toISOString(),
      code: 'SA-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(Math.random() * 9000) + 1000)
    };
    try { localStorage.setItem('psyche.quiz.last', JSON.stringify(result)); } catch (e) {}
    taskRecord('quiz', '');

    panel.innerHTML = `
      <div class="quiz-result">
        <span class="quiz-result-label">偏移值</span>
        <div class="quiz-score ${band.color}">${score}<small>/18</small></div>
        <div class="tag ${band.color} quiz-band">${band.label}</div>
        <p class="quiz-result-text">${esc(band.text)}</p>
        <p class="quiz-result-note">${esc(band.note)} · 档案编号 ${result.code}</p>
        <div class="quiz-actions">
          <button class="btn small" type="button" id="quizAgain">重新测试</button>
          <button class="btn primary small" type="button" id="quizCopy">复制结果</button>
        </div>
        <p class="quiz-intro">${QUIZ.disclaimer}</p>
      </div>`;

    $('#quizAgain').addEventListener('click', () => {
      quizState = { step: 0, scores: [] };
      renderQuiz();
    });
    $('#quizCopy').addEventListener('click', () => {
      const text = `【异常精神状态研究总局 · 症状自测】\n偏移值：${score}/18（${band.label}）\n档案编号：${result.code}\n${band.text}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => toast('结果已复制。')).catch(() => toast('复制失败，请手动选择。'));
      } else {
        toast('当前浏览器不支持剪贴板。');
      }
    });
  }

  function chatMessageHtml(m, admin) {
    if (m.kind === 'system') {
      return `<div class="chat-system"><span>${esc(m.text)}</span></div>`;
    }
    const own = !!m.own;
    const canDel = admin && !m.rawId; // 私信消息不在 messages 表里，不能套用公共频道删除
    const initial = String(m.author || '?').slice(0, 2);
    const lv = Number(m.level) || 1;
    const lvColor = userLevelColor(lv);
    return `
      <div class="chat-row${own ? ' own' : ''}" data-id="${esc(m.id)}">
        <div class="chat-ava lv${lv}">${esc(initial)}</div>
        <div class="chat-body">
          <div class="chat-line">
            <b>${esc(m.author)}</b>
            <span class="tag ${lvColor}">Lv.${lv}</span>
            <time>${window.PsycheChat ? PsycheChat.timeText(m.at) : ''}</time>
            ${canDel ? `<button class="chat-del" type="button" data-del="${esc(m.id)}" title="删除这条消息">✕</button>` : ''}
          </div>
          <p>${esc(m.text)}</p>
        </div>
      </div>`;
  }

  function initChat() {
    const feed = $('#chatFeed');
    const form = $('#chatForm');
    const input = $('#chatText');
    const sendBtn = $('#chatSend');
    const modeEl = $('#chatMode');
    const countEl = $('#chatCount');
    const titleEl = $('#chatTitle');
    const memberList = $('#memberList');
    const memberCount = $('#memberCount');
    const modBar = $('#modBar');
    const commsAdmin = $('#commsAdmin');
    if (!feed || !form || !input || !window.PsycheChat) return;

    const chat = PsycheChat;
    const canPost = () => { try { return !!chat.canPost(); } catch (e) { return false; } };
    let meUid = null;
    let meRole = 'member';
    let meMuted = false;
    /* 先用会话里的 role 兜底，保证即使 myRole() 请求失败，管理员入口也能出现 */
    try {
      const cur = window.Auth && Auth.current();
      if (cur) {
        if (cur.role) meRole = cur.role;
        if (cur.uid) meUid = cur.uid;
      }
    } catch (e) {}
    const isMod = () => meRole === 'admin' || isAdmin();
    let target = { type: 'public', name: '公共频道' };
    let dmUser = null;
    let messages = [];

    const render = (scroll) => {
      feed.innerHTML = messages.length
        ? messages.map((m) => chatMessageHtml(m, isMod())).join('')
        : '<div class="chat-empty">还没有消息。登录后发第一条。</div>';
      if (scroll !== false) feed.scrollTop = feed.scrollHeight;
      if (countEl) countEl.textContent = messages.length + ' 条';
    };

    const setMode = (mode) => {
      if (!modeEl) return;
      const cloud = mode === 'cloud';
      modeEl.textContent = cloud ? '实时 · 云端' : '离线缓存';
      modeEl.className = 'tag ' + (cloud ? 'mint' : 'dim');
    };

    const updateComposer = () => {
      const ok = canPost();
      const mutedHere = ok && meMuted && target.type === 'public';
      input.disabled = !ok || mutedHere;
      sendBtn.disabled = !ok || mutedHere;
      input.placeholder = !ok
        ? '登录后可参与对话（先打开 login.html 登录）'
        : mutedHere
          ? '你已被管理员禁言，暂时不能在公共频道发言'
          : (target.type === 'dm' ? ('私信 ' + target.name + '…') : '输入消息，所有在线用户可见…');
      form.classList.toggle('locked', !ok || mutedHere);
    };

    const modErrorText = (err) => {
      if (!err) return '操作失败。';
      if (err.code === 'not_admin') return '只有数据库 role=admin 的账号才能执行管理操作。';
      if (err.status === 401) return '登录已失效，请重新登录。';
      return '操作失败' + (err.status ? '（HTTP ' + err.status + '）' : '') + '。';
    };

    const paintModBar = () => {
      if (!modBar) return;
      modBar.innerHTML = '';
      if (!isMod()) return;
      if (target.type === 'dm' && dmUser) {
        modBar.innerHTML = `<button class="mini" type="button" data-mute="30">禁言30分</button>` +
          `<button class="mini" type="button" data-mute="1440">1天</button>` +
          `<button class="mini" type="button" data-mute="forever">永久</button>` +
          `<button class="mini" type="button" data-mute="off">解除</button>`;
      }
    };

    const paintTarget = () => {
      if (titleEl) {
        titleEl.innerHTML = target.type === 'dm'
          ? '私信 · ' + esc(target.name)
          : '<span class="led"></span># 公共频道';
      }
      const chan = $('#chanPublic');
      if (chan) chan.classList.toggle('active', target.type === 'public');
      $$('.member-btn').forEach((b) => {
        b.classList.toggle('active', target.type === 'dm' && !!dmUser && String(b.dataset.uid) === String(dmUser.id));
      });
      paintModBar();
      updateComposer();
    };

    const openPublic = () => {
      target = { type: 'public', name: '公共频道' };
      dmUser = null;
      messages = [];
      paintTarget();
      render();
      chat.load().then((res) => {
        messages = res.messages || [];
        setMode(res.mode);
        render();
      }).catch(() => {});
    };

    const openDM = (user) => {
      if (!canPost()) { toast('登录后才能和用户私聊。请先到 login.html 登录。', true); return; }
      if (meUid && String(user.id) === String(meUid)) { toast('这是你自己的账号，不能和自己私聊。'); return; }
      dmUser = user;
      target = { type: 'dm', name: user.name };
      messages = [];
      paintTarget();
      render();
      chat.loadDM(user.id).then((res) => {
        setMode(res.mode);
        messages = res.messages || [];
        render();
      }).catch((err) => {
        if (err && err.code === 'login_required') {
          feed.innerHTML = '<div class="chat-empty">登录状态已失效，请重新登录后再试。</div>';
          toast('登录状态已失效，请重新登录。', true);
        } else if (err && err.code === 'dm_table_missing') {
          feed.innerHTML = '<div class="chat-empty">私信表尚未创建。请管理员运行 supabase/direct-messages.sql。</div>';
          toast('私信表不存在，请先运行 direct-messages.sql', true);
        } else if (err && err.code === 'rls_denied') {
          feed.innerHTML = '<div class="chat-empty">私信权限被拒绝（RLS）。请确认已运行 direct-messages.sql 里的策略。</div>';
          toast('私信被权限策略拒绝（HTTP ' + (err.status || 403) + '）', true);
        } else {
          feed.innerHTML = '<div class="chat-empty">私信加载失败' + (err && err.status ? '（HTTP ' + err.status + '）' : '') + '。</div>';
          toast('私信加载失败' + (err && err.status ? '：HTTP ' + err.status : ''), true);
        }
      });
    };

    const renderMembers = (list) => {
      const me = chat.identity();
      const mutedOf = (u) => (chat.isMuted ? chat.isMuted(u) : false);
      const others = (list || []).filter((u) => {
        if (meUid && String(u.id) === String(meUid)) return false;
        if (!meUid && u.name === me.name && u.username === me.id) return false;
        return true;
      });
      if (memberCount) memberCount.textContent = others.length + ' 人';
      if (!others.length) {
        memberList.innerHTML = '<div class="member-empty">暂无其他成员</div>';
        return;
      }
      memberList.innerHTML = others.map((u) => `
        <button class="member-btn${mutedOf(u) ? ' muted' : ''}" type="button" data-uid="${esc(u.id)}" data-name="${esc(u.name)}">
          <span class="member-ava">${esc(String(u.name).slice(0, 1))}</span>
          <span class="member-name">${esc(u.name)}</span>
          ${mutedOf(u) ? '<span class="member-tag">禁言</span>' : ''}
        </button>`).join('');
      $$('.member-btn', memberList).forEach((btn) => btn.addEventListener('click', () => {
        openDM({ id: btn.dataset.uid, name: btn.dataset.name });
      }));
    };

    const loadMembers = () => {
      memberList.innerHTML = '<div class="member-empty">读取成员中…</div>';
      const roleReq = chat.myRole ? chat.myRole() : Promise.reject({ code: 'stale_bundle' });
      roleReq.then((me) => {
        meUid = me.uid;
        meRole = me.role;
        meMuted = !!me.muted;
      }).catch(() => {
        /* 请求失败时保留会话里的 role，不要直接降级成 member */
        try {
          const cur = window.Auth && Auth.current();
          if (cur && cur.role) meRole = cur.role;
        } catch (e) {}
      }).then(() => chat.members()).then((list) => {
        renderMembers(list);
        if (commsAdmin) commsAdmin.hidden = !isMod();
        const modHint = $('#modHint');
        if (modHint) {
          modHint.textContent = meRole === 'admin'
            ? '数据库角色：admin（删除 / 禁言已启用）'
            : '当前只是前端解锁（API KEY）；删除 / 禁言需要数据库 role=admin';
        }
        if (dmUser) {
          const fresh = (list || []).filter((u) => String(u.id) === String(dmUser.id))[0];
          if (fresh) dmUser.mutedUntil = fresh.mutedUntil;
        }
        paintModBar();
        updateComposer();
        render();
      }).catch(() => {
        memberList.innerHTML = '<div class="member-empty">成员列表读取失败</div>';
      });
    };

    // 公共频道切换（之前漏了绑定，导致进入私信后回不去）
    const chanBtn = $('#chanPublic');
    if (chanBtn) chanBtn.addEventListener('click', openPublic);

    const refreshBtn = $('#btnRefreshMembers');
    if (refreshBtn) refreshBtn.addEventListener('click', loadMembers);

    const clearBtn = $('#btnClearChannel');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      if (!isMod()) return;
      if (!confirm('确定清空公共频道的全部消息？此操作不可恢复。')) return;
      if (!chat.clearChannel) { toast('页面版本过旧，请按 Ctrl+F5 强制刷新。', true); return; }
      chat.clearChannel().then(() => {
        toast('公共频道已清空。');
        if (target.type === 'public') openPublic();
      }).catch((err) => toast(modErrorText(err), true));
    });

    // 管理员删除单条消息
    feed.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del]');
      if (!btn || !isMod()) return;
      const id = btn.dataset.del;
      if (!confirm('删除这条消息？')) return;
      if (!chat.deleteMessage) { toast('页面版本过旧，请按 Ctrl+F5 强制刷新。', true); return; }
      chat.deleteMessage(id).then(() => {
        messages = messages.filter((m) => String(m.id) !== String(id));
        render(false);
        toast('消息已删除。');
      }).catch((err) => toast(modErrorText(err), true));
    });

    // 管理员禁言 / 解除
    if (modBar) modBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mute]');
      if (!btn || !isMod() || target.type !== 'dm' || !dmUser) return;
      const mode = btn.dataset.mute;
      let until = null;
      if (mode === '30') until = new Date(Date.now() + 30 * 60000).toISOString();
      else if (mode === '1440') until = new Date(Date.now() + 1440 * 60000).toISOString();
      else if (mode === 'forever') until = new Date(Date.now() + 100 * 365 * 24 * 3600 * 1000).toISOString();
      if (!chat.setMute) { toast('页面版本过旧，请按 Ctrl+F5 强制刷新。', true); return; }
      chat.setMute(dmUser.id, until).then(() => {
        dmUser.mutedUntil = until;
        toast(mode === 'off' ? ('已解除 ' + dmUser.name + ' 的禁言。') : ('已禁言 ' + dmUser.name + '。'));
        loadMembers();
      }).catch((err) => toast(modErrorText(err), true));
    });

    // 发送
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!canPost()) { toast('请先登录后再发言。'); return; }
      if (target.type === 'public' && meMuted) { toast('你已被管理员禁言，暂时不能在公共频道发言。', true); return; }
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      const done = (res) => {
        messages.push(res.message);
        setMode(res.mode);
        render();
        if (target.type === 'public') {
          const ref = (res.message && res.message.id) ? String(res.message.id) : ('m-' + Date.now());
          taskRecord('chat', ref);
        }
      };
      const fail = (err) => {
        if (err && err.code === 'login_required') toast('登录已失效，请重新登录。', true);
        else if (err && err.code === 'dm_table_missing') toast('私信表未创建，请联系管理员。', true);
        else if (err && err.code === 'rls_denied') toast('发送被拒绝（RLS）：可能已被禁言，或登录身份与数据库不一致。', true);
        else toast('发送失败' + (err && err.status ? '（HTTP ' + err.status + '）' : '') + '，请稍后重试。', true);
      };
      if (target.type === 'dm' && dmUser) chat.sendDM(dmUser.id, text).then(done).catch(fail);
      else chat.send(text).then(done).catch(fail);
    });

    // 公共频道订阅（本地模式跨标签同步）
    state.chatUnsub = chat.subscribe((evt) => {
      if (target.type !== 'public') return;
      if (evt.type === 'sync') { messages = evt.messages || []; render(); }
      if (evt.type === 'append') { messages.push(evt.message); render(); }
    });

    // 每 5 秒刷新当前会话
    state.chatPoll = setInterval(() => {
      if (target.type === 'dm' && dmUser) {
        chat.loadDM(dmUser.id).then((res) => { messages = res.messages || []; render(false); }).catch(() => {});
      } else {
        chat.load().then((res) => { messages = res.messages || []; render(false); }).catch(() => {});
      }
    }, 5000);

    loadMembers();
    openPublic();
  }

  /* ---------- 档案详情模态 ---------- */
  function openCase(code) {
    const c = CASES.find((x) => x.code === code);
    if (!c) return;
    taskRecord('read', code);
    const root = $('#modalRoot');
    root.innerHTML = `
      <div class="modal-backdrop" data-close="1"></div>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="caseTitle">
        <div class="modal-head">
          <div>
            <div class="code">${c.code} · ${c.station}</div>
            <h3 id="caseTitle">${esc(c.alias)}<small>${c.gender}${c.age ? ' · ' + c.age + ' 岁' : ''}</small></h3>
            <div class="modal-meta">
              <span class="tag ${levelMeta(c.level).color}">Lv.${c.level} ${levelMeta(c.level).label}</span>
              <span class="tag dim">${c.status}</span>
              ${(c.tags || []).map((t) => `<span class="tag">${t}</span>`).join('')}
            </div>
          </div>
          <button class="icon-btn" data-close="1" aria-label="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
        <div class="modal-body">
          <div class="rec-section">
            <div class="rec-title">症状描述 / SYMPTOMS</div>
            ${(c.symptom || []).map((p) => `<p>${esc(p)}</p>`).join('')}
          </div>
          <div class="rec-section">
            <div class="rec-title">行为规律 / RULES OF ENGAGEMENT</div>
            <ol class="rule-list">
              ${(c.rules || []).map((r) => `<li>${esc(r)}</li>`).join('')}
            </ol>
          </div>
          <div class="rec-section">
            <div class="rec-title">观测时间线 / TIMELINE</div>
            <ul class="timeline">
              ${(c.timeline || []).map(([when, what]) => `<li><span class="when">${when}</span><span class="what">${esc(what)}</span></li>`).join('')}
            </ul>
          </div>
          <div class="rec-section">
            <div class="rec-title">主治医师备注 / PHYSICIAN NOTE</div>
            <div class="note-box">
              ${esc(c.note)}
              <span class="who">— ${esc(c.examiner)} · 收容于 ${c.admitted}</span>
            </div>
          </div>
          ${c.redacted ? `
          <div class="rec-section">
            <div class="rec-title">封存附录 / SEALED APPENDIX</div>
            ${canReadSealed(c) ? `
              <div class="sealed-content">
                ${(CASE_SEALED[c.code] || []).map((p) => `<p>${esc(p)}</p>`).join('')}
              </div>
              <p class="sealed-tag">已解除封存 · 需 Lv.${requiredLevel(c)}${isAdmin() ? ' · 管理员权限' : ''}</p>` : `
              <div class="redacted">本段落已依据《观测伦理条例》第七条封存，需 Lv.${requiredLevel(c)} 及以上权限查阅。<br>当前权限：Lv.${userLevel()}${isAdmin() ? '（管理员）' : ''}</div>`}
          </div>` : ''}
        </div>
        <div class="modal-foot">
          <span class="hint">ESC 关闭 · 本档案阅读计入观测记录</span>
          <div style="display:flex;gap:8px">
            <button class="btn ghost tiny" data-close="1">关闭</button>
            <button class="btn tiny" id="requestFullAccess" title="需要更高权限">申请调阅全文</button>
          </div>
        </div>
      </div>`;
    root.classList.add('open');
    document.body.style.overflow = 'hidden';
    const reqBtn = $('#requestFullAccess');
    if (reqBtn) {
      reqBtn.addEventListener('click', () => {
        if (isAdmin()) {
          /* 管理员：批复通过；若该档案仍被封存，就地解除 */
          const modal = reqBtn.closest('.modal');
          const redacted = modal ? modal.querySelector('.redacted') : null;
          if (redacted) {
            const wrap = redacted.parentNode;
            wrap.innerHTML = `<div class="rec-title">封存附录 / SEALED APPENDIX</div>
              <div class="sealed-content">${(CASE_SEALED[c.code] || []).map((p) => `<p>${esc(p)}</p>`).join('')}</div>
              <p class="sealed-tag">管理员越权调阅 · 封存已解除 · 本次操作已记入审计日志</p>`;
          }
          reqBtn.disabled = true;
          reqBtn.textContent = '已通过';
          toast('调阅申请已提交。批复：通过（管理员越权调阅）——档案室', true);
          showWhisper('管理员权限已生效。你原本不该看到这些。');
          return;
        }
        reqBtn.disabled = true;
        reqBtn.textContent = '已驳回';
        toast('调阅申请已提交。批复：不通过。——档案室', true);
        showWhisper('你的申请被驳回了。');
      });
    }
    setTimeout(() => {
      const btn = $('.modal .icon-btn');
      if (btn) btn.focus();
    }, 60);
  }

  function closeModal() {
    const root = $('#modalRoot');
    root.classList.remove('open');
    root.innerHTML = '';
    document.body.style.overflow = '';
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  /* ---------- 提示 / 低语 / 故障 ---------- */
  function toast(text, red) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'app-toast' + (red ? ' red' : '');
      document.body.appendChild(el);
    }
    el.className = 'app-toast' + (red ? ' red' : '');
    el.textContent = text;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  function scheduleWhisper() {
    const delay = 26000 + Math.random() * 26000;
    setTimeout(() => {
      showWhisper(WHISPERS[Math.floor(Math.random() * WHISPERS.length)]);
      scheduleWhisper();
    }, delay);
  }

  function showWhisper(text) {
    let el = $('#whisper');
    if (!el) {
      el = document.createElement('div');
      el.id = 'whisper';
      el.className = 'whisper';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3600);
  }

  function glitchRandom() {
    if (!state.entered) return;
    const targets = [$('#crumb'), $('#nav a.active'), $('.page-head h2')].filter(Boolean);
    if (!targets.length) return;
    const el = targets[Math.floor(Math.random() * targets.length)];
    el.classList.add('glitch');
    setTimeout(() => el.classList.remove('glitch'), 320);
    if (Math.random() < 0.35) {
      const old = document.title;
      document.title = '档案已归档 · 不要回头';
      setTimeout(() => { document.title = old; }, 900);
    }
  }

  /* ---------- 环境音 ---------- */
  function toggleAudio() {
    const btn = $('#audioBtn');
    if (state.audioOn) {
      if (state.audio) {
        try { state.audio.ctx.close(); } catch (e) {}
        state.audio = null;
      }
      state.audioOn = false;
      btn.classList.remove('on');
      toast('环境音已关闭');
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) { toast('当前浏览器不支持环境音'); return; }
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 46;
      sub.type = 'sine';
      sub.frequency.value = 23;
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      filter.Q.value = 3;
      gain.gain.value = 0.0001;
      osc.connect(filter); sub.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.06;
      lfoGain.gain.value = 60;
      lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
      osc.start(); sub.start(); lfo.start();
      gain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 3);
      state.audio = { ctx, gain, osc, sub, lfo };
      state.audioOn = true;
      btn.classList.add('on');
      toast('环境音已开启 · 低频 46Hz');
    } catch (e) {
      toast('环境音启动失败');
    }
  }

  /* ---------- 顶部时钟 ---------- */
  function tickClock() {
    const el = $('#clock');
    if (el) el.textContent = fmtClock(now());
  }

  /* ---------- 调试探针（?probe=1） ---------- */
  function probe() {
    setTimeout(() => {
      const r = (sel) => {
        const el = $(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
      };
      const ff = (sel) => {
        const el = $(sel);
        return el ? getComputedStyle(el).fontFamily : null;
      };
      const info = {
        viewport: [window.innerWidth, window.innerHeight],
        bodyClass: document.body.className,
        path: location.hash,
        fonts: {
          h1: ff('.landing h1') || ff('.page-head h2'),
          nav: ff('.nav a'),
          sum: ff('.case-card .sum'),
          stat: ff('.stat .v'),
          panel: ff('.panel-title'),
          quote: ff('.quote-line')
        },
        nav: r('#nav'),
        main: r('#main'),
        view: r('#view'),
        statCards: $$('.stat').length,
        panels: $$('.panel').length,
        cases: $$('.case-card').length,
        firstPanel: r('.panel'),
        firstStat: r('.stat'),
        modal: r('.modal'),
        bodyScroll: document.body.scrollHeight,
        mainScroll: ($('#main') || {}).scrollHeight
      };
      const pre = document.createElement('pre');
      pre.id = 'probeOut';
      pre.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;background:#000;color:#0f0;font-size:11px;padding:6px;white-space:pre-wrap;max-width:100vw';
      pre.textContent = JSON.stringify(info, null, 1);
      document.body.appendChild(pre);
    }, 1200);
  }

  /* ---------- 初始化 ---------- */
  function init() {
    renderShell();
    renderLanding();
    tickClock();
    setInterval(tickClock, 1000);
    const path = currentPath();
    if (path !== '/' && path !== '') {
      finishBoot();
      const go = () => route();
      if (window.Auth && Auth.refreshCloud) {
        Auth.refreshCloud()
          .then(() => (Auth.refreshProfile ? Auth.refreshProfile() : null))
          .then(() => { updateUserChip(); go(); }, go);
      } else go();
    } else {
      boot();
      setMode('landing-mode');
    }
    window.addEventListener('hashchange', route);
    if (location.search.indexOf('probe=1') >= 0) probe();
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
        const s = $('#caseSearch');
        if (s) { e.preventDefault(); s.focus(); }
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
