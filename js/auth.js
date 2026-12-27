/* ============================================================
   身份核验模块（演示版）
   ------------------------------------------------------------
   默认使用浏览器本地账户，方便直接演示；
   接入云端数据库时，把 CONFIG.mode 改成 'api'，并填好 apiBase 与接口路径即可。
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    mode: 'local',                       // 'local' = 本地演示账户；'api' = 调用你的云端接口
    apiBase: '',                         // 例如 'https://your-server.com'
    loginPath: '/api/auth/login',        // POST { id, password } -> { token, user }
    registerPath: '/api/auth/register',  // POST { id, name, password } -> { token, user }
    mePath: '/api/auth/me',              // GET  Authorization: Bearer <token> -> { user }
    logoutPath: '/api/auth/logout'       // POST Authorization: Bearer <token>
  };

  var ACC_KEY = 'psyche.accounts.v1';
  var SESSION_LOCAL = 'psyche.session.v1';
  var SESSION_TEMP = 'psyche.session.tmp.v1';

  /* ---------- 云端会话（由 login.html 写入，同域共享） ---------- */
  var CLOUD_SESSION_LOCAL = 'psyche.login.session.v2';
  var CLOUD_SESSION_TEMP = 'psyche.login.tmp.v2';
  var CLOUD = {
    url: 'https://nxncqhyxjcoyarftnorp.supabase.co',
    key: 'sb_publishable_2DYilcVxkEzAZ1xI9yKByg_0awbx_Pp'
  };

  function readCloudSession() {
    try {
      var raw = localStorage.getItem(CLOUD_SESSION_LOCAL) || sessionStorage.getItem(CLOUD_SESSION_TEMP);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.user) return null;
      return s;
    } catch (e) { return null; }
  }

  function cloudSlot() {
    try {
      if (localStorage.getItem(CLOUD_SESSION_LOCAL)) return { store: localStorage, key: CLOUD_SESSION_LOCAL };
      if (sessionStorage.getItem(CLOUD_SESSION_TEMP)) return { store: sessionStorage, key: CLOUD_SESSION_TEMP };
    } catch (e) {}
    return null;
  }
  var ATTEMPT_PREFIX = 'psyche.attempt.';

  function hash(text) {
    // 仅用于本地演示的轻量散列，不要当作真实密码保护。
    var h1 = 0x811c9dc5, h2 = 0x1000193;
    var s = 'psyche-07::' + String(text);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = (h1 ^ c) * 16777619 >>> 0;
      h2 = (h2 + c * (i + 7)) * 2654435761 >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function seed() {
    var list = readJSON(ACC_KEY, null);
    if (!Array.isArray(list) || !list.length) {
      list = [{
        id: '07-DELTA',
        name: '值班员 07-Δ',
        level: 3,
        role: 'research',
        pass: hash('psyche07'),
        createdAt: '2026-01-01T00:00:00.000Z',
        seeded: true
      }];
      writeJSON(ACC_KEY, list);
    }
    return list;
  }

  function accounts() { return seed(); }

  function saveAccounts(list) { writeJSON(ACC_KEY, list); }

  function findAccount(id) {
    var key = String(id || '').trim().toLowerCase();
    return accounts().filter(function (a) { return a.id.toLowerCase() === key; })[0] || null;
  }

  function publicUser(acc) {
    return {
      id: acc.id,
      name: acc.name || acc.id,
      level: acc.level || 1,
      role: acc.role || 'observer',
      loginAt: new Date().toISOString()
    };
  }

  function apiFetch(path, options) {
    var url = CONFIG.apiBase.replace(/\/$/, '') + path;
    return fetch(url, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var err = new Error(body.message || '请求失败');
          err.code = body.code || res.status;
          throw err;
        }
        return body;
      });
    });
  }

  var Auth = {
    config: CONFIG,

    current: function () {
      var cloud = readCloudSession();
      if (cloud && cloud.user) return cloud.user;
      var raw = null;
      try { raw = localStorage.getItem(SESSION_LOCAL) || sessionStorage.getItem(SESSION_TEMP); } catch (e) {}
      if (!raw) return null;
      try {
        var s = JSON.parse(raw);
        if (!s || !s.user) return null;
        return s.user;
      } catch (e) { return null; }
    },

    token: function () {
      var cloud = readCloudSession();
      if (cloud && cloud.token) return cloud.token;
      try {
        var raw = localStorage.getItem(SESSION_LOCAL) || sessionStorage.getItem(SESSION_TEMP);
        if (!raw) return null;
        return (JSON.parse(raw) || {}).token || null;
      } catch (e) { return null; }
    },

    hasCloud: function () { return !!readCloudSession(); },

    /* 云端会话过期时自动续期；失败则清掉云端会话 */
    refreshCloud: function () {
      var cloud = readCloudSession();
      if (!cloud || !cloud.user) return Promise.resolve(false);
      if (!cloud.expiresAt || cloud.expiresAt > Date.now() + 60000) return Promise.resolve(true);
      if (!cloud.refresh) return Promise.resolve(false);

      var slot = cloudSlot();
      return fetch(CLOUD.url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': CLOUD.key },
        body: JSON.stringify({ refresh_token: cloud.refresh })
      }).then(function (res) {
        if (!res.ok) throw new Error('refresh ' + res.status);
        return res.json();
      }).then(function (d) {
        var payload = JSON.stringify({
          user: cloud.user,
          token: d.access_token,
          refresh: d.refresh_token || cloud.refresh,
          expiresAt: Date.now() + (d.expires_in || 3600) * 1000 - 30000,
          at: Date.now()
        });
        if (slot) slot.store.setItem(slot.key, payload);
        else localStorage.setItem(CLOUD_SESSION_LOCAL, payload);
        return true;
      }).catch(function () {
        try {
          localStorage.removeItem(CLOUD_SESSION_LOCAL);
          sessionStorage.removeItem(CLOUD_SESSION_TEMP);
        } catch (e) {}
        return false;
      });
    },

    /* 用当前 token 拉一次 profiles，把角色 / 等级 / 名字同步进本地会话。
       管理员在数据库改了等级后，用户刷新页面即可生效，不必退出重登。 */
    refreshProfile: function () {
      var cloud = readCloudSession();
      if (!cloud || !cloud.user || !cloud.token || !cloud.user.uid) return Promise.resolve(Auth.current());
      var uid = encodeURIComponent(cloud.user.uid);
      return fetch(CLOUD.url + '/rest/v1/profiles?select=id,username,minecraft_name,role,level&id=eq.' + uid, {
        headers: { 'apikey': CLOUD.key, 'Authorization': 'Bearer ' + cloud.token }
      }).then(function (res) {
        if (!res.ok) throw new Error('profile ' + res.status);
        return res.json();
      }).then(function (rows) {
        var p = rows && rows[0];
        if (!p) return Auth.current();
        var user = cloud.user;
        if (p.role) user.role = p.role;
        var lv = Number(p.level);
        if (lv > 0) user.level = Math.max(1, Math.min(100, Math.round(lv)));
        if (p.role === 'admin') user.level = 100;
        if (p.username) user.id = p.username;
        if (p.minecraft_name) user.name = p.minecraft_name;
        var slot = cloudSlot();
        if (slot) {
          try {
            var cur = JSON.parse(slot.store.getItem(slot.key)) || {};
            cur.user = user;
            slot.store.setItem(slot.key, JSON.stringify(cur));
          } catch (e) {}
        }
        return user;
      }).catch(function () { return Auth.current(); });
    },

    /* 任务奖励结算后，把最新等级写回本地会话，顶部等级与封存权限立即生效 */
    setLevel: function (level) {
      var lv = Math.max(1, Math.min(100, Math.round(Number(level) || 1)));
      function applyTo(sess) {
        if (!sess || !sess.user) return false;
        sess.user.level = (sess.user.role === 'admin' || sess.user.isAdmin) ? 100 : lv;
        return true;
      }
      var cloud = readCloudSession();
      if (cloud && cloud.user) {
        applyTo(cloud);
        var slot = cloudSlot();
        if (slot) {
          try {
            var cur = JSON.parse(slot.store.getItem(slot.key)) || cloud;
            cur.user = cloud.user;
            slot.store.setItem(slot.key, JSON.stringify(cur));
          } catch (e) {}
        }
      }
      var localSlots = [
        { store: localStorage, key: SESSION_LOCAL },
        { store: sessionStorage, key: SESSION_TEMP }
      ];
      localSlots.forEach(function (s) {
        try {
          var raw = s.store.getItem(s.key);
          if (!raw) return;
          var sess = JSON.parse(raw);
          if (applyTo(sess)) s.store.setItem(s.key, JSON.stringify(sess));
        } catch (e) {}
      });
      return lv;
    },

    setSession: function (user, token, remember) {
      var payload = JSON.stringify({ user: user, token: token || 'local.', at: Date.now() });
      try {
        localStorage.removeItem(SESSION_LOCAL);
        sessionStorage.removeItem(SESSION_TEMP);
        if (remember) localStorage.setItem(SESSION_LOCAL, payload);
        else sessionStorage.setItem(SESSION_TEMP, payload);
      } catch (e) {}
    },

    _attemptInfo: function (id) {
      try {
        var raw = sessionStorage.getItem(ATTEMPT_PREFIX + id);
        return raw ? JSON.parse(raw) : { count: 0, lockUntil: 0 };
      } catch (e) { return { count: 0, lockUntil: 0 }; }
    },

    _bumpAttempt: function (id, ok) {
      var info = this._attemptInfo(id);
      if (ok) info = { count: 0, lockUntil: 0 };
      else {
        info.count = (info.count || 0) + 1;
        if (info.count >= 5) { info.lockUntil = Date.now() + 30000; info.count = 0; }
      }
      try { sessionStorage.setItem(ATTEMPT_PREFIX + id, JSON.stringify(info)); } catch (e) {}
      return info;
    },

    lockedFor: function (id) {
      var info = this._attemptInfo(id);
      var left = (info.lockUntil || 0) - Date.now();
      return left > 0 ? Math.ceil(left / 1000) : 0;
    },

    login: function (id, password, remember) {
      var self = this;
      var level = self.lockedFor(id);
      if (level > 0) {
        return Promise.reject({ code: 'locked', seconds: level, attempts: 5 });
      }

      if (CONFIG.mode === 'api') {
        return apiFetch(CONFIG.loginPath, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: id, password: password })
        }).then(function (body) {
          var user = body.user || body.data && body.data.user;
          var token = body.token || body.data && body.data.token;
          self._bumpAttempt(id, true);
          self.setSession(user, token, remember);
          return user;
        }).catch(function (err) {
          var info = self._bumpAttempt(id, false);
          throw { code: err.code === 401 ? 'bad_credentials' : (err.code || 'error'), message: err.message, attempts: info.count, seconds: self.lockedFor(id) };
        });
      }

      return new Promise(function (resolve, reject) {
        var acc = findAccount(id);
        if (!acc || acc.pass !== hash(password)) {
          var info = self._bumpAttempt(id, false);
          reject({ code: 'bad_credentials', attempts: info.count, seconds: self.lockedFor(id) });
          return;
        }
        self._bumpAttempt(id, true);
        var user = publicUser(acc);
        self.setSession(user, 'local.' + acc.id + '.' + Date.now(), remember);
        resolve(user);
      });
    },

    register: function (data) {
      var self = this;
      var id = String(data.id || '').trim();
      var name = String(data.name || '').trim();
      var password = String(data.password || '');

      if (!/^[A-Za-z0-9_\-]{3,16}$/.test(id)) return Promise.reject({ code: 'bad_id' });
      if (name.length < 2 || name.length > 16) return Promise.reject({ code: 'bad_name' });
      if (password.length < 6 || password.length > 40) return Promise.reject({ code: 'bad_password' });
      if (findAccount(id)) return Promise.reject({ code: 'exists' });

      if (CONFIG.mode === 'api') {
        return apiFetch(CONFIG.registerPath, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: id, name: name, password: password })
        }).then(function (body) {
          var user = body.user || body.data && body.data.user;
          var token = body.token || body.data && body.data.token;
          self.setSession(user, token, !!data.remember);
          return user;
        }).catch(function (err) {
          throw { code: err.code || 'error', message: err.message };
        });
      }

      return new Promise(function (resolve) {
        var list = accounts();
        var acc = {
          id: id,
          name: name,
          level: 1,
          role: 'observer',
          pass: hash(password),
          createdAt: new Date().toISOString()
        };
        list.push(acc);
        saveAccounts(list);
        var user = publicUser(acc);
        self.setSession(user, 'local.' + id + '.' + Date.now(), !!data.remember);
        resolve(user);
      });
    },

    logout: function () {
      var cloud = readCloudSession();
      var localToken = this.token();
      try {
        localStorage.removeItem(SESSION_LOCAL);
        sessionStorage.removeItem(SESSION_TEMP);
        localStorage.removeItem(CLOUD_SESSION_LOCAL);
        sessionStorage.removeItem(CLOUD_SESSION_TEMP);
      } catch (e) {}
      if (cloud && cloud.token) {
        try {
          fetch(CLOUD.url + '/auth/v1/logout', {
            method: 'POST',
            headers: { 'apikey': CLOUD.key, 'Authorization': 'Bearer ' + cloud.token }
          }).catch(function () {});
        } catch (e) {}
      }
      if (CONFIG.mode === 'api' && localToken) {
        apiFetch(CONFIG.logoutPath, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + localToken }
        }).catch(function () {});
      }
    },

    count: function () { return accounts().length; }
  };

  window.PSYCHE_AUTH_CONFIG = CONFIG;
  window.Auth = Auth;
})();
