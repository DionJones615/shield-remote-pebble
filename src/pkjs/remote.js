// SPDX-License-Identifier: GPL-3.0-only
'use strict';

var KEYS = {1: 85, 2: 24, 3: 25, 4: 164, 5: 19, 6: 20, 7: 21, 8: 22,
  9: 23, 10: 4, 11: 3, 12: 89, 13: 90, 14: 26};
var APPS = [
  {id: 1, name: 'Kodi', package: 'org.xbmc.kodi'},
  {id: 2, name: 'Netflix', package: 'com.netflix.ninja'},
  {id: 3, name: 'YouTube', package: 'com.google.android.youtube.tv'},
  {id: 4, name: 'Prime Video', package: 'com.amazon.amazonvideo.livingroom'},
  {id: 5, name: 'Disney+', package: 'com.disney.disneyplus'},
  {id: 6, name: 'Spotify', package: 'com.spotify.tv.android'},
  {id: 7, name: 'Settings', package: 'com.android.tv.settings'},
  // The stable distributed SmartTube flavor uses this package ID.
  {id: 8, name: 'SmartTube', package: 'org.smarttube.stable'}
];
var MAX_APPS = 12;
var MAX_ENABLED = 8;
var MAX_LABEL_BYTES = 20;
var MAX_TVS = 8;
// Selection actions are SELECT_TV_FIRST + (TV id - 1); the watch encodes the
// target in Action so the AppMessage needs no extra target field.
var TV_SELECT_FIRST = 210;
var STATUS = {configured: 1, missing: 2, online: 3, asleep: 4,
  unreachable: 5, adb: 6, denied: 7, invalid: 8, timeout: 9, rejected: 10};
var TIMEOUT = 2600;

function bytes(value) {
  return unescape(encodeURIComponent(value)).length;
}

function validPackage(value) {
  return typeof value === 'string' &&
    /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(value) &&
    value.length <= 160;
}

function validLabel(value) {
  return typeof value === 'string' && value === value.trim() && value.length > 0 &&
    !/[\u0000-\u001f\u007f;:]/.test(value) && bytes(value) <= MAX_LABEL_BYTES;
}

function validHost(value) {
  if (typeof value !== 'string') return false;
  var parts = value.trim().split('.');
  if (parts.length !== 4 || !parts.every(function (part) {
    return /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255;
  })) return false;
  var first = Number(parts[0]);
  var second = Number(parts[1]);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

function builtinApps(enabled, order) {
  var byId = {};
  APPS.forEach(function (app) { byId[app.id] = app; });
  var ids = (order || []).concat(APPS.map(function (app) { return app.id; })).filter(function (id, index, list) {
    return byId[id] && list.indexOf(id) === index;
  });
  return ids.map(function (id) {
    var app = byId[id];
    return {id: app.id, name: app.name, package: app.package, enabled: enabled.indexOf(app.id) !== -1};
  });
}

function defaultConfig() {
  return {active: 1, tvs: [{id: 1, name: 'TV 1', host: '', port: 8080}], apps: builtinApps([1, 2, 3, 8])};
}

function normalizeApps(input) {
  var apps;
  if (typeof input.shortcuts === 'string') {
    if (!/^[1-7]{0,7}$/.test(input.shortcuts) || input.shortcuts.split('').some(function (id, index, list) {
      return list.indexOf(id) !== index;
    })) return null;
    var selected = input.shortcuts.split('').map(Number);
    apps = builtinApps(selected, selected);
  } else if (Array.isArray(input.apps)) {
    if (input.apps.length < APPS.length || input.apps.length > MAX_APPS) return null;
    apps = [];
    var ids = {};
    for (var i = 0; i < input.apps.length; i++) {
      var app = input.apps[i];
      if (!app || !Number.isInteger(app.id) || app.id < 1 || app.id > MAX_APPS || ids[app.id] ||
          typeof app.enabled !== 'boolean' || !validLabel(app.name) || !validPackage(app.package)) return null;
      if (app.id <= APPS.length && app.name !== APPS[app.id - 1].name) return null;
      ids[app.id] = true;
      apps.push({id: app.id, name: app.name, package: app.package, enabled: app.enabled});
    }
    for (var builtin = 1; builtin <= APPS.length; builtin++) if (!ids[builtin]) return null;
  } else return null;
  if (apps.filter(function (app) { return app.enabled; }).length > MAX_ENABLED) return null;
  return apps;
}

function normalizeTvs(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_TVS) return null;
  var tvs = [];
  var ids = {};
  for (var i = 0; i < input.length; i++) {
    var tv = input[i];
    if (!tv || typeof tv !== 'object' || !Number.isInteger(tv.id) || tv.id < 1 || tv.id > MAX_TVS ||
        ids[tv.id] || !validLabel(tv.name)) return null;
    var host = typeof tv.host === 'string' ? tv.host.trim() : '';
    var port = String(tv.port).trim();
    if (!validHost(host)) return null;
    if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) return null;
    ids[tv.id] = true;
    tvs.push({id: tv.id, name: tv.name, host: host, port: Number(port)});
  }
  return tvs;
}

