// SPDX-License-Identifier: GPL-3.0-only
'use strict';

var remote = require('./remote');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (character) {
    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
  });
}

function safeJson(value) {
  return JSON.stringify(value).replace(/[<>&]/g, function (character) {
    return {'<': '\\u003c', '>': '\\u003e', '&': '\\u0026'}[character];
  });
}

function formScript() {
  var list = document.getElementById('shortcuts');
  var tvList = document.getElementById('tvs');
  var form = document.getElementById('settings');
  var add = document.getElementById('add');
  var addTv = document.getElementById('add-tv');
  var summary = document.getElementById('shortcut-summary');
  var tvSummary = document.getElementById('tv-summary');
  var globalError = document.getElementById('error');

  function escape(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
    });
  }

  function row(app) {
    var builtin = app.id <= APPS.length;
    var name = escape(app.name);
    var packageName = escape(app.package);
    return '<li class="shortcut-row" data-id="' + app.id + '">' +
      '<div class="shortcut-main"><label class="switch"><input class="enabled" type="checkbox"' +
      (app.enabled ? ' checked' : '') + ' aria-label="Show ' + name + ' on watch"><span aria-hidden="true"></span></label>' +
      '<label class="name-field"><span>Shortcut name</span><input class="name" maxlength="20" value="' + name + '" aria-describedby="app-error-' + app.id + '"' +
      (builtin ? ' readonly aria-readonly="true"' : '') + '></label></div>' +
      '<p class="field-error app-error" id="app-error-' + app.id + '" aria-live="polite"></p>' +
      '<details class="package-details"><summary>Advanced: Android package</summary><label><span>Package identifier</span>' +
      '<input class="package" aria-describedby="app-error-' + app.id + '" autocapitalize="none" autocomplete="off" spellcheck="false" value="' + packageName + '"></label>' +
      '<p class="package-help">Use the exact Android package name.</p></details>' +
      '<div class="row-actions"><button type="button" class="icon-button" data-action="move-up" data-move="up" aria-label="Move ' + name + ' up">Move up</button>' +
      '<button type="button" class="icon-button" data-action="move-down" data-move="down" aria-label="Move ' + name + ' down">Move down</button>' +
      (builtin ? '' : '<button type="button" class="delete-button" data-action="delete" data-delete="1">Remove</button>') +
      '</div></li>';
  }

  function tvRow(tv, active) {
    var id = Number(tv.id);
    var name = escape(tv.name);
    var host = escape(tv.host);
    var port = escape(String(tv.port));
    return '<li class="tv-row" data-id="' + id + '">' +
      '<div class="tv-actions"><label class="active-field"><input type="radio" name="active-tv" class="active" value="' + id + '"' +
      (active ? ' checked' : '') + ' aria-label="Use ' + name + ' as the active TV"><span>Active TV</span></label>' +
      '<button type="button" class="delete-button" data-action="delete-tv" aria-label="Remove ' + name + '">Remove</button></div>' +
      '<label class="field"><span>TV name</span><input class="tv-name" maxlength="20" value="' + name + '" aria-describedby="tv-name-error-' + id + '" required></label>' +
      '<p class="field-error" id="tv-name-error-' + id + '" aria-live="polite"></p>' +
      '<label class="field"><span>TV private IPv4 address</span><input class="tv-host" inputmode="decimal" autocomplete="off" spellcheck="false" value="' + host + '" aria-describedby="tv-host-error-' + id + '" required></label>' +
      '<p class="field-error" id="tv-host-error-' + id + '" aria-live="polite"></p>' +
      '<label class="field"><span>TV Remote HTTP port</span><input class="tv-port" type="number" inputmode="numeric" min="1" max="65535" value="' + port + '" aria-describedby="tv-port-error-' + id + '" required></label>' +
      '<p class="field-error" id="tv-port-error-' + id + '" aria-live="polite"></p>' +
      '</li>';
  }

  function appNodes() { return Array.prototype.slice.call(list.children); }
  function tvNodes() { return Array.prototype.slice.call(tvList.children); }
  function updateSummary() {
    var enabled = appNodes().filter(function (item) { return item.querySelector('.enabled').checked; }).length;
    if (summary) summary.textContent = enabled + ' of ' + MAX_ENABLED + ' shortcuts enabled';
  }
  function updateTvSummary() {
    if (tvSummary) tvSummary.textContent = tvNodes().length + ' of ' + MAX_TVS + ' TVs';
  }
  function setError(id, message) {
    var field = document.getElementById(id);
    if (field) field.textContent = message || '';
  }
  function setInvalid(field, invalid) {
    if (field && field.setAttribute) field.setAttribute('aria-invalid', invalid ? 'true' : 'false');
  }
  function focusField(field) {
    if (field && field.focus) field.focus({preventScroll: true});
  }
  function clearErrors() {
    setError('custom-limit-error', '');
    setError('tv-error', '');
    tvNodes().forEach(function (item) {
      var id = item.dataset.id;
      setError('tv-name-error-' + id, '');
      setError('tv-host-error-' + id, '');
      setError('tv-port-error-' + id, '');
      setInvalid(item.querySelector('.tv-name'), false);
      setInvalid(item.querySelector('.tv-host'), false);
      setInvalid(item.querySelector('.tv-port'), false);
      setInvalid(item.querySelector('.active'), false);
    });
    appNodes().forEach(function (item) {
      setError('app-error-' + item.dataset.id, '');
      setInvalid(item.querySelector('.name'), false);
      setInvalid(item.querySelector('.package'), false);
    });
    if (globalError) { globalError.hidden = true; globalError.textContent = ''; }
  }
  function appsFromForm() {
    return appNodes().map(function (item) {
      return {id: Number(item.dataset.id), name: item.querySelector('.name').value.trim(),
        package: item.querySelector('.package').value.trim(), enabled: item.querySelector('.enabled').checked};
    });
  }
  function tvsFromForm() {
    return tvNodes().map(function (item) {
      return {id: Number(item.dataset.id), name: item.querySelector('.tv-name').value.trim(),
        host: item.querySelector('.tv-host').value.trim(), port: item.querySelector('.tv-port').value.trim()};
    });
  }
  function activeFromForm() {
    var nodes = tvNodes();
    for (var i = 0; i < nodes.length; i++) if (nodes[i].querySelector('.active').checked) return Number(nodes[i].dataset.id);
    return 0;
  }
  function rowFor(target, container) {
    var node = target;
    while (node && node.parentNode !== container) node = node.parentNode;
    return node || null;
  }
  function showValidation(tvs, active, apps) {
    var valid = true;
    var firstInvalid;
    if (tvs.length < 1 || tvs.length > MAX_TVS) {
      setError('tv-error', 'Keep between 1 and ' + MAX_TVS + ' TVs.');
      valid = false;
    }
    var ids = {};
    tvs.forEach(function (tv, index) {
      var item = tvNodes()[index];
      var nameInput = item.querySelector('.tv-name');
      var hostInput = item.querySelector('.tv-host');
      var portInput = item.querySelector('.tv-port');
      if (ids[tv.id]) {
        setError('tv-error', 'Each TV needs a different ID.');
        valid = false;
      }
      ids[tv.id] = true;
      if (!validLabel(tv.name)) {
        setError('tv-name-error-' + tv.id, 'Use 1–' + MAX_LABEL_BYTES + ' UTF-8 bytes; semicolons and colons are not allowed.');
        setInvalid(nameInput, true); if (!firstInvalid) firstInvalid = nameInput; valid = false;
      }
      if (!validHost(tv.host)) {
        setError('tv-host-error-' + tv.id, 'Enter a private IPv4 address, such as 192.168.1.50.');
        setInvalid(hostInput, true); if (!firstInvalid) firstInvalid = hostInput; valid = false;
      }
      if (!/^[1-9][0-9]{0,4}$/.test(String(tv.port)) || Number(tv.port) > 65535) {
        setError('tv-port-error-' + tv.id, 'Enter a port from 1 to 65535.');
        setInvalid(portInput, true); if (!firstInvalid) firstInvalid = portInput; valid = false;
      }
    });
    if (!active || !ids[active]) {
      setError('tv-error', 'Choose the TV the watch should control.');
      if (!firstInvalid) {
        var nodes = tvNodes();
        for (var i = 0; i < nodes.length && !firstInvalid; i++) firstInvalid = nodes[i].querySelector('.active');
      }
      valid = false;
    }
    var enabled = apps.filter(function (app) { return app.enabled; }).length;
    if (enabled > MAX_ENABLED) { setError('custom-limit-error', 'Choose no more than ' + MAX_ENABLED + ' shortcuts for the watch.'); valid = false; }
    apps.forEach(function (app, index) {
      var item = appNodes()[index];
      var nameInput = item.querySelector('.name');
      var packageInput = item.querySelector('.package');
      if (!validLabel(app.name)) {
        setError('app-error-' + app.id, 'Use 1–' + MAX_LABEL_BYTES + ' UTF-8 bytes; punctuation such as semicolons is not allowed.');
        setInvalid(nameInput, true); if (!firstInvalid) firstInvalid = nameInput; valid = false;
      } else if (!validPackage(app.package)) {
        setError('app-error-' + app.id, 'Enter a dotted Android package identifier, such as com.example.app.');
        setInvalid(packageInput, true); if (!firstInvalid) firstInvalid = packageInput;
        var details = item.querySelector('.package-details'); if (details) details.open = true;
        valid = false;
      }
    });
    if (firstInvalid) focusField(firstInvalid);
    return valid;
  }
  function renderApps(apps) {
    list.innerHTML = apps.map(function (app) { return row(app); }).join('');
    updateSummary();
  }
  function renderTvs(tvs, active) {
    tvList.innerHTML = tvs.map(function (tv) { return tvRow(tv, tv.id === active); }).join('');
    updateTvSummary();
  }

  if (!list.children.length) renderApps(initialApps);
  updateSummary();
  if (!tvList.children.length) renderTvs(initialTvs, initialActive);
  updateTvSummary();
  list.addEventListener('click', function (event) {
    var button = event.target;
    while (button && button.tagName !== 'BUTTON') button = button.parentNode;
    if (!button) return;
    var item = button.parentNode;
    while (item && item.parentNode !== list) item = item.parentNode;
    if (!item) return;
    if (button.dataset.action === 'move-up' && item.previousElementSibling) list.insertBefore(item, item.previousElementSibling);
    else if (button.dataset.action === 'move-down' && item.nextElementSibling) list.insertBefore(item.nextElementSibling, item);
    else if (button.dataset.action === 'delete') list.removeChild(item);
    clearErrors(); updateSummary();
  });
  list.addEventListener('change', function () { clearErrors(); updateSummary(); });
  add.addEventListener('click', function () {
    if (list.children.length >= MAX_APPS) { setError('custom-limit-error', 'You can add up to 4 custom apps.'); return; }
    var used = appNodes().map(function (item) { return Number(item.dataset.id); });
    var id = APPS.length + 1; while (used.indexOf(id) !== -1 && id <= MAX_APPS) id++;
    if (id <= MAX_APPS) list.insertAdjacentHTML('beforeend', row({id: id, name: 'New app', package: 'com.example.app', enabled: true}));
    clearErrors(); updateSummary();
  });
  tvList.addEventListener('click', function (event) {
    var button = event.target;
    while (button && button.tagName !== 'BUTTON') button = button.parentNode;
    if (!button || button.dataset.action !== 'delete-tv') return;
    var item = rowFor(button, tvList);
    if (!item) return;
    if (tvNodes().length <= 1) {
      clearErrors();
      setError('tv-error', 'Keep at least one TV.');
      return;
    }
    var wasActive = item.querySelector('.active').checked;
    tvList.removeChild(item);
    clearErrors();
    if (wasActive) {
      var first = tvNodes()[0];
      if (first) first.querySelector('.active').checked = true;
    }
    updateTvSummary();
  });
  tvList.addEventListener('change', function () { clearErrors(); });
  addTv.addEventListener('click', function () {
    if (tvNodes().length >= MAX_TVS) {
      clearErrors();
      setError('tv-error', 'You can add up to ' + MAX_TVS + ' TVs.');
      return;
    }
    var used = tvNodes().map(function (item) { return Number(item.dataset.id); });
    var id = 1;
    while (used.indexOf(id) !== -1) id++;
    if (id <= MAX_TVS) tvList.insertAdjacentHTML('beforeend', tvRow({id: id, name: 'TV ' + id, host: '', port: 8080}, false));
    clearErrors(); updateTvSummary();
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault(); clearErrors();
    var apps = appsFromForm();
    var tvs = tvsFromForm();
    var active = activeFromForm();
    var locallyValid = showValidation(tvs, active, apps);
    var settings = locallyValid && validate({active: active, tvs: tvs, apps: apps});
    if (!settings) {
      if (globalError) { globalError.hidden = false; globalError.textContent = 'Fix the highlighted fields, then save again.'; }
      return;
    }
    if (globalError) globalError.hidden = true;
    var callback = new URLSearchParams(location.search).get('return_to');
    var target = /^http:\/\/localhost:[0-9]+\/close\?$/.test(callback) ? callback : 'pebblejs://close#';
    location.href = target + encodeURIComponent(JSON.stringify(settings));
  });
}

