// SPDX-License-Identifier: GPL-3.0-only
'use strict';

var KEYS = {1: 85, 2: 24, 3: 25, 4: 164, 5: 19, 6: 20, 7: 21, 8: 22,
  9: 23, 10: 4, 11: 3, 12: 89, 13: 90};
var APPS = [
  ['kodi', 'Kodi', 'org.xbmc.kodi'],
  ['netflix', 'Netflix', 'com.netflix.ninja'],
  ['youtube', 'YouTube', 'com.google.android.youtube.tv'],
  ['prime', 'Prime Video', 'com.amazon.amazonvideo.livingroom'],
  ['disney', 'Disney+', 'com.disney.disneyplus'],
  ['spotify', 'Spotify', 'com.spotify.tv.android'],
  ['settings', 'Settings', 'com.android.settings']
];
var DEFAULT_SHORTCUTS = '123';
var STATUS = {configured: 1, missing: 2, online: 3, asleep: 4,
  unreachable: 5, adb: 6, denied: 7, invalid: 8, timeout: 9, rejected: 10};
var TIMEOUT = 2600;

function config(input) {
  if (!input || typeof input.host !== 'string' || typeof input.shortcuts !== 'string') return null;
  var host = input.host.trim();
  var port = String(input.port).trim();
  var parts = host.split('.');
  if (parts.length !== 4 || !parts.every(function (part) {
    return /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255;
  })) return null;
  var first = Number(parts[0]);
  var second = Number(parts[1]);
  if (!(first === 10 || (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168))) return null;
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) return null;
  if (!/^[1-7]{0,7}$/.test(input.shortcuts) ||
      input.shortcuts.split('').some(function (id, index, list) {
        return list.indexOf(id) !== index;
      })) return null;
  return {host: host, port: Number(port), shortcuts: input.shortcuts};
}

function route(action) {
  if (!Number.isInteger(action)) return null;
  if (action === 0) return {method: 'GET', path: '/api/state'};
  if (Object.prototype.hasOwnProperty.call(KEYS, action)) {
    return {method: 'POST', path: '/api/key/' + KEYS[action]};
  }
  if (action >= 101 && action <= 100 + APPS.length) {
    return {method: 'POST', path: '/api/launch/' + APPS[action - 101][0]};
  }
  return null;
}

function foreground(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(value)) return '';
  for (var i = 0; i < APPS.length; i++) {
    if (value === APPS[i][2]) return APPS[i][1];
  }
  if (/^com\.(google\.android\.tvlauncher|android\.tv\.launcher|google\.android\.apps\.tv\.launcherx)$/.test(value)) {
    return 'Android TV home';
  }
  return value.slice(0, 40);
}

function decode(status, body, state) {
  if (status === 0) return {code: STATUS.unreachable};
  if (status === 401 || status === 403) return {code: STATUS.denied};
  var data;
  try { data = JSON.parse(body); } catch (error) { data = null; }
  if (data && data.ok === false) {
    var disconnected = typeof data.error === 'string' &&
      /ADB.*(?:not connected|disconnected|refused|not retained)|broken pipe/i.test(data.error);
    return {code: disconnected ? STATUS.adb : STATUS.rejected};
  }
  if (status < 200 || status >= 300) return {code: STATUS.rejected};
  if (!data || data.ok !== true) return {code: STATUS.invalid};
  if (!state) return {code: STATUS.online};
  if (data.screen !== 'ON' && data.screen !== 'OFF') return {code: STATUS.invalid};
  return {code: data.screen === 'OFF' ? STATUS.asleep : STATUS.online,
    app: data.screen === 'ON' ? foreground(data.app) : ''};
}

function request(settings, action, runtime, callback) {
  var endpoint = route(action);
  if (!endpoint) { callback({code: STATUS.invalid}); return; }
  if (!settings) { callback({code: STATUS.missing}); return; }
  var url = 'http://' + settings.host + ':' + settings.port + endpoint.path;
  var done = false;
  var abort;
  var timer = runtime.setTimeout(function () {
    finish({code: STATUS.timeout});
    if (abort) abort();
  }, TIMEOUT);

  function finish(result) {
    if (done) return;
    done = true;
    runtime.clearTimeout(timer);
    callback(result);
  }

  function response(status, body) {
    finish(decode(status, body, action === 0));
  }

  function failed() {
    finish({code: STATUS.unreachable});
  }

  try {
    if (runtime.fetch && runtime.AbortController) {
      var controller = new runtime.AbortController();
      abort = function () { controller.abort(); };
      runtime.fetch(url, {method: endpoint.method, redirect: 'error', credentials: 'omit',
        cache: 'no-store', signal: controller.signal}).then(function (reply) {
        return reply.text().then(function (body) { response(reply.status, body); });
      }).catch(failed);
    } else {
      // pypkjs in the SDK emulator provides XHR but does not provide Fetch.
      var xhr = new runtime.XMLHttpRequest();
      xhr.open(endpoint.method, url, true);
      abort = function () { xhr.abort(); };
      xhr.onload = function () {
        if (xhr.responseURL && xhr.responseURL !== url) failed();
        else response(xhr.status, xhr.responseText);
      };
      xhr.onerror = failed;
      xhr.send();
    }
  } catch (error) {
    failed();
  }
}

module.exports = {APPS: APPS, DEFAULT_SHORTCUTS: DEFAULT_SHORTCUTS, STATUS: STATUS,
  config: config, route: route, decode: decode, request: request};