function migrateConfig(input) {
  if (!input || typeof input !== 'object') return input;
  var result = input;
  var changed = false;
  if (!Array.isArray(result.tvs) && typeof result.host === 'string') {
    var legacy = {active: 1, tvs: [{id: 1, name: 'TV 1', host: result.host, port: result.port}]};
    if (result.apps !== undefined) legacy.apps = result.apps;
    if (result.shortcuts !== undefined) legacy.shortcuts = result.shortcuts;
    result = legacy;
    changed = true;
  }
  if (Array.isArray(result.apps)) {
    var appsChanged = false;
    var apps = result.apps.map(function (app) {
      if (!app || app.id !== 7 || app.package !== 'com.android.settings') return app;
      appsChanged = true;
      var corrected = {};
      Object.keys(app).forEach(function (key) { corrected[key] = app[key]; });
      corrected.package = 'com.android.tv.settings';
      return corrected;
    });
    if (appsChanged) {
      var migrated = {};
      Object.keys(result).forEach(function (key) { migrated[key] = result[key]; });
      migrated.apps = apps;
      result = migrated;
      changed = true;
    }
  }
  return changed ? result : input;
}

function config(input) {
  var migrated = migrateConfig(input);
  if (!migrated || typeof migrated !== 'object' || !Array.isArray(migrated.tvs)) return null;
  var tvs = normalizeTvs(migrated.tvs);
  if (!tvs) return null;
  var active = migrated.active;
  var known = false;
  for (var i = 0; i < tvs.length; i++) if (tvs[i].id === active) known = true;
  if (!Number.isInteger(active) || !known) return null;
  var apps = normalizeApps(migrated);
  if (!apps) return null;
  return {active: active, tvs: tvs, apps: apps};
}

function activeTv(settings) {
  if (!settings || !Array.isArray(settings.tvs)) return null;
  for (var i = 0; i < settings.tvs.length; i++) if (settings.tvs[i].id === settings.active) return settings.tvs[i];
  return null;
}

function selectTarget(action) {
  if (!Number.isInteger(action) || action < TV_SELECT_FIRST || action >= TV_SELECT_FIRST + MAX_TVS) return 0;
  return action - TV_SELECT_FIRST + 1;
}

function wireShortcuts(settings) {
  if (!settings) return '';
  return settings.apps.filter(function (app) { return app.enabled; }).map(function (app) {
    return app.id + ':' + app.name;
  }).join(';');
}

function wireTvs(settings) {
  if (!settings || !Array.isArray(settings.tvs)) return '';
  return settings.tvs.map(function (tv) { return tv.id + ':' + tv.name; }).join(';');
}