function page(saved) {
  var current = remote.config(saved) || remote.defaultConfig();
  var html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Pebble TV Remote settings</title>' +
    '<style>:root{color-scheme:light dark;--bg:#f7f8f8;--surface:#fff;--ink:#202124;--muted:#5f6368;--line:#d9dddc;--teal:#006d68;--teal-ink:#fff;--danger:#b3261e;--focus:#006d68}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.45 Roboto,"Noto Sans",Arial,sans-serif}main{max-width:42rem;margin:0 auto;padding:24px 16px calc(104px + env(safe-area-inset-bottom))}h1{font-size:1.75rem;line-height:1.2;margin:0 0 6px;letter-spacing:-.02em}h2{font-size:1.05rem;margin:0}.intro,.section-copy,.package-help{color:var(--muted);margin:4px 0 0;font-size:.9rem}.settings-section{margin-top:24px}.section-heading{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin-bottom:10px}.count{color:var(--teal);font-size:.875rem;font-weight:700;white-space:nowrap}.tv-row,.shortcut-row{background:var(--surface);border:1px solid var(--line);border-radius:14px}.tv-row{padding:12px 12px 10px;overflow-wrap:anywhere}.tv-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}.active-field{display:inline-flex;align-items:center;gap:8px;min-height:44px;font-weight:700;cursor:pointer}.active-field input{width:22px;height:22px;min-height:0;margin:0;padding:0;accent-color:var(--teal)}.field{display:block;padding:14px 0}.tv-row .field{padding:10px 0}.field span,.name-field span,.package-details label span{display:block;font-size:.78rem;font-weight:700;color:var(--muted);margin-bottom:4px}input,button{font:inherit}input{width:100%;min-height:44px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);padding:9px 10px}input:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid color-mix(in srgb,var(--focus) 38%,transparent);outline-offset:2px}.field-error{min-height:0;margin:4px 0 0;color:var(--danger);font-size:.82rem;font-weight:600}.field-error:empty{display:none}#shortcuts,#tvs{list-style:none;padding:0;margin:12px 0;display:grid;gap:10px}.shortcut-row{padding:12px 12px 10px;overflow-wrap:anywhere}.shortcut-main{display:grid;grid-template-columns:48px minmax(0,1fr);gap:8px;align-items:center}.switch{width:48px;height:44px;display:grid;place-items:center}.switch input{position:absolute;opacity:0;width:1px;height:1px}.switch span{width:38px;height:22px;border-radius:999px;background:#767b7b;position:relative;transition:background .16s}.switch span:after{content:"";position:absolute;width:18px;height:18px;border-radius:50%;background:#fff;top:2px;left:2px;transition:transform .16s}.switch input:checked+span{background:var(--teal)}.switch input:checked+span:after{transform:translateX(16px)}.switch input:focus-visible+span{outline:3px solid color-mix(in srgb,var(--focus) 38%,transparent);outline-offset:3px}.name-field{min-width:0}.package-details{margin:8px 0 0;padding-top:8px;border-top:1px solid var(--line)}.package-details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;color:var(--teal);font-size:.9rem;font-weight:700}.package-details label{display:block}.row-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.row-actions button,.add-button{min-height:44px;border-radius:22px;border:0;padding:0 16px;font-weight:700;cursor:pointer}.icon-button{background:transparent;color:var(--teal)}.delete-button{margin-left:auto;background:transparent;color:var(--danger)}.add-button{background:transparent;color:var(--teal);border:1px solid var(--teal)}.save-bar{position:fixed;left:0;right:0;bottom:0;padding:12px max(16px,env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:color-mix(in srgb,var(--surface) 94%,transparent);border-top:1px solid var(--line);backdrop-filter:blur(8px)}.save-bar button{display:block;width:min(100%,42rem);margin:0 auto;min-height:48px;border:0;border-radius:24px;background:var(--teal);color:var(--teal-ink);font-weight:700}.save-bar #error{width:min(100%,42rem);margin:0 auto 8px}@media(prefers-color-scheme:dark){:root{--bg:#111414;--surface:#1b1f1f;--ink:#e3e7e5;--muted:#b5bab8;--line:#3a4240;--teal:#63d8cf;--teal-ink:#003735;--danger:#ffb4ab}}@media(prefers-reduced-motion:reduce){*{transition:none!important}}</style></head><body><main><header><h1>Pebble TV Remote</h1><p class="intro">Connect your Pebble remote to TV Remote on your Android TV device. Add each TV, then choose the one the watch should control.</p></header><form id="settings" novalidate><section class="settings-section" aria-labelledby="tvs-heading"><div class="section-heading"><h2 id="tvs-heading">Televisions</h2><output class="count" id="tv-summary" aria-live="polite"></output></div><p class="section-copy">Add up to eight TVs on your trusted network, then select the active one.</p><ol id="tvs" aria-label="Televisions"></ol><p class="field-error" id="tv-error" aria-live="polite"></p><button id="add-tv" class="add-button" type="button">Add TV</button></section><section class="settings-section" aria-labelledby="shortcuts-heading"><div class="section-heading"><h2 id="shortcuts-heading">App shortcuts</h2><output class="count" id="shortcut-summary" aria-live="polite"></output></div><p class="section-copy">Pick up to eight shortcuts. Names use at most 20 UTF-8 bytes on the watch.</p><ol id="shortcuts" aria-label="App shortcuts"></ol><p class="field-error" id="custom-limit-error" aria-live="polite"></p><button id="add" class="add-button" type="button">Add custom app</button></section><div class="save-bar"><p id="error" class="field-error" role="alert" hidden></p><button type="submit">Save settings</button></div></form></main><script>var validate=' + remote.config.toString() + ';var migrateConfig=' + remote.migrateConfig.toString() + ';var normalizeTvs=' + remote.normalizeTvs.toString() + ';var validHost=' + remote.validHost.toString() + ';var normalizeApps=' + remote._normalizeApps.toString() + ';var builtinApps=' + remote._builtinApps.toString() + ';var validPackage=' + remote.validPackage.toString() + ';var validLabel=' + remote._validLabel.toString() + ';var bytes=' + remote._bytes.toString() + ';var APPS=' + safeJson(remote.APPS) + ';var MAX_APPS=' + remote.MAX_APPS + ';var MAX_ENABLED=' + remote.MAX_ENABLED + ';var MAX_LABEL_BYTES=' + remote.MAX_LABEL_BYTES + ';var MAX_TVS=' + remote.MAX_TVS + ';var initialApps=' + safeJson(current.apps) + ';var initialTvs=' + safeJson(current.tvs) + ';var initialActive=' + safeJson(current.active) + ';(' + formScript.toString() + ')();</script></body></html>';
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

module.exports = page;
