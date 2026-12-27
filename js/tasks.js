/* ============================================================
   值班任务 · 观测经验与等级成长
   ------------------------------------------------------------
   · 云端：Supabase RPC award_duty（见 supabase/duty-tasks.sql）
     经验 / 等级写回 profiles.exp / profiles.level（只升不降）
   · 本地降级：SQL 还没安装、网络不可用或本地演示时，进度存 localStorage
     规则与数据库函数保持一致（JUMP_TASK_RULES）
   · 任何动作都经 record(action, ref)；奖励结果通过 subscribe 广播
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    supabaseUrl: 'https://nxncqhyxjcoyarftnorp.supabase.co',
    supabaseKey: 'sb_publishable_2DYilcVxkEzAZ1xI9yKByg_0awbx_Pp',
    rpc: 'award_duty',
    localKey: 'psyche.tasks.v1',
    expPerLevel: 100,
    maxLevel: 100
  };

  /* 任务定义（奖励数值与 supabase/duty-tasks.sql 保持一致） */
  var TASKS = [
    { key: 'signin', label: '值班签到', desc: '每日签到 +15 经验，连续签到每天多 +5，最高 +30', points: 15, daily: 1, href: '#/overview', cta: '去签到', action: 'signin' },
    { key: 'quiz', label: '完成症状自测', desc: '完整做完一次症状自测', points: 25, daily: 1, href: '#/self-test', cta: '去自测', action: 'href' },
    { key: 'read', label: '调阅病例档案', desc: '打开一份病例档案；同一份当天只算一次，每天最多 5 份', points: 10, daily: 5, href: '#/cases', cta: '去调阅', action: 'href' },
    { key: 'chat', label: '公共频道发言', desc: '在公共频道发消息，每天最多 4 条', points: 5, daily: 4, href: '#/chat', cta: '去发言', action: 'href' },
    { key: 'login', label: '每日登录', desc: '每天首次进入档案库时自动记录', points: 10, daily: 1, href: '', cta: '', action: 'auto' }
  ];
  var TASK_MAP = {};
  TASKS.forEach(function (t) { TASK_MAP[t.key] = t; });

  var state = {
    source: 'local',      // 'cloud' | 'local'
    exp: 0,
    level: 1,
    role: 'member',
    today: {},            // { signin: [''], read: ['CASE-1'], ... }
    todayPoints: 0,
    loaded: false,
    error: null
  };

  var cloudBroken = false;
  var listeners = [];
  var bc = null;
  try { if (typeof BroadcastChannel !== 'undefined') bc = new BroadcastChannel('psyche-tasks-local'); } catch (e) {}

  /* ---------- 基础工具 ---------- */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayKey() { return dateKey(new Date()); }

  function session() {
    try {
      var raw = localStorage.getItem('psyche.login.session.v2') || sessionStorage.getItem('psyche.login.tmp.v2');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function currentUser() {
    try { if (window.Auth && Auth.current && Auth.current()) return Auth.current(); } catch (e) {}
    var s = session();
    return (s && s.user) ? s.user : null;
  }
  function localLevel(exp) {
    var lv = 1 + Math.floor(Math.max(0, Number(exp) || 0) / CONFIG.expPerLevel);
    return Math.max(1, Math.min(CONFIG.maxLevel, lv));
  }
  function clampLevel(v) {
    var n = Math.round(Number(v) || 1);
    return Math.max(1, Math.min(CONFIG.maxLevel, n));
  }
  function syncSessionLevel() {
    try { if (window.Auth && Auth.setLevel) Auth.setLevel(state.level); } catch (e) {}
  }
  function isCurrentAdmin() {
    var u = currentUser();
    return !!(u && (u.role === 'admin' || u.isAdmin));
  }
  /* 签到 / 自测 / 登录每天只能算一次：引用固定为空串，避免伪造 ref 绕过每日唯一约束 */
  function canonicalRef(action, ref) {
    if (action === 'signin' || action === 'quiz' || action === 'login') return '';
    return ref == null ? '' : String(ref);
  }

  /* ---------- 本地存储（降级模式，按用户隔离） ---------- */
  function localStoreKey() {
    var u = currentUser();
    var scope = (u && (u.uid || u.id)) ? String(u.uid || u.id) : 'guest';
    return CONFIG.localKey + ':' + scope;
  }
  function loadLocal() {
    try {
      var raw = localStorage.getItem(localStoreKey());
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          if (!d.days || typeof d.days !== 'object') d.days = {};
          d.exp = Math.max(0, Number(d.exp) || 0);
          return d;
        }
      }
    } catch (e) {}
    return { exp: 0, days: {} };
  }
  function saveLocal(d) {
    var keys = Object.keys(d.days).sort();
    while (keys.length > 70) { delete d.days[keys.shift()]; }
    try { localStorage.setItem(localStoreKey(), JSON.stringify(d)); } catch (e) {}
  }
  function readTodayLocal(d) {
    var bucket = (d.days && d.days[todayKey()]) || {};
    var map = {}, points = 0;
    Object.keys(bucket).forEach(function (k) {
      if (k.charAt(0) === '_') { if (k === '_points') points = Number(bucket[k]) || 0; return; }
      if (Array.isArray(bucket[k])) map[k] = bucket[k].slice();
    });
    return { map: map, points: points };
  }
  function localRecord(action, ref) {
    var task = TASK_MAP[action];
    ref = canonicalRef(action, ref);
    var d = loadLocal();
    var day = todayKey();
    var bucket = d.days[day] || (d.days[day] = {});
    var refs = Array.isArray(bucket[action]) ? bucket[action] : (bucket[action] = []);
    var admin = isCurrentAdmin();
    var prevLevel = admin ? 100 : localLevel(d.exp);
    var todayPoints = Number(bucket._points) || 0;

    if (refs.indexOf(ref) !== -1) {
      return { ok: true, duplicate: true, limit: false, gained: 0, exp: d.exp, level: prevLevel, prevLevel: prevLevel, action: action, source: 'local' };
    }
    if (task.daily && refs.length >= task.daily) {
      return { ok: true, duplicate: false, limit: true, gained: 0, exp: d.exp, level: prevLevel, prevLevel: prevLevel, action: action, source: 'local' };
    }

    var points, streak = 0;
    if (action === 'signin') {
      streak = 1;
      var cursor = new Date();
      cursor.setDate(cursor.getDate() - 1);
      while (streak < 60) {
        var b = d.days[dateKey(cursor)];
        if (b && Array.isArray(b.signin) && b.signin.length) {
          streak += 1;
          cursor.setDate(cursor.getDate() - 1);
        } else break;
      }
      points = Math.min(30, 15 + (streak - 1) * 5);
    } else {
      points = task.points;
    }

    refs.push(ref);
    bucket._points = todayPoints + points;
    d.exp += points;
    saveLocal(d);
    try { if (bc) bc.postMessage({ type: 'recorded', action: action, ref: ref }); } catch (e) {}

    var newLevel = admin ? 100 : localLevel(d.exp);
    return {
      ok: true, duplicate: false, limit: false, gained: points, exp: d.exp, level: newLevel, prevLevel: prevLevel,
      streak: streak, action: action, source: 'local',
      upgraded: !admin && newLevel > prevLevel
    };
  }
  function applyLocalState() {
    var d = loadLocal();
    var t = readTodayLocal(d);
    var u = currentUser();
    state.source = 'local';
    state.exp = d.exp;
    state.role = (u && u.role === 'admin') ? 'admin' : 'member';
    state.level = state.role === 'admin' ? 100 : localLevel(d.exp);
    state.today = t.map;
    state.todayPoints = t.points;
    state.loaded = true;
    state.error = null;
  }

  /* ---------- 云端 ---------- */
  function canCloud() {
    if (cloudBroken) return false;
    var s = session();
    return !!(s && s.token && CONFIG.supabaseUrl && CONFIG.supabaseKey && typeof fetch === 'function');
  }
  function reqJson(path, opts) {
    opts = opts || {};
    var h = { apikey: CONFIG.supabaseKey, 'Authorization': 'Bearer ' + (opts.token || CONFIG.supabaseKey) };
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch(CONFIG.supabaseUrl.replace(/\/$/, '') + path, {
      method: opts.method || 'GET',
      headers: h,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        if (text) { try { body = JSON.parse(text); } catch (e) { body = text; } }
        if (!res.ok) {
          var detail = (body && typeof body === 'object') ? (body.message || body.hint || body.details || '') : (body || '');
          var err = new Error('HTTP ' + res.status + (detail ? ' · ' + detail : ''));
          err.status = res.status;
          err.code = (body && typeof body === 'object') ? (body.code || res.status) : res.status;
          err.detail = detail;
          throw err;
        }
        return body;
      });
    });
  }
  /* 数据库里还没有表 / 列 / 函数：属于“未安装”，应降级本地而不是报错 */
  function isSchemaError(err) {
    if (!err) return false;
    if (err.status === 404) return true;
    var code = String(err.code || '');
    if (/^(PGRST20[0-9]|42P01|42703|42883)$/.test(code)) return true;
    var msg = ((err.message || '') + ' ' + (err.detail || '')).toLowerCase();
    return /could not find the function|does not exist|schema cache|unknown column/.test(msg);
  }
  function readCloudState() {
    var s = session();
    if (!s || !s.token) return Promise.resolve(false);
    var uid = s.user && s.user.uid;
    if (!uid) return Promise.resolve(false);
    var day = todayKey();
    return Promise.all([
      reqJson('/rest/v1/profiles?select=exp,level,role&id=eq.' + encodeURIComponent(uid), { token: s.token }),
      reqJson('/rest/v1/duty_actions?select=action,ref,points&uid=eq.' + encodeURIComponent(uid) + '&day=eq.' + day, { token: s.token })
    ]).then(function (parts) {
      var p = parts[0] && parts[0][0];
      if (!p) return false;
      var map = {}, points = 0;
      (parts[1] || []).forEach(function (r) {
        if (!r || !r.action) return;
        (map[r.action] || (map[r.action] = [])).push(String(r.ref == null ? '' : r.ref));
        points += Number(r.points) || 0;
      });
      var exp = Math.max(0, Number(p.exp) || 0);
      var computed = localLevel(exp);
      state.source = 'cloud';
      state.exp = exp;
      state.role = p.role || 'member';
      state.level = state.role === 'admin' ? 100 : Math.min(100, Math.max(clampLevel(p.level), computed));
      state.today = map;
      state.todayPoints = points;
      state.loaded = true;
      state.error = null;
      syncSessionLevel();
      return true;
    }).catch(function (err) {
      if (isSchemaError(err)) { cloudBroken = true; applyLocalState(); return true; }
      throw err;
    });
  }
  function cloudRecord(action, ref) {
    var s = session();
    var before = state.level;
    return reqJson('/rest/v1/rpc/' + CONFIG.rpc, {
      method: 'POST',
      token: s.token,
      body: { p_action: action, p_ref: ref }
    }).then(function (res) {
      if (Array.isArray(res)) res = res[0];
      if (!res || res.ok === false) {
        return { ok: false, reason: (res && res.reason) || 'failed', action: action, source: 'cloud' };
      }
      var exp = res.exp != null ? Math.max(0, Number(res.exp) || 0) : state.exp;
      var level = res.level != null ? clampLevel(res.level) : before;
      /* 优先使用服务端返回的结算前等级，避免首次刷新尚未完成时误报升级 */
      var prevLevel = res.prev_level != null ? clampLevel(res.prev_level) : before;
      state.source = 'cloud';
      state.exp = exp;
      state.level = level;
      state.loaded = true;
      state.error = null;
      syncSessionLevel();
      if (res.duplicate) {
        return { ok: true, duplicate: true, limit: false, gained: 0, exp: exp, level: level, prevLevel: prevLevel, action: action, source: 'cloud' };
      }
      if (res.limit) {
        return { ok: true, duplicate: false, limit: true, gained: 0, exp: exp, level: level, prevLevel: prevLevel, action: action, source: 'cloud' };
      }
      (state.today[action] || (state.today[action] = [])).push(ref);
      state.todayPoints = (Number(state.todayPoints) || 0) + (Number(res.gained) || 0);
      return {
        ok: true, duplicate: false, limit: false, gained: Number(res.gained) || 0, exp: exp, level: level, prevLevel: prevLevel,
        streak: Number(res.streak) || 0, action: action, source: 'cloud', upgraded: level > prevLevel
      };
    }).catch(function (err) {
      if (isSchemaError(err)) {
        cloudBroken = true;
        err.fallback = true;
      }
      throw err;
    });
  }

  /* ---------- 事件 ---------- */
  function snapshot() {
    return {
      source: state.source, exp: state.exp, level: state.level, role: state.role,
      today: state.today, todayPoints: state.todayPoints, loaded: state.loaded, error: state.error
    };
  }
  function emit(evt) {
    listeners.forEach(function (fn) { try { fn(evt); } catch (e) {} });
  }
  function emitReward(res) {
    emit({
      type: 'reward', action: res.action, gained: res.gained || 0, exp: res.exp, level: res.level,
      prevLevel: res.prevLevel, upgraded: !!res.upgraded, duplicate: !!res.duplicate, limit: !!res.limit,
      reason: res.reason || '', source: res.source || state.source
    });
    emit({ type: 'change', state: snapshot() });
  }

  var Tasks = {
    config: CONFIG,
    tasks: function () { return TASKS.slice(); },
    state: snapshot,
    level: function () { return state.loaded ? state.level : 0; },
    mode: function () { return state.source; },

    init: function () {
      return Tasks.refresh();
    },

    refresh: function () {
      if (canCloud()) {
        return readCloudState().then(function (ok) {
          if (!ok) { applyLocalState(); syncSessionLevel(); }
          emit({ type: 'change', state: snapshot() });
          return snapshot();
        }).catch(function (err) {
          state.error = (err && err.message) || 'network';
          if (!state.loaded) applyLocalState();
          emit({ type: 'change', state: snapshot() });
          return snapshot();
        });
      }
      applyLocalState();
      syncSessionLevel();
      emit({ type: 'change', state: snapshot() });
      return Promise.resolve(snapshot());
    },

    record: function (action, ref) {
      action = String(action || '');
      ref = canonicalRef(action, ref == null ? '' : String(ref).slice(0, 80));
      if (!TASK_MAP[action]) return Promise.resolve({ ok: false, reason: 'unknown_action' });
      if (!currentUser()) return Promise.resolve({ ok: false, reason: 'login_required' });
      if (canCloud()) {
        return cloudRecord(action, ref).catch(function (err) {
          if (err && err.fallback) {
            var r = localRecord(action, ref);
            applyLocalState(); syncSessionLevel(); emitReward(r);
            return r;
          }
          if (err && err.status === 401) return { ok: false, reason: 'login_required' };
          if (err && err.status === 403) return { ok: false, reason: 'forbidden' };
          return { ok: false, reason: 'network', message: (err && err.message) || '' };
        }).then(function (res) {
          if (res && res.ok && res.source === 'cloud') emitReward(res);
          return res;
        });
      }
      var result = localRecord(action, ref);
      applyLocalState(); syncSessionLevel(); emitReward(result);
      return Promise.resolve(result);
    },

    todayCount: function (action) {
      return (state.today && state.today[action]) ? state.today[action].length : 0;
    },
    todayPoints: function () { return Number(state.todayPoints) || 0; },

    progress: function () {
      var lv = clampLevel(state.level);
      var exp = Math.max(0, Number(state.exp) || 0);
      var out = { level: lv, exp: exp, inLevel: 0, need: 0, pct: 0, next: lv < CONFIG.maxLevel ? lv + 1 : null, remaining: 0 };
      if (lv >= CONFIG.maxLevel) { out.inLevel = CONFIG.expPerLevel; out.need = 0; out.pct = 100; out.remaining = 0; return out; }
      var floorExp = (lv - 1) * CONFIG.expPerLevel;
      var threshold = lv * CONFIG.expPerLevel;
      if (exp < floorExp) {
        /* 管理员手工设定了高于经验折算的等级：只升不降，按下一等级的总经验门槛计算 */
        out.inLevel = 0;
        out.need = threshold - exp;
        out.remaining = out.need;
        out.pct = 0;
      } else {
        out.inLevel = Math.min(CONFIG.expPerLevel, exp - floorExp);
        out.need = CONFIG.expPerLevel;
        out.remaining = Math.max(0, threshold - exp);
        out.pct = Math.max(0, Math.min(100, Math.round((out.inLevel / CONFIG.expPerLevel) * 100)));
      }
      return out;
    },

    subscribe: function (fn) {
      listeners.push(fn);
      var bcHandler = function (e) { if (e && e.data && e.data.type === 'recorded') Tasks.refresh(); };
      if (bc) bc.addEventListener('message', bcHandler);
      return function () {
        listeners = listeners.filter(function (f) { return f !== fn; });
        if (bc) bc.removeEventListener('message', bcHandler);
      };
    }
  };

  window.PsycheTasks = Tasks;
})();