function route(action, settings) {
  if (!Number.isInteger(action)) return null;
  if (action === 0) return {method: 'GET', path: '/api/state'};
  if (Object.prototype.hasOwnProperty.call(KEYS, action)) return {method: 'POST', path: '/api/key/' + KEYS[action]};
  if (action >= 101 && action <= 100 + MAX_APPS) {
    var apps = settings && settings.apps ? settings.apps : builtinApps(APPS.map(function (app) { return app.id; }));
    var app = apps.filter(function (entry) { return entry.id === action - 100 && entry.enabled; })[0];
    return app ? {method: 'POST', path: '/api/launch/' + encodeURIComponent(app.package)} : null;
  }
  return null;
}

function foreground(value) {
  if (!validPackage(value)) return '';
  for (var i = 0; i < APPS.length; i++) if (value === APPS[i].package) return APPS[i].name;
  if (/^com\.(google\.android\.tvlauncher|android\.tv\.launcher|google\.android\.apps\.tv\.launcherx)$/.test(value)) return 'Android TV home';
  return value.slice(0, 40);
}

function decode(status, body, state) {
  if (status === 0) return {code: STATUS.unreachable};
  if (status === 401 || status === 403) return {code: STATUS.denied};
  var data;
  try { data = JSON.parse(body); } catch (error) { data = null; }
  if (data && data.ok === false) {
    var disconnected = typeof data.error === 'string' && /ADB.*(?:not connected|disconnected|refused|not retained)|broken pipe/i.test(data.error);
    return {code: disconnected ? STATUS.adb : STATUS.rejected};
  }
  if (status < 200 || status >= 300) return {code: STATUS.rejected};
  if (!data || data.ok !== true) return {code: STATUS.invalid};
  if (!state) return {code: STATUS.online};
  if (data.screen !== 'ON' && data.screen !== 'OFF') return {code: STATUS.invalid};
  return {code: data.screen === 'OFF' ? STATUS.asleep : STATUS.online, app: data.screen === 'ON' ? foreground(data.app) : ''};
}

function request(settings, action, runtime, callback) {
  var endpoint = route(action, settings);
  if (!endpoint) { callback({code: STATUS.invalid}); return; }
  if (!settings) { callback({code: STATUS.missing}); return; }
  var tv = activeTv(settings);
  if (!tv) { callback({code: STATUS.missing}); return; }
  var url = 'http://' + tv.host + ':' + tv.port + endpoint.path;
  var done = false;
  var abort;
  var timer = runtime.setTimeout(function () { finish({code: STATUS.timeout}); if (abort) abort(); }, TIMEOUT);
  function finish(result) { if (done) return; done = true; runtime.clearTimeout(timer); callback(result); }
  function response(status, body) { finish(decode(status, body, action === 0)); }
  function failed() { finish({code: STATUS.unreachable}); }
  try {
    if (runtime.fetch && runtime.AbortController) {
      var controller = new runtime.AbortController();
      abort = function () { controller.abort(); };
      runtime.fetch(url, {method: endpoint.method, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal}).then(function (reply) {
        return reply.text().then(function (body) { response(reply.status, body); });
      }).catch(failed);
    } else {
      var xhr = new runtime.XMLHttpRequest();
      xhr.open(endpoint.method, url, true); abort = function () { xhr.abort(); };
      xhr.onload = function () { if (xhr.responseURL && xhr.responseURL !== url) failed(); else response(xhr.status, xhr.responseText); };
      xhr.onerror = failed; xhr.send();
    }
  } catch (error) { failed(); }
}

module.exports = {APPS: APPS, MAX_APPS: MAX_APPS, MAX_ENABLED: MAX_ENABLED, MAX_LABEL_BYTES: MAX_LABEL_BYTES,
  MAX_TVS: MAX_TVS, TV_SELECT_FIRST: TV_SELECT_FIRST,
  STATUS: STATUS, defaultConfig: defaultConfig, migrateConfig: migrateConfig, config: config, validHost: validHost, validPackage: validPackage,
  _bytes: bytes, _validLabel: validLabel, _builtinApps: builtinApps, _normalizeApps: normalizeApps,
  normalizeTvs: normalizeTvs, activeTv: activeTv, selectTarget: selectTarget,
  wireShortcuts: wireShortcuts, wireTvs: wireTvs, route: route, decode: decode, request: request};
