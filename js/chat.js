/* ============================================================
   内网通讯 · B 区值班频道
   ------------------------------------------------------------
   两种模式：
   · local  —— 浏览器本地频道（localStorage + BroadcastChannel），无需数据库
   · cloud  —— 走 Supabase 的 messages 表（需要先跑 supabase/chat.sql）

   默认 auto：检测到云端登录会话（psyche.login.session.v2）且配置了
   Supabase 时使用云端，否则自动退回本地频道。
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    mode: 'auto',                       // 'auto' | 'local' | 'cloud'
    supabaseUrl: 'https://nxncqhyxjcoyarftnorp.supabase.co',
    supabaseKey: 'sb_publishable_2DYilcVxkEzAZ1xI9yKByg_0awbx_Pp',
    table: 'messages',
    channel: 'b-sector',
    pollMs: 5000,
    localKey: 'psyche.chat.local.v1'
  };

  var BC_NAME = 'psyche-chat-local';
  var bc = null;
  try { if ('BroadcastChannel' in window) bc = new BroadcastChannel(BC_NAME); } catch (e) {}

  function readCloudSession() {
    try {
      var raw = localStorage.getItem('psyche.login.session.v2') || sessionStorage.getItem('psyche.login.tmp.v2');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function localUser() {
    try {
      if (window.Auth && Auth.current()) {
        var a = Auth.current();
        return { id: a.id, name: a.name || a.id, level: a.level || 1 };
      }
    } catch (e) {}
    return { id: 'guest', name: '访客终端', level: 1 };
  }

  function identity() {
    var s = readCloudSession();
    if (s && s.user) {
      return { id: s.user.id || 'cloud', name: s.user.name || s.user.id || '云端观测员', level: s.user.level || 1 };
    }
    return localUser();
  }

  function cloudAllowed() {
    if (CONFIG.mode === 'local') return false;
    return !!(CONFIG.supabaseUrl && CONFIG.supabaseKey);
  }

  function cloudHeaders() {
    var s = readCloudSession();
    var token = (s && s.token) || CONFIG.supabaseKey;
    return {
      apikey: CONFIG.supabaseKey,
      Authorization: 'Bearer ' + token
    };
  }

  function api(path, options) {
    options = options || {};
    var headers = Object.assign({}, cloudHeaders(), options.headers || {});
    return fetch(CONFIG.supabaseUrl.replace(/\/$/, '') + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    }).then(function (res) {
      if (!res.ok) {
        var err = new Error('cloud request failed: ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json().catch(function () { return null; });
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
    var seeded = CHAT_SEED.map(function (m, i) {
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

  /* ---------- 私聊（direct_messages） ---------- */
  var uidCache = null;

  function myUid() {
    if (uidCache) return Promise.resolve(uidCache);
    var s = readCloudSession();
    if (s && s.user && s.user.uid) { uidCache = s.user.uid; return Promise.resolve(uidCache); }
    if (!s || !s.token) return Promise.reject({ code: 'login_required' });
    return fetch(CONFIG.supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
      headers: { apikey: CONFIG.supabaseKey, Authorization: 'Bearer ' + s.token }
    }).then(function (res) {
      if (!res.ok) throw { code: 'login_required' };
      return res.json();
    }).then(function (u) {
      uidCache = u.id;
      return uidCache;
    }).catch(function () { throw { code: 'login_required' }; });
  }

  function normalizeDM(row, me) {
    return {
      id: 'dm-' + row.id,
      kind: 'msg',
      author: row.sender_id === me ? '我' : (row.sender_name || '对方'),
      level: 1,
      text: row.content,
      at: row.created_at,
      own: row.sender_id === me
    };
  }

  /* ---------- 对外接口 ---------- */
  var effectiveMode = cloudAllowed() ? 'cloud' : 'local';
  var pollTimer = null;
  var listeners = [];

  function emit(events) {
    listeners.forEach(function (fn) { try { fn(events); } catch (e) {} });
  }

  var Chat = {
    config: CONFIG,
    identity: identity,
    timeText: timeText,
    mode: function () { return effectiveMode; },

    load: function () {
      if (effectiveMode === 'cloud') {
        return api('/rest/v1/' + CONFIG.table +
          '?select=*&channel=eq.' + encodeURIComponent(CONFIG.channel) + '&order=created_at.asc&limit=100')
          .then(function (rows) {
            return { mode: 'cloud', messages: (rows || []).map(normalize) };
          })
          .catch(function () {
            effectiveMode = 'local';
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
        return api('/rest/v1/' + CONFIG.table, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: { channel: CONFIG.channel, author: me.name, level: me.level, content: content }
        }).then(function (rows) {
          var row = rows && rows[0];
          return { mode: 'cloud', message: normalize(row || { author: me.name, level: me.level, content: content, created_at: Date.now() }) };
        }).catch(function (err) {
          throw { code: 'cloud_failed', status: err.status, message: '云端频道不可用，已切换到本地频道。' };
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

    members: function () {
      return api('/rest/v1/profiles?select=id,username,minecraft_name&order=username.asc&limit=100')
        .then(function (rows) {
          return (rows || []).map(function (r) {
            return { id: r.id, name: r.minecraft_name || r.username || '未知观测员', username: r.username || '' };
          });
        });
    },

    loadDM: function (otherId) {
      return myUid().then(function (me) {
        var q = '/rest/v1/direct_messages?select=*&or=(and(sender_id.eq.' + me + ',recipient_id.eq.' + otherId + '),and(sender_id.eq.' + otherId + ',recipient_id.eq.' + me + '))&order=created_at.asc&limit=300';
        return api(q).then(function (rows) {
          return { mode: 'cloud', messages: (rows || []).map(function (r) { return normalizeDM(r, me); }) };
        });
      }).catch(function (err) {
        if (err && (err.code === 'login_required' || err.status === 401 || err.status === 403)) {
          throw { code: 'login_required' };
        }
        throw { code: 'dm_table_missing' };
      });
    },

    sendDM: function (otherId, text) {
      var content = String(text || '').trim().slice(0, 500);
      if (!content) return Promise.reject({ code: 'empty' });
      var me = identity();
      return myUid().then(function (uid) {
        return api('/rest/v1/direct_messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: { sender_id: uid, recipient_id: otherId, sender_name: me.name, content: content }
        }).then(function (rows) {
          return { mode: 'cloud', message: normalizeDM(rows && rows[0] || { id: Date.now(), sender_id: uid, sender_name: me.name, content: content, created_at: Date.now() }, uid) };
        });
      }).catch(function (err) {
        if (err && (err.code === 'login_required' || err.status === 401 || err.status === 403)) {
          throw { code: 'login_required' };
        }
        throw { code: 'dm_table_missing', message: '私信表尚未创建，请先运行 supabase/direct-messages.sql' };
      });
    },

    pushLocal: pushLocal,
    loadLocal: loadLocal,

    subscribe: function (fn) {
      listeners.push(fn);
      if (!pollTimer) {
        pollTimer = setInterval(function () {
          if (effectiveMode !== 'cloud') return;
          api('/rest/v1/' + CONFIG.table +
            '?select=*&channel=eq.' + encodeURIComponent(CONFIG.channel) + '&order=created_at.asc&limit=100')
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
