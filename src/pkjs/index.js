// SPDX-License-Identifier: GPL-3.0-only
'use strict';

var remote = require('./remote');
var settingsPage = require('./settings');
var STATUS = remote.STATUS;
var STORAGE = 'shield-remote-settings-v3';
var LEGACY_STORAGE_V2 = 'shield-remote-settings-v2';
var LEGACY_STORAGE_V1 = 'shield-remote-settings-v1';
var settings;
var revision = 0;
var backgroundProbe = 0;
var probeInFlight = false;
var recentIds = [];
var runtime = {
  fetch: typeof fetch === 'function' ? function (url, options) { return fetch(url, options); } : null,
  AbortController: typeof AbortController === 'function' ? AbortController : null,
  XMLHttpRequest: XMLHttpRequest,
  setTimeout: function (callback, delay) { return setTimeout(callback, delay); },
  clearTimeout: function (timer) { clearTimeout(timer); }
};

function tellWatch(message) {
  Pebble.sendAppMessage(message, function () {}, function () {});
}

function announce(reset) {
  var message = {Connection: settings ? STATUS.configured : STATUS.missing,
    Shortcuts: settings ? remote.wireShortcuts(settings) : remote.wireShortcuts(remote.defaultConfig()),
    Tvs: settings ? remote.wireTvs(settings) : '',
    ActiveTv: settings ? settings.active : 0};
  if (reset) message.Reset = 1;
  tellWatch(message);
}

function loadStored() {
  var keys = [STORAGE, LEGACY_STORAGE_V2, LEGACY_STORAGE_V1];
  for (var i = 0; i < keys.length; i++) {
    try {
      var raw = localStorage.getItem(keys[i]);
      if (raw === null) continue;
      var stored = JSON.parse(raw);
      var migrated = remote.migrateConfig(stored);
      var loaded = remote.config(migrated);
      if (!loaded) continue;
      if (i !== 0 || migrated !== stored) localStorage.setItem(STORAGE, JSON.stringify(loaded));
      return loaded;
    } catch (error) { continue; }
  }
  return null;
}

function probe() {
  var generation = ++backgroundProbe;
  probeInFlight = true;
  remote.request(settings, 0, runtime, function (result) {
    if (generation !== backgroundProbe) return;
    probeInFlight = false;
    tellWatch({Connection: result.code, Foreground: result.app || '',
      ActiveTv: settings ? settings.active : 0});
  });
}

function selectTv(targetId, requestId) {
  if (!settings) {
    tellWatch({RequestId: requestId, Result: STATUS.missing, Connection: STATUS.missing, ActiveTv: 0});
    return;
  }
  var tv = settings.tvs.filter(function (entry) { return entry.id === targetId; })[0];
  if (!tv) {
    tellWatch({RequestId: requestId, Result: STATUS.invalid, ActiveTv: settings.active});
    return;
  }
  if (settings.active !== targetId) {
    settings.active = targetId;
    try { localStorage.setItem(STORAGE, JSON.stringify(settings)); } catch (error) {}
    revision++;
  }
  var generation = revision;
  var current = settings;
  probeInFlight = true;
  remote.request(current, 0, runtime, function (result) {
    if (generation !== revision || current !== settings) return;
    probeInFlight = false;
    tellWatch({RequestId: requestId, Result: result.code, Connection: result.code,
      Foreground: result.app || '', ActiveTv: targetId, Tvs: remote.wireTvs(current)});
  });
}

Pebble.addEventListener('ready', function () {
  try { settings = loadStored(); } catch (error) { settings = null; }
  announce();
  if (settings) probe();
});

Pebble.addEventListener('appmessage', function (event) {
  var action = event.payload.Action;
  var id = event.payload.RequestId;
  if (action === -1) {
    announce();
    if (settings && !probeInFlight) probe();
    return;
  }
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(action) ||
      recentIds.indexOf(id) !== -1) return;
  recentIds.push(id);
  if (recentIds.length > 16) recentIds.shift();
  backgroundProbe++;
  probeInFlight = false;
  var target = remote.selectTarget(action);
  if (target) { selectTv(target, id); return; }
  var generation = revision;
  remote.request(settings, action, runtime, function (result) {
    if (generation !== revision) return;
    var message = {RequestId: id, Result: result.code};
    if (action === 0) message.Foreground = result.app || '';
    tellWatch(message);
    if (result.code === STATUS.online && (action === 11 || action === 14 || action >= 101)) {
      var lastProbe = backgroundProbe;
      setTimeout(function () {
        if (generation === revision && lastProbe === backgroundProbe) probe();
      }, 650);
    }
  });
});

Pebble.addEventListener('showConfiguration', function () {
  Pebble.openURL(settingsPage(settings));
});

Pebble.addEventListener('webviewclosed', function (event) {
  // Companions may deliver the close payload already decoded.
  var next;
  try { next = remote.config(JSON.parse(event.response)); }
  catch (error) {
    try { next = remote.config(JSON.parse(decodeURIComponent(event.response))); }
    catch (invalid) { return; }
  }
  if (!next) return;
  localStorage.setItem(STORAGE, JSON.stringify(next));
  settings = next;
  revision++;
  backgroundProbe++;
  probeInFlight = false;
  announce(true);
  probe();
});
