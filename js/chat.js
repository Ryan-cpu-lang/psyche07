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
    if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey) return false;
    var s = readCloudSession();
    if (CONFIG.mode === 'cloud') return true;
    return !!(s && s.token);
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
