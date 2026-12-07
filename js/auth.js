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
      try {
        var raw = localStorage.getItem(SESSION_LOCAL) || sessionStorage.getItem(SESSION_TEMP);
        if (!raw) return null;
        return (JSON.parse(raw) || {}).token || null;
      } catch (e) { return null; }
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
      try {
        localStorage.removeItem(SESSION_LOCAL);
        sessionStorage.removeItem(SESSION_TEMP);
      } catch (e) {}
      if (CONFIG.mode === 'api') {
        var token = this.token();
        if (token) {
          apiFetch(CONFIG.logoutPath, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + token }
          }).catch(function () {});
        }
      }
    },

    count: function () { return accounts().length; }
  };

  window.PSYCHE_AUTH_CONFIG = CONFIG;
  window.Auth = Auth;
})();
