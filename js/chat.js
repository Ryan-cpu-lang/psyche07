/* ============================================================
   通讯频道 · 公共大厅 + 用户私信（Supabase）
   ------------------------------------------------------------
   · 公共频道  messages      所有人可读；登录后可发；管理员可删
   · 用户私信  direct_messages  只有收发双方可读
   · 成员目录  profiles      匿名可读（用于成员列表 / 等级 / 禁言状态）

   设计要点：
   1. 成员列表始终「匿名 + 带 token」两次拉取后合并，避免某些
      RLS 策略下登录用户只能读到自己的那一行。
   2. 私信里的 sender_id 一律用 /auth/v1/user 返回的真实 uid，
      不再信任本地会话里可能过期的 user.uid；403 时自动重取重试。
   3. 所有错误都带 status / detail，界面可以显示真正原因。
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    mode: 'auto',                       // 'auto' | 'local' | 'cloud'
    supabaseUrl: 'https://nxncqhyxjcoyarftnorp.supabase.co',
    supabaseKey: 'sb_publishable_2DYilcVxkEzAZ1xI9yKByg_0awbx_Pp',
    table: 'messages',
    dmTable: 'direct_messages',
    profiles: 'profiles',
    channel: 'b-sector',
    pollMs: 5000,
    localKey: 'psyche.chat.local.v1'
  };

  var BC_NAME = 'psyche-chat-local';
  var bc = null;
  try { if ('BroadcastChannel' in window) bc = new BroadcastChannel(BC_NAME); } catch (e) {}

  /* ---------- 会话 ---------- */
  function readCloudSession() {
    try {
      var raw = localStorage.getItem('psyche.login.session.v2') || sessionStorage.getItem('psyche.login.tmp.v2');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  /* 与 app.js 的 userLevel() 对齐：API KEY 解锁或数据库 admin，聊天等级都按 Lv100 */
  function adminOverride() {
    try { return localStorage.getItem('psyche.admin.v1') === '1'; } catch (e) { return false; }
  }
  function cleanLevel(v) {
    var n = Math.round(Number(v) || 1);
    return Math.max(1, Math.min(100, n));
  }
  function ownLevel(level, role) {
    if (role === 'admin' || adminOverride()) return 100;
    return cleanLevel(level);
  }
  function profileLevel(u) {
    if (!u) return 1;
    if (u.role === 'admin') return 100;
    return cleanLevel(u.level);
  }

  function localUser() {
    try {
      if (window.Auth && Auth.current()) {
        var a = Auth.current();
        return { id: a.id, name: a.name || a.id, level: ownLevel(a.level, a.role), role: a.role || 'member' };
      }
    } catch (e) {}
    return { id: 'guest', name: '访客终端', level: 1 };
  }

  function identity() {
    var s = readCloudSession();
    if (s && s.user) {
      var role = s.user.role || 'member';
      return {
        id: s.user.id || s.user.uid || 'cloud',
        name: s.user.name || s.user.id || '云端观测员',
        level: ownLevel(s.user.level, role),
        role: role,
        uid: s.user.uid || ''
      };
    }
    return localUser();
  }

  function cloudAllowed() {
    if (CONFIG.mode === 'local') return false;
    return !!(CONFIG.supabaseUrl && CONFIG.supabaseKey);
  }

  function headers(authMode) {
    var h = { apikey: CONFIG.supabaseKey };
    var s = readCloudSession();
    if (authMode === 'anon' || !s || !s.token) {
      h.Authorization = 'Bearer ' + CONFIG.supabaseKey;
    } else {
      h.Authorization = 'Bearer ' + s.token;
    }
    return h;
  }

  function baseUrl() { return CONFIG.supabaseUrl.replace(/\/$/, ''); }

  /* 统一请求：抛出的错误带 status / detail，便于界面展示真正原因 */
  function req(path, options, authMode) {
    options = options || {};
    var h = headers(authMode);
    if (options.headers) {
      Object.keys(options.headers).forEach(function (k) { h[k] = options.headers[k]; });
    }
    var body = options.body;
    if (body && typeof body !== 'string') body = JSON.stringify(body);
    return fetch(baseUrl() + path, {
      method: options.method || 'GET',
      headers: h,
      body: body
    }).then(function (res) {
      return res.text().then(function (text) {
        var parsed = null;
        if (text) { try { parsed = JSON.parse(text); } catch (e) { parsed = text; } }
        if (!res.ok) {
          var detail = '';
          if (parsed && typeof parsed === 'object') {
            detail = parsed.message || parsed.hint || parsed.details || parsed.error_description || '';
          } else if (typeof parsed === 'string') {
            detail = parsed;
          }
          var err = new Error('HTTP ' + res.status + (detail ? ' · ' + detail : ''));
          err.status = res.status;
          err.detail = detail;
          err.code = (parsed && parsed.code) || (parsed && parsed.error_code) || res.status;
          throw err;
        }
        if (res.status === 204) return null;
        return parsed;
      });
    });
  }

  function timeText(at) {
    if (!at) return '--:--';
    if (/^\d{2}:\d{2}$/.test(at)) return at;
    var d = new Date(at);
    if (isNaN(d.getTime())) return '--:--';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function normalize(row) {
    return {
      id: row.id || ('c-' + Math.random().toString(36).slice(2)),
      kind: row.kind === 'system' ? 'system' : 'msg',
      author: row.author || row.username || '未知终端',
      level: row.level || row.permission_level || 1,
      text: row.content || row.text || '',
      at: row.created_at || row.at || Date.now()
    };
  }

  /* ---------- 本地频道 ---------- */
  function loadLocal() {
    try {
      var raw = localStorage.getItem(CONFIG.localKey);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) return arr;
      }
    } catch (e) {}
    var seeded = (window.CHAT_SEED || []).map(function (m, i) {
      return { id: 'seed-' + i, kind: m.kind, author: m.author, level: m.level, text: m.text, at: m.at };
    });
    saveLocal(seeded);
    return seeded;
  }

  function saveLocal(list) {
    try { localStorage.setItem(CONFIG.localKey, JSON.stringify(list.slice(-200))); } catch (e) {}
  }

  function pushLocal(msg) {
    var list = loadLocal();
    list.push(msg);
    saveLocal(list);
    if (bc) { try { bc.postMessage({ type: 'message', msg: msg }); } catch (e) {} }
    return msg;
  }

  /* ---------- 身份（uid / 角色） ---------- */
  var uidCache = null;   // { token, uid }

  /* 用 token 向 Supabase 校验并取真实 uid；网络失败时退回会话里的 uid */
  function myUid(force) {
    var s = readCloudSession();
    if (!s || !s.token) return Promise.reject({ code: 'login_required' });
    if (!force && uidCache && uidCache.token === s.token) return Promise.resolve(uidCache.uid);
    return req('/auth/v1/user', {}, 'token').then(function (u) {
      if (!u || !u.id) throw { code: 'login_required' };
      uidCache = { token: s.token, uid: u.id };
      return u.id;
    }).catch(function () {
      if (s.user && s.user.uid) {
        uidCache = { token: s.token, uid: s.user.uid };
        return s.user.uid;
      }
      throw { code: 'login_required' };
    });
  }

  function myRole() {
    return myUid().then(function (uid) {
      function query(cols) {
        return req('/rest/v1/' + CONFIG.profiles + '?select=' + cols + '&id=eq.' + encodeURIComponent(uid), {}, 'token');
      }
      return query('id,role,level,muted_until')
        .catch(function () { return query('id,role,level'); })
        .then(function (rows) {
          var r = rows && rows[0];
          var muted = false;
          if (r && r.muted_until) {
            var t = new Date(r.muted_until).getTime();
            muted = !isNaN(t) && t > Date.now();
          }
          return {
            uid: uid,
            role: (r && r.role) || 'member',
            level: Number(r && r.level) || 1,
            muted: muted
          };
        });
    });
  }

  /* ---------- 成员目录 ---------- */
  function profilesPath(withMute) {
    return '/rest/v1/' + CONFIG.profiles +
      '?select=id,username,minecraft_name,role,level' + (withMute ? ',muted_until' : '') +
      '&order=username.asc&limit=200';
  }

  /* 先尝试带 muted_until 查询（管理功能 SQL 跑过才有），失败则退回基础字段 */
  function fetchProfiles(authMode) {
    return req(profilesPath(true), {}, authMode).catch(function () {
      return req(profilesPath(false), {}, authMode);
    });
  }

  function members() {
    var withToken = fetchProfiles('token').catch(function () { return []; });
    var withAnon = fetchProfiles('anon').catch(function () { return []; });
    return Promise.all([withToken, withAnon]).then(function (parts) {
      var map = {}, order = [];
      parts.forEach(function (rows) {
        (rows || []).forEach(function (r) {
          if (!r || !r.id) return;
          if (!map[r.id]) {
            map[r.id] = r;
            order.push(r.id);
          } else if (map[r.id].muted_until === undefined && r.muted_until !== undefined) {
            map[r.id].muted_until = r.muted_until;
          }
        });
      });
      return order.map(function (id) {
        var r = map[id];
        return {
          id: r.id,
          name: r.minecraft_name || r.username || '未知观测员',
          username: r.username || '',
          role: r.role || 'member',
          level: Number(r.level) || 1,
          mutedUntil: r.muted_until || null
        };
      });
    });
  }

  /* ---------- 私信 ---------- */
  /* 是否支持 sender_level 列：首次遇到旧表结构（未跑 dm-sender-level.sql）时置为 false，避免每次发送都先失败一次 */
  var senderLevelSupported = true;

  /* 旧表没有 sender_level 时按 profiles.level 兜底；新表 / 迁移后存发送时的显示等级 */
  function normalizeDM(row, me, levels) {
    var own = row.sender_id === me;
    var stored = Number(row.sender_level) || 0;
    var lv = 1;
    if (own) {
      /* 自己：始终取当前有效等级（API KEY 解锁也按 100），并保留已存的管理员发送等级 */
      lv = Math.max(stored, Number(identity().level) || 1);
    } else if (stored > 1) {
      lv = cleanLevel(stored);
    } else if (levels && levels[row.sender_id] != null) {
      lv = cleanLevel(levels[row.sender_id]);
    } else if (stored) {
      lv = stored;
    }
    return {
      id: 'dm-' + row.id,
      rawId: row.id,
      kind: 'msg',
      author: own ? '我' : (row.sender_name || '对方'),
      level: lv,
      text: row.content,
      at: row.created_at,
      own: own
    };
  }

  /* uid -> level 映射；profiles 读不到时返回空表，不影响私信本身 */
  function levelLookup() {
    return members().catch(function () { return []; }).then(function (list) {
      var map = {};
      (list || []).forEach(function (u) { map[u.id] = profileLevel(u); });
      var me = identity();
      if (me && me.uid && map[me.uid] == null) map[me.uid] = Number(me.level) || 1;
      return map;
    });
  }

  function dmError(err) {
    if (!err) return { code: 'dm_failed' };
    if (err.code === 'login_required') return { code: 'login_required' };
    if (err.status === 404) return { code: 'dm_table_missing', status: 404 };
    if (err.status === 401) return { code: 'login_required', status: 401 };
    if (err.status === 403 || err.code === '42501') {
      return { code: 'rls_denied', status: err.status || 403, detail: err.detail || '' };
    }
    return { code: 'dm_failed', status: err.status, detail: err.detail || '' };
  }

  /* ---------- 对外接口 ---------- */
  var effectiveMode = cloudAllowed() ? 'cloud' : 'local';
  var pollTimer = null;
  var listeners = [];

  function emit(events) {
    listeners.forEach(function (fn) { try { fn(events); } catch (e) {} });
  }

  function modError(err) {
    if (err && (err.status === 403 || err.code === '42501')) return { code: 'not_admin', status: 403 };
    return { code: 'mod_failed', status: err && err.status, detail: err && err.detail };
  }

  var Chat = {
    config: CONFIG,
    identity: identity,
    timeText: timeText,
    mode: function () { return effectiveMode; },

    /* 公共频道 */
    load: function () {
      if (effectiveMode === 'cloud') {
        return req('/rest/v1/' + CONFIG.table +
          '?select=*&channel=eq.' + encodeURIComponent(CONFIG.channel) + '&order=created_at.asc&limit=200')
          .then(function (rows) {
            return { mode: 'cloud', messages: (rows || []).map(normalize) };
          })
          /* 只把这一次结果降级为本地缓存，不永久切换模式：网络恢复后下一轮轮询会自动回到云端 */
          .catch(function () {
            return { mode: 'local', messages: loadLocal() };
          });
      }
      return Promise.resolve({ mode: 'local', messages: loadLocal() });
    },

    send: function (text) {
      var me = identity();
      var content = String(text || '').trim().slice(0, 300);
      if (!content) return Promise.reject({ code: 'empty' });

      if (effectiveMode === 'cloud') {
        var sess = readCloudSession();
        if (!sess || !sess.token) return Promise.reject({ code: 'login_required' });
        return req('/rest/v1/' + CONFIG.table, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: { channel: CONFIG.channel, author: me.name, level: me.level, content: content }
        }).then(function (rows) {
          var row = rows && rows[0];
          return { mode: 'cloud', message: normalize(row || { author: me.name, level: me.level, content: content, created_at: Date.now() }) };
        }).catch(function (err) {
          if (err && (err.status === 401 || err.status === 403 || err.code === '42501')) {
            throw { code: 'rls_denied', status: err.status, detail: err.detail || '' };
          }
          throw { code: 'cloud_failed', status: err && err.status, message: '云端频道不可用。' };
        });
      }

      var msg = {
        id: 'local-' + Date.now(),
        kind: 'msg',
        author: me.name,
        level: me.level,
        text: content,
        at: Date.now()
      };
      pushLocal(msg);
      return Promise.resolve({ mode: 'local', message: msg });
    },

    canPost: function () {
      var s = readCloudSession();
      return !!(s && s.token);
    },

    /* 成员 / 身份 */
    members: members,
    myUid: myUid,
    myRole: myRole,

    /* 私信 */
    loadDM: function (otherId) {
      return myUid().then(function (me) {
        var uid = encodeURIComponent(me);
        var other = encodeURIComponent(otherId);
        var q = '/rest/v1/' + CONFIG.dmTable + '?select=*&or=(and(sender_id.eq.' + uid +
          ',recipient_id.eq.' + other + '),and(sender_id.eq.' + other + ',recipient_id.eq.' + uid +
          '))&order=created_at.asc&limit=300';
        return req(q).then(function (rows) {
          return levelLookup().then(function (levels) {
            return { mode: 'cloud', messages: (rows || []).map(function (r) { return normalizeDM(r, me, levels); }) };
          });
        });
      }).catch(function (err) { throw dmError(err); });
    },

    sendDM: function (otherId, text) {
      var content = String(text || '').trim().slice(0, 500);
      if (!content) return Promise.reject({ code: 'empty' });
      var me = identity();

      function attempt(uid) {
        var payload = { sender_id: uid, recipient_id: otherId, sender_name: me.name, content: content };
        if (senderLevelSupported) payload.sender_level = me.level;
        function post(body) {
          return req('/rest/v1/' + CONFIG.dmTable, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: body
          });
        }
        /* 还没跑 dm-sender-level.sql 时列不存在：自动降级，不影响发送 */
        return post(payload).catch(function (err) {
          if (err && err.status === 400 && /sender_level|schema cache/i.test((err.detail || '') + ' ' + (err.message || ''))) {
            senderLevelSupported = false;
            var fallback = {};
            Object.keys(payload).forEach(function (k) { if (k !== 'sender_level') fallback[k] = payload[k]; });
            return post(fallback);
          }
          throw err;
        }).then(function (rows) {
          return {
            mode: 'cloud',
            message: normalizeDM(rows && rows[0] || {
              id: Date.now(), sender_id: uid, sender_name: me.name, content: content, created_at: Date.now()
            }, uid, (function () { var m = {}; m[uid] = Number(me.level) || 1; return m; })())
          };
        });
      }

      return myUid().then(attempt).catch(function (err) {
        /* 403 常见原因：本地缓存的 uid 与 token 对应的 uid 不一致，重取一次再试 */
        if (err && (err.status === 401 || err.status === 403)) {
          return myUid(true).then(attempt);
        }
        throw err;
      }).catch(function (err) { throw dmError(err); });
    },

    /* 管理员：删除单条公共消息 */
    deleteMessage: function (id) {
      return req('/rest/v1/' + CONFIG.table + '?id=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
      }).then(function () { return true; }).catch(function (err) { throw modError(err); });
    },

    /* 管理员：清空公共频道 */
    clearChannel: function () {
      return req('/rest/v1/' + CONFIG.table + '?channel=eq.' + encodeURIComponent(CONFIG.channel), {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
      }).then(function () { return true; }).catch(function (err) { throw modError(err); });
    },

    /* 管理员：禁言 / 解除禁言（until 为 ISO 时间，null = 解除） */
    setMute: function (uid, until) {
      return req('/rest/v1/' + CONFIG.profiles + '?id=eq.' + encodeURIComponent(uid), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: { muted_until: until }
      }).then(function (rows) { return (rows && rows[0]) || null; })
        .catch(function (err) { throw modError(err); });
    },

    isMuted: function (member) {
      if (!member || !member.mutedUntil) return false;
      var t = new Date(member.mutedUntil).getTime();
      return !isNaN(t) && t > Date.now();
    },

    pushLocal: pushLocal,
    loadLocal: loadLocal,

    subscribe: function (fn) {
      listeners.push(fn);
      if (!pollTimer) {
        pollTimer = setInterval(function () {
          if (effectiveMode !== 'cloud') return;
          req('/rest/v1/' + CONFIG.table +
            '?select=*&channel=eq.' + encodeURIComponent(CONFIG.channel) + '&order=created_at.asc&limit=200')
            .then(function (rows) { emit({ type: 'sync', messages: (rows || []).map(normalize) }); })
            .catch(function () {});
        }, CONFIG.pollMs);
      }
      var bcHandler = function (e) {
        if (e && e.data && e.data.type === 'message') emit({ type: 'append', message: e.data.msg });
      };
      var storageHandler = function (e) {
        if (e.key === CONFIG.localKey) emit({ type: 'reload' });
      };
      if (bc) bc.addEventListener('message', bcHandler);
      window.addEventListener('storage', storageHandler);
      return function () {
        listeners = listeners.filter(function (f) { return f !== fn; });
        if (bc) bc.removeEventListener('message', bcHandler);
        window.removeEventListener('storage', storageHandler);
      };
    }
  };

  window.PsycheChat = Chat;
})();
