'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const remote = require('../src/pkjs/remote');
const settingsPage = require('../src/pkjs/settings');
const {STATUS} = remote;
const legacy = {host: '192.168.10.8', port: 18081, shortcuts: '312'};
const defaultApps = remote.defaultConfig().apps;

function multiConfig(active) {
  return remote.config({active: active || 1, tvs: [
    {id: 1, name: 'Living room', host: '192.168.10.8', port: 18081},
    {id: 2, name: 'Master bedroom', host: '192.168.10.9', port: 18082}
  ], apps: defaultApps});
}

function customConfig() {
  const settings = remote.config(legacy);
  settings.apps.push({id: 9, name: 'Jellyfin', package: 'org.jellyfin.androidtv', enabled: true});
  return settings;
}

function companion(initialStorage, request, timers) {
  const handlers = {};
  const replies = [];
  const writes = [];
  const data = new Map(Object.entries(initialStorage || {}));
  const source = fs.readFileSync(require.resolve('../src/pkjs/index'), 'utf8');
  vm.runInNewContext(source, {
    require: name => name === './remote' ? {...remote, request} : settingsPage,
    Pebble: {addEventListener: (name, handler) => { handlers[name] = handler; }, sendAppMessage: message => replies.push(message), openURL() {}},
    localStorage: {getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => { data.set(key, value); writes.push([key, value]); }},
    XMLHttpRequest: function () {},
    setTimeout: timers && timers.setTimeout ? timers.setTimeout : () => 1,
    clearTimeout: timers && timers.clearTimeout ? timers.clearTimeout : () => {}
  });
  return {handlers, replies, writes, data};
}

function fieldNode(value, active) {
  return {value, checked: !!active, attributes: {}, focusCount: 0,
    setAttribute(name, setting) { this.attributes[name] = setting; },
    focus() { this.focusCount++; }};
}

function appRow(app, overrides) {
  const change = overrides || {};
  const nodes = {
    name: fieldNode(change.name !== undefined ? change.name : app.name),
    package: fieldNode(change.package !== undefined ? change.package : app.package),
    enabled: {checked: app.enabled},
    details: {open: false}
  };
  return {dataset: {id: String(app.id)}, nodes, querySelector(selector) {
    if (selector === '.name') return nodes.name;
    if (selector === '.package') return nodes.package;
    if (selector === '.enabled') return nodes.enabled;
    if (selector === '.package-details') return nodes.details;
    return null;
  }};
}

function tvRow(tv, active, overrides) {
  const change = overrides || {};
  const nodes = {
    name: fieldNode(change.name !== undefined ? change.name : tv.name),
    host: fieldNode(change.host !== undefined ? change.host : tv.host),
    port: fieldNode(change.port !== undefined ? change.port : String(tv.port)),
    active: fieldNode(String(tv.id), change.active !== undefined ? change.active : active === tv.id)
  };
  return {dataset: {id: String(tv.id)}, nodes, querySelector(selector) {
    if (selector === '.tv-name') return nodes.name;
    if (selector === '.tv-host') return nodes.host;
    if (selector === '.tv-port') return nodes.port;
    if (selector === '.active') return nodes.active;
    return null;
  }};
}

function settingsHarness(settings, appRows, tvRows) {
  const html = decodeURIComponent(settingsPage(settings).split(',')[1]);
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const listeners = {};
  const appList = {children: appRows, addEventListener: (name, handler) => { listeners['apps-' + name] = handler; }};
  const tvList = {children: tvRows, addEventListener: (name, handler) => { listeners['tvs-' + name] = handler; }};
  const form = {addEventListener: (name, handler) => { listeners['form-' + name] = handler; }};
  const add = {addEventListener() {}};
  const addTv = {addEventListener() {}};
  const location = {search: ''};
  const known = {shortcuts: appList, tvs: tvList, settings: form, add,
    'add-tv': addTv, 'shortcut-summary': {textContent: ''}, 'tv-summary': {textContent: ''},
    error: {hidden: true, textContent: ''}};
  const created = new Map();
  function element(id) {
    if (known[id]) return known[id];
    if (!created.has(id)) created.set(id, {textContent: ''});
    return created.get(id);
  }
  vm.runInNewContext(script, {document: {getElementById: element}, location, URLSearchParams});
  return {html, script, listeners, location, appList, tvList, element};
}

test('migrates legacy single-TV settings into a named TV list', () => {
  const migrated = remote.migrateConfig(legacy);
  assert.deepEqual(migrated, {active: 1, tvs: [{id: 1, name: 'TV 1', host: '192.168.10.8', port: 18081}], shortcuts: '312'});
  assert.equal(remote.migrateConfig(migrated), migrated);
  const settings = remote.config(legacy);
  assert.equal(settings.active, 1);
  assert.deepEqual(settings.tvs, [{id: 1, name: 'TV 1', host: '192.168.10.8', port: 18081}]);
  assert.deepEqual(settings.apps.slice(0, 3).map(app => [app.id, app.enabled]), [[3, true], [1, true], [2, true]]);
  assert.equal(settings.apps.find(app => app.id === 8).enabled, false);
  assert.equal(remote.config(remote.migrateConfig(multiConfig(2))).active, 2);
});

test('migrates v1 shortcut choices in their saved order without adding SmartTube', () => {
  const migrated = remote.config(legacy);
  assert.deepEqual(migrated.apps.slice(0, 3).map(app => [app.id, app.enabled]), [[3, true], [1, true], [2, true]]);
  assert.equal(migrated.apps.find(app => app.id === 8).enabled, false);
  assert.equal(migrated.apps.find(app => app.id === 8).package, 'org.smarttube.stable');
  assert.deepEqual(remote.defaultConfig().apps.filter(app => app.enabled).map(app => app.id), [1, 2, 3, 8]);
  assert.deepEqual(remote.defaultConfig().tvs, [{id: 1, name: 'TV 1', host: '', port: 8080}]);
});

test('migrates only the legacy Settings package while preserving multi-TV configuration', () => {
  const saved = multiConfig(2);
  saved.apps.push({id: 9, name: 'Jellyfin', package: 'org.jellyfin.androidtv', enabled: true});
  saved.apps.find(app => app.id === 7).package = 'com.android.settings';
  saved.apps.find(app => app.id === 7).enabled = true;
  saved.apps = [saved.apps[8], ...saved.apps.slice(0, 8)];
  const migrated = remote.migrateConfig(saved);
  assert.deepEqual(migrated.apps.map(app => app.id), saved.apps.map(app => app.id));
  assert.equal(migrated.apps.find(app => app.id === 7).package, 'com.android.tv.settings');
  assert.equal(migrated.apps.find(app => app.id === 7).enabled, true);
  assert.equal(migrated.apps.find(app => app.id === 9).package, 'org.jellyfin.androidtv');
  assert.deepEqual(migrated.tvs, saved.tvs);
  assert.equal(migrated.active, 2);
  assert.strictEqual(remote.migrateConfig(migrated), migrated);
  const customized = {...saved, apps: saved.apps.map(app =>
    app.id === 7 ? {...app, package: 'org.example.settings'} : app)};
  assert.equal(remote.migrateConfig(customized).apps.find(app => app.id === 7).package, 'org.example.settings');
});

test('validates a multi-TV list and rejects malformed TVs or active selections', () => {
  const base = {active: 1, tvs: [
    {id: 1, name: 'Living room', host: '192.168.1.50', port: 8080},
    {id: 2, name: 'Loft', host: '10.0.0.21', port: 8081}
  ], apps: defaultApps};
  const settings = remote.config(base);
  assert.deepEqual(settings.tvs, base.tvs);
  assert.equal(settings.active, 1);
  assert.equal(remote.config({...base, active: 3}), null);
  assert.equal(remote.config({...base, active: '1'}), null);
  assert.equal(remote.config({...base, tvs: []}), null);
  assert.equal(remote.config({...base, tvs: Array.from({length: 9}, (_, i) => ({
    id: i + 1, name: 'TV ' + (i + 1), host: '192.168.1.' + (i + 1), port: 8080}))}), null);
  assert.equal(remote.config({...base, tvs: [{...base.tvs[0]}, {...base.tvs[0]}]}), null);
  for (const name of ['', ' Living room', 'Living room ', 'TV;1', 'TV:1', 'a'.repeat(21), '🙂🙂🙂🙂🙂🙂']) {
    assert.equal(remote.config({...base, tvs: [{...base.tvs[0], name}, base.tvs[1]]}), null, name);
  }
  for (const host of ['8.8.8.8', '192.168.1', 'shield.local', '192.168.01.2', 'http://10.0.0.2']) {
    assert.equal(remote.config({...base, tvs: [{...base.tvs[0], host}, base.tvs[1]]}), null, host);
  }
  for (const port of [0, 65536, '1.2', '', '80x', null]) {
    assert.equal(remote.config({...base, tvs: [{...base.tvs[0], port}, base.tvs[1]]}), null, String(port));
  }
  for (const id of [0, 9, 1.5, '1']) {
    assert.equal(remote.config({...base, tvs: [{...base.tvs[0], id}, base.tvs[1]]}), null, String(id));
  }
});

test('packs TVs and shortcuts within the 256 byte AppMessage string budget', () => {
  const longName = 'A'.repeat(20);
  const settings = remote.config({active: 2, tvs: Array.from({length: 8}, (_, i) => ({
    id: i + 1, name: longName, host: '192.168.1.' + (i + 1), port: 8080
  })), apps: defaultApps.map((app, i) => ({...app, enabled: i < 8}))});
  assert.equal(remote.wireTvs(settings), Array.from({length: 8}, (_, i) => (i + 1) + ':' + longName).join(';'));
  assert.ok(Buffer.byteLength(remote.wireTvs(settings), 'utf8') < 256);
  assert.ok(Buffer.byteLength(remote.wireShortcuts(settings), 'utf8') < 256);
  assert.equal(remote.wireTvs(null), '');
  assert.equal(remote.activeTv(settings).id, 2);
});

test('maps selection actions to TV ids and routes them only through selection handling', () => {
  const settings = multiConfig(1);
  assert.equal(remote.selectTarget(210), 1);
  assert.equal(remote.selectTarget(211), 2);
  assert.equal(remote.selectTarget(217), 8);
  for (const action of [0, 1, 13, 101, 112, 200, 209, 218, 219]) assert.equal(remote.selectTarget(action), 0, String(action));
  assert.equal(remote.route(210, settings), null);
  assert.equal(remote.route(211, settings), null);
});

test('requests target the active TV address and port', async () => {
  const settings = multiConfig(2);
  const calls = [];
  const runtime = {setTimeout, clearTimeout, AbortController,
    fetch: async (url, options) => { calls.push([url, options]); return {status: 200, text: async () => '{"ok":true,"screen":"ON","app":"org.xbmc.kodi"}'}; }};
  const result = await new Promise(resolve => remote.request(settings, 0, runtime, resolve));
  assert.equal(result.code, STATUS.online);
  assert.equal(result.app, 'Kodi');
  assert.equal(calls[0][0], 'http://192.168.10.9:18082/api/state');
  assert.equal(calls[0][1].redirect, 'error');
  assert.equal(calls[0][1].credentials, 'omit');
  assert.equal(calls[0][1].body, undefined);
  settings.active = 1;
  const launch = await new Promise(resolve => remote.request(settings, 103, runtime, resolve));
  assert.equal(launch.code, STATUS.online);
  assert.equal(calls[1][0], 'http://192.168.10.8:18081/api/launch/com.google.android.youtube.tv');
});

test('companion persists the corrected Settings package once before launching it', () => {
  const saved = customConfig();
  saved.apps.find(app => app.id === 7).package = 'com.android.settings';
  saved.apps.find(app => app.id === 7).enabled = true;
  const requested = [];
  const instance = companion({'shield-remote-settings-v2': JSON.stringify(saved)}, (settings, action, runtime, done) => {
    requested.push([settings, action]); done({code: STATUS.online});
  });
  instance.handlers.ready();
  const persisted = JSON.parse(instance.data.get('shield-remote-settings-v3'));
  assert.equal(persisted.apps.find(app => app.id === 7).package, 'com.android.tv.settings');
  assert.equal(instance.writes.filter(([key]) => key === 'shield-remote-settings-v3').length, 1);
  instance.handlers.appmessage({payload: {Action: 107, RequestId: 107}});
  assert.deepEqual(remote.route(requested.at(-1)[1], requested.at(-1)[0]),
    {method: 'POST', path: '/api/launch/com.android.tv.settings'});
});

test('validates custom package identifiers and Unicode label byte budget', () => {
  const valid = customConfig();
  assert.equal(remote.config(valid).apps[8].name, 'Jellyfin');
  for (const value of ['com.example.app;rm', 'com.example.app/other', 'com.example.$app', 'one', '1com.example.app']) {
    const bad = customConfig(); bad.apps[8].package = value;
    assert.equal(remote.config(bad), null, value);
  }
  const tooLong = customConfig(); tooLong.apps[8].name = '🙂🙂🙂🙂🙂🙂';
  assert.equal(remote.config(tooLong), null);
});

test('routes enabled builtin and custom app IDs only to encoded package launch URLs', () => {
  const settings = customConfig();
  settings.apps.find(app => app.id === 8).enabled = true;
  assert.deepEqual(remote.route(108, settings), {method: 'POST', path: '/api/launch/org.smarttube.stable'});
  assert.deepEqual(remote.route(109, settings), {method: 'POST', path: '/api/launch/org.jellyfin.androidtv'});
  settings.apps[8].enabled = false;
  assert.equal(remote.route(109, settings), null);
  assert.equal(remote.route(113, settings), null);
});

test('maps the power action to KEYCODE_POWER without changing the existing keys', () => {
  const settings = multiConfig();
  assert.deepEqual(remote.route(14, settings), {method: 'POST', path: '/api/key/26'});
  assert.deepEqual(remote.route(1, settings), {method: 'POST', path: '/api/key/85'});
  assert.deepEqual(remote.route(13, settings), {method: 'POST', path: '/api/key/90'});
});

test('packs enabled labels and stable IDs within the 256 byte AppMessage inbox budget', () => {
  const settings = customConfig();
  assert.equal(remote.wireShortcuts(settings), '3:YouTube;1:Kodi;2:Netflix;9:Jellyfin');
  assert.ok(Buffer.byteLength(remote.wireShortcuts(settings), 'utf8') < 256);
});

test('serializes a valid configuration with no enabled shortcuts as an empty update', () => {
  const settings = customConfig();
  settings.apps.forEach(app => { app.enabled = false; });
  assert.equal(remote.config(settings).apps.filter(app => app.enabled).length, 0);
  assert.equal(remote.wireShortcuts(settings), '');
});

test('watch shortcut receiver bounds and terminates an empty update without accessing Tuple flexible-array members', () => {
  const source = fs.readFileSync(require.resolve('../src/c/shield-remote-pebble.c'), 'utf8');
  const receiver = source.slice(source.indexOf('static void read_shortcuts'), source.indexOf('static void receive'));
  assert.match(receiver, /!value \|\| value->type != TUPLE_CSTRING \|\| value->length >= 256/);
  assert.match(receiver, /if \(value->length == 0\) \{\s+app_count = 0;\s+if \(page == APPS\) selection = 0;\s+return;\s+\}/);
  assert.match(receiver, /memcpy\(wire, value->value, value->length\);\s+wire\[value->length\] = '\\0';/);
  assert.doesNotMatch(receiver, /value->value->cstring/);
});

test('watch protocol has bounded TV storage, parsers and an enlarged AppMessage inbox', () => {
  const source = fs.readFileSync(require.resolve('../src/c/shield-remote-pebble.c'), 'utf8');
  assert.match(source, /#define MAX_APPS 12/);
  assert.match(source, /#define MAX_LABEL_BYTES 20/);
  assert.match(source, /#define MAX_TVS 8/);
  assert.match(source, /read_shortcuts/);
  assert.match(source, /read_tvs/);
  assert.match(source, /read_active/);
  assert.match(source, /app_ids\[MAX_APPS\]/);
  assert.match(source, /tv_ids\[MAX_TVS\]/);
  assert.match(source, /app_message_open\(1024, 64\)/);
  assert.match(source, /tv_display\[index\], SELECT_TV_FIRST \+ tv_ids\[index\] - 1/);
  const parser = source.slice(source.indexOf('static void read_tvs'), source.indexOf('static void read_active'));
  assert.match(parser, /!value \|\| value->type != TUPLE_CSTRING \|\| value->length >= 256/);
  assert.match(parser, /if \(count == MAX_TVS\) return;/);
  assert.match(parser, /if \(\*end \|\| id < 1 \|\| id > MAX_TVS\) return;/);
  assert.match(parser, /for \(unsigned i = 0; i < count; i\+\+\) if \(ids\[i\] == id\) return;/);
  assert.doesNotMatch(parser, /value->value->cstring/);
  const keys = require('../package.json').pebble.messageKeys;
  assert.ok(keys.includes('Tvs') && keys.includes('ActiveTv'));
});

test('watch exposes a full-bleed icon remote with header zones, popover and success haptics', () => {
  const source = fs.readFileSync(require.resolve('../src/c/shield-remote-pebble.c'), 'utf8');
  assert.match(source, /typedef enum \{ REMOTE, MORE, APPS, TVS \} Page;/);
  assert.match(source, /typedef enum \{\s*ICON_UP, ICON_DOWN, ICON_LEFT, ICON_RIGHT, ICON_BACK, ICON_HOME, ICON_POWER, ICON_MUTE,/);
  assert.match(source, /case ICON_POWER:/);
  assert.match(source, /TV_POWER/);
  assert.match(source, /static void draw_icon/);
  assert.match(source, /static void draw_remote/);
  assert.match(source, /static void draw_notice/);
  assert.match(source, /static void notice_show/);
  assert.match(source, /static void sync_status_notice/);
  assert.match(source, /static void set_feedback/);
  assert.match(source, /static Action dpad_action/);
  assert.match(source, /static Action remote_action_at/);
  assert.match(source, /static Action header_action_at/);
  assert.match(source, /static const Item MORE_ITEMS/);
  assert.match(source, /"TVs", OPEN_TVS, ICON_TV/);
  assert.match(source, /text\(ctx, "OK", FONT_KEY_GOTHIC_18_BOLD/);
  assert.match(source, /AppTimer \*notice_timer/);
  assert.match(source, /NOTICE_MS 2200/);
  assert.match(source, /if \(notice_active\)/);
  assert.match(source, /notice_hide\(\)/);

  const remote = source.slice(source.indexOf('static void draw_remote'), source.indexOf('static int item_count'));
  for (const icon of ['ICON_MUTE', 'ICON_HOME', 'ICON_VOL_UP', 'ICON_VOL_DOWN', 'ICON_PLAY_PAUSE',
    'ICON_REWIND', 'ICON_FORWARD', 'ICON_MORE']) assert.ok(remote.includes(icon), icon);
  assert.doesNotMatch(remote, /add_hit/);
  assert.match(source, /graphics_fill_radial/);

  const header = source.slice(source.indexOf('static void draw_chrome'), source.indexOf('static void draw_content'));
  assert.match(header, /ICON_BACK/);
  assert.match(header, /ICON_POWER/);
  assert.match(header, /title\(\)/);
  assert.doesNotMatch(header, /connection_text|feedback/);
  const headerMap = source.slice(source.indexOf('static Action header_action_at'), source.indexOf('static void draw_remote'));
  assert.match(headerMap, /TV_BACK/);
  assert.match(headerMap, /OPEN_TVS/);
  assert.match(headerMap, /TV_POWER/);

  const wheel = source.slice(source.indexOf('static Action dpad_action'), source.indexOf('static Action remote_action_at'));
  assert.match(wheel, /d2 <= WHEEL_INNER \* WHEEL_INNER/);
  assert.match(wheel, /TV_OK/);
  assert.match(wheel, /TV_UP/);
  assert.match(wheel, /TV_DOWN/);
  assert.match(wheel, /TV_LEFT/);
  assert.match(wheel, /TV_RIGHT/);
  assert.doesNotMatch(wheel, /return false|WHEEL_OUTER/);

  const zones = source.slice(source.indexOf('static Action remote_action_at'), source.indexOf('static Action header_action_at'));
  assert.doesNotMatch(zones, /return false/);
  for (const token of ['MUTE', 'TV_HOME', 'VOLUME_UP', 'VOLUME_DOWN', 'PLAY_PAUSE', 'REWIND', 'FAST_FORWARD', 'OPEN_MORE', 'dpad_action']) {
    assert.ok(zones.includes(token), token);
  }

  assert.doesNotMatch(source, /FOOTER_H/);
  assert.doesNotMatch(source, /CORNER_SIZE/);
  assert.doesNotMatch(source, /wheel_action/);
  assert.match(source, /layer_set_clips\(content_layer, true\)/);
  assert.match(source, /window_single_click_subscribe\(BUTTON_ID_UP, up_click\)/);
  assert.match(source, /window_single_click_subscribe\(BUTTON_ID_DOWN, down_click\)/);
  assert.doesNotMatch(source, /window_single_repeating_click_subscribe/);
  assert.match(source, /window_long_click_subscribe\(BUTTON_ID_UP, VOLUME_HOLD_MS, up_hold, volume_release\)/);
  assert.match(source, /window_long_click_subscribe\(BUTTON_ID_DOWN, VOLUME_HOLD_MS, down_hold, volume_release\)/);
  assert.match(source, /static void scroll_by/);
  assert.match(source, /static void snap_scroll/);
  assert.match(source, /TouchEvent_PositionUpdate/);
  assert.match(source, /touch_dragging/);
  assert.match(source, /MENU_BACK_X/);
  assert.doesNotMatch(source, /OPEN_NAV|OPEN_VIDEO|draw_navigation|draw_video/);
  assert.doesNotMatch(source, /abs\(dx\) >= 30/);

  const pulses = source.match(/vibes_short_pulse\(\)/g) || [];
  assert.equal(pulses.length, 1);
  assert.match(source, /if \(code == ONLINE \|\| \(refresh && code == ASLEEP\)\) \{\s+vibes_short_pulse\(\);\s+next_command\(\);/);
  assert.doesNotMatch(source, /"Status updated"|"Command sent"|"TV selected"|"Sending…"|"Checking…"/);

  const values = {};
  for (const line of source.split('\n')) {
    const m = line.match(/^#define (\w+) (.+)$/);
    if (!m) continue;
    try {
      const args = Object.keys(values);
      values[m[1]] = Function(...args, 'return (' + m[2] + ');')(...args.map(k => values[k]));
    } catch (error) { /* non-numeric define */ }
  }
  assert.equal(values.HEADER_H, 48);
  assert.equal(values.VIEWPORT_Y, values.HEADER_H);
  assert.equal(values.VIEWPORT_H, 180);
  assert.equal(values.REMOTE_CONTENT_H, 2 * values.VIEWPORT_H);
  assert.equal(values.BOTTOM_STOP_Y, values.VIEWPORT_H);
  assert.equal(values.BACK_X + values.BACK_W, values.TITLE_X);
  assert.equal(values.TITLE_X + values.TITLE_W, values.POWER_X);
  assert.equal(values.POWER_X + values.POWER_W, values.SCREEN_W);
  assert.equal(values.BACK_H, values.HEADER_H);
  assert.equal(values.POWER_H, values.HEADER_H);
  assert.equal(values.MUTE_X, 0);
  assert.equal(values.HOME_X + values.HOME_W, values.SCREEN_W);
  assert.equal(values.DPAD_H, values.MUTE_Y);
  assert.equal(values.MUTE_Y + values.MUTE_H, values.VIEWPORT_H);
  assert.ok(values.MUTE_H >= 44 && values.HOME_H >= 44);
  assert.ok(values.WHEEL_CY - values.WHEEL_OUTER >= 0);
  assert.ok(values.WHEEL_CY + values.WHEEL_OUTER <= values.VIEWPORT_H);
  assert.ok(values.WHEEL_OK < values.WHEEL_INNER && values.WHEEL_INNER < values.WHEEL_OUTER);
  assert.equal(values.VOL_X + values.VOL_W, values.SCREEN_W);
  assert.equal(values.VOL_H, values.VIEWPORT_H);
  assert.equal(values.VOL_HALF, values.VIEWPORT_H / 2);
  assert.equal(values.PLAY_X, 0);
  assert.equal(values.PLAY_H + values.TRANSPORT_H + values.MORE_H, values.VIEWPORT_H);
  assert.equal(values.PLAY_W, values.TRANSPORT_W);
  assert.equal(values.TRANSPORT_Y, values.PLAY_Y + values.PLAY_H);
  assert.equal(values.MORE_Y, values.TRANSPORT_Y + values.TRANSPORT_H);
  assert.equal(values.MORE_Y + values.MORE_H, values.REMOTE_CONTENT_H);
  assert.ok(values.PLAY_H >= 48 && values.TRANSPORT_H >= 48 && values.MORE_H >= 48);
  assert.equal(values.MENU_ROW_H, 56);
  assert.equal(values.MENU_TOP + values.MENU_ROWS * values.MENU_ROW_H +
    (values.MENU_ROWS - 1) * values.MENU_ROW_GAP, values.VIEWPORT_H);
  assert.equal(values.NOTICE_W, 184);
  assert.equal(values.NOTICE_H, 44);
  assert.equal(2 * values.NOTICE_X + values.NOTICE_W, values.SCREEN_W);
  assert.ok(values.NOTICE_Y >= 0 && values.NOTICE_Y + values.NOTICE_H <= values.VIEWPORT_H);
  assert.equal(values.NOTICE_MS, 2200);
});



test('watch long-press UP/DOWN ramps volume while the key stays held', () => {
  const source = fs.readFileSync(require.resolve('../src/c/shield-remote-pebble.c'), 'utf8');
  assert.match(source, /#define VOLUME_HOLD_MS 500/);
  assert.match(source, /#define VOLUME_REPEAT_MS 300/);
  assert.match(source, /static void volume_repeat\(void \*context\) \{/);
  assert.match(source, /if \(!pending_id && queue_length == 0 && bluetooth && companion_ready && connection != MISSING\) \{\s+choose\(volume_hold_action\);/);
  assert.match(source, /volume_timer = app_timer_register\(VOLUME_REPEAT_MS, volume_repeat, NULL\);/);
  assert.match(source, /static void up_hold\(ClickRecognizerRef recognizer, void \*context\) \{\s+volume_hold_start\(VOLUME_UP\);/);
  assert.match(source, /static void down_hold\(ClickRecognizerRef recognizer, void \*context\) \{\s+volume_hold_start\(VOLUME_DOWN\);/);
  assert.match(source, /static void volume_release\(ClickRecognizerRef recognizer, void \*context\) \{\s+stop_volume_repeat\(\);/);
  assert.match(source, /static void volume_hold_start\(Action action\) \{\s+stop_volume_repeat\(\);\s+volume_hold_action = action;\s+choose\(action\);\s+volume_timer = app_timer_register\(VOLUME_REPEAT_MS, volume_repeat, NULL\);/);
  assert.match(source, /static void stop_volume_repeat\(void\) \{[\s\S]*?app_timer_cancel\(volume_timer\)[\s\S]*?volume_hold_action = 0;/);
  // Short clicks still switch stops / move menu selection.
  assert.match(source, /window_single_click_subscribe\(BUTTON_ID_UP, up_click\)/);
  assert.match(source, /window_single_click_subscribe\(BUTTON_ID_DOWN, down_click\)/);
});

test('accepts private IPv4 addresses and ports, rejecting malformed settings', () => {
  assert.equal(remote.config(legacy).tvs[0].port, 18081);
  for (const host of ['8.8.8.8', '127.0.0.1', '192.168.01.2', 'shield.local', 'http://10.1.1.2']) {
    assert.equal(remote.config({...legacy, host}), null, host);
  }
  for (const port of [0, 65536, '1.2', '0x20', '8080/a', '', null]) assert.equal(remote.config({...legacy, port}), null, String(port));
});

test('checks HTTP and application errors and sanitizes foreground text', () => {
  assert.equal(remote.decode(0, '', false).code, STATUS.unreachable);
  assert.equal(remote.decode(403, '', false).code, STATUS.denied);
  assert.equal(remote.decode(200, 'not JSON', false).code, STATUS.invalid);
  assert.deepEqual(remote.decode(200, '{"ok":true,"screen":"ON","app":"org.smarttube.stable"}', true), {code: STATUS.online, app: 'SmartTube'});
  assert.equal(remote.decode(200, '{"ok":true,"screen":"ON","app":"arbitrary shell output"}', true).app, '');
});

test('sends one bodyless POST with redirect rejection and no credentials', async () => {
  const calls = []; const settings = remote.config(legacy);
  const runtime = {setTimeout, clearTimeout, AbortController, fetch: async (url, options) => { calls.push([url, options]); return {status: 200, text: async () => '{"ok":true}'}; }};
  const result = await new Promise(resolve => remote.request(settings, 103, runtime, resolve));
  assert.equal(result.code, STATUS.online);
  assert.equal(calls[0][0], 'http://192.168.10.8:18081/api/launch/com.google.android.youtube.tv');
  assert.equal(calls[0][1].redirect, 'error'); assert.equal(calls[0][1].credentials, 'omit'); assert.equal(calls[0][1].body, undefined);
});

test('a timed-out POST aborts once and ignores a late completion', async () => {
  let expire, complete, signal; const results = []; const settings = remote.config(legacy);
  const runtime = {setTimeout: fn => { expire = fn; return 1; }, clearTimeout() {}, AbortController,
    fetch: (url, options) => { signal = options.signal; return new Promise(resolve => { complete = resolve; }); }};
  remote.request(settings, 103, runtime, result => results.push(result.code)); expire();
  assert.equal(signal.aborted, true); complete({status: 200, text: async () => '{"ok":true}'});
  await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(results, [STATUS.timeout]);
});

test('the emulator XHR fallback dispatches a single request', () => {
  let sent = 0;
  let result;
  class Xhr {
    open(method, url, async) {
      assert.equal(method, 'POST');
      assert.equal(url, 'http://192.168.10.8:18081/api/launch/com.google.android.youtube.tv');
      assert.equal(async, true);
    }
    send() {
      sent++;
      this.status = 200;
      this.responseText = '{"ok":true}';
      this.onload();
    }
  }
  remote.request(remote.config(legacy), 103, {setTimeout, clearTimeout, XMLHttpRequest: Xhr},
    value => { result = value; });
  assert.equal(sent, 1);
  assert.equal(result.code, STATUS.online);
});

test('companion switches the active TV on a selection action and reports the new state', () => {
  const settings = multiConfig(1);
  const pending = [];
  const instance = companion({'shield-remote-settings-v3': JSON.stringify(settings)},
    (requested, action, runtime, done) => pending.push({requested, action, done}));
  instance.handlers.ready();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].action, 0);
  const announced = instance.replies.at(-1);
  assert.equal(announced.Tvs, '1:Living room;2:Master bedroom');
  assert.equal(announced.ActiveTv, 1);
  assert.equal(announced.Connection, STATUS.configured);
  instance.handlers.appmessage({payload: {Action: 211, RequestId: 42}});
  assert.equal(pending.length, 2);
  assert.equal(pending[1].action, 0);
  assert.equal(pending[1].requested.active, 2);
  assert.equal(pending[1].requested.tvs.find(tv => tv.id === 2).host, '192.168.10.9');
  assert.equal(JSON.parse(instance.data.get('shield-remote-settings-v3')).active, 2);
  assert.equal(instance.writes.length, 1);
  pending[0].done({code: STATUS.online, app: 'old TV'});
  assert.equal(instance.replies.some(message => message.RequestId === 42), false);
  pending[1].done({code: STATUS.online, app: 'Kodi'});
  const replies = instance.replies.filter(message => message.RequestId === 42);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].Result, STATUS.online);
  assert.equal(replies[0].Connection, STATUS.online);
  assert.equal(replies[0].Foreground, 'Kodi');
  assert.equal(replies[0].ActiveTv, 2);
  assert.equal(replies[0].Tvs, '1:Living room;2:Master bedroom');
});

test('companion rejects an unknown TV selection without changing the active TV', () => {
  const settings = multiConfig(1);
  const pending = [];
  const instance = companion({'shield-remote-settings-v3': JSON.stringify(settings)},
    (requested, action, runtime, done) => pending.push({requested, action, done}));
  instance.handlers.ready();
  instance.handlers.appmessage({payload: {Action: 215, RequestId: 43}});
  assert.equal(pending.length, 1);
  assert.equal(JSON.parse(instance.data.get('shield-remote-settings-v3')).active, 1);
  const replies = instance.replies.filter(message => message.RequestId === 43);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].Result, STATUS.invalid);
  assert.equal(replies[0].ActiveTv, 1);
});

test('companion ignores a selection probe reply after a configuration change', () => {
  const settings = multiConfig(1);
  const pending = [];
  const instance = companion({'shield-remote-settings-v3': JSON.stringify(settings)},
    (requested, action, runtime, done) => pending.push({requested, action, done}));
  instance.handlers.ready();
  instance.handlers.appmessage({payload: {Action: 211, RequestId: 44}});
  const edited = multiConfig(2);
  edited.tvs[1].name = 'Loft';
  instance.handlers.webviewclosed({response: JSON.stringify(edited)});
  pending[1].done({code: STATUS.online, app: 'stale'});
  assert.equal(instance.replies.some(message => message.RequestId === 44), false);
  assert.equal(JSON.parse(instance.data.get('shield-remote-settings-v3')).tvs[1].name, 'Loft');
});

test('generated settings script saves an edited custom shortcut and multi-TV state without injected globals', () => {
  const settings = multiConfig(1);
  settings.apps.push({id: 9, name: '<Jelly & Friends>', package: 'org.jellyfin.androidtv', enabled: true});
  const html = decodeURIComponent(settingsPage(settings).split(',')[1]);
  assert.match(html, /\\u003cJelly \\u0026 Friends\\u003e/);
  assert.doesNotMatch(html, /<Jelly & Friends>/);
  const appRows = settings.apps.map(app => appRow(app, app.id === 9 ? {name: 'Jellyfin TV'} : {}));
  const tvRows = settings.tvs.map(tv => tvRow(tv, settings.active, tv.id === 2 ? {name: 'Loft', active: true} : {active: false}));
  const harness = settingsHarness(settings, appRows, tvRows);
  harness.listeners['form-submit']({preventDefault() {}});
  const saved = JSON.parse(decodeURIComponent(harness.location.href.split('#')[1]));
  assert.equal(harness.element('error').hidden, true);
  assert.deepEqual(saved.apps.find(app => app.id === 9),
    {id: 9, name: 'Jellyfin TV', package: 'org.jellyfin.androidtv', enabled: true});
  assert.deepEqual(saved.tvs, [
    {id: 1, name: 'Living room', host: '192.168.10.8', port: 18081},
    {id: 2, name: 'Loft', host: '192.168.10.9', port: 18082}
  ]);
  assert.equal(saved.active, 2);
});

test('generated editor marks strict IPv4, port and missing active TV errors inline', () => {
  const settings = multiConfig(1);
  const appRows = settings.apps.map(app => appRow(app));
  const badHost = tvRow(settings.tvs[0], settings.active, {host: '192.168.999.999'});
  const badPort = tvRow(settings.tvs[1], settings.active, {port: '70000', active: false});
  badHost.nodes.active.checked = false;
  const harness = settingsHarness(settings, appRows, [badHost, badPort]);
  harness.listeners['form-submit']({preventDefault() {}});
  assert.match(harness.element('tv-host-error-1').textContent, /private IPv4/);
  assert.equal(badHost.nodes.host.attributes['aria-invalid'], 'true');
  assert.equal(badHost.nodes.host.focusCount, 1);
  assert.match(harness.element('tv-port-error-2').textContent, /port from 1 to 65535/);
  assert.equal(harness.element('error').hidden, false);
  assert.equal(harness.location.href, undefined);
  assert.match(harness.element('tv-error').textContent, /Choose the TV/);
  const noActive = settingsHarness(settings, appRows,
    settings.tvs.map(tv => tvRow(tv, settings.active, {active: false})));
  noActive.listeners['form-submit']({preventDefault() {}});
  assert.match(noActive.element('tv-error').textContent, /Choose the TV/);
  assert.equal(noActive.tvList.children[0].nodes.active.focusCount, 1);
  assert.equal(noActive.location.href, undefined);
});

test('generated editor marks strict package errors inline while TVs stay valid', () => {
  const settings = customConfig();
  const appRows = settings.apps.map(app => appRow(app, app.id === 9 ? {package: 'invalid package'} : {}));
  const tvRows = settings.tvs.map(tv => tvRow(tv, settings.active));
  const harness = settingsHarness(settings, appRows, tvRows);
  harness.listeners['form-submit']({preventDefault() {}});
  assert.match(harness.element('app-error-9').textContent, /dotted Android package/);
  assert.equal(appRows[8].nodes.package.attributes['aria-invalid'], 'true');
  assert.equal(appRows[8].nodes.package.focusCount, 1);
  assert.equal(appRows[8].nodes.details.open, true);
  assert.equal(harness.element('error').hidden, false);
  assert.equal(harness.location.href, undefined);
});

test('settings editor renders accessible TVs and shortcuts sections with add/remove controls', () => {
  const html = decodeURIComponent(settingsPage(multiConfig(2)).split(',')[1]);
  assert.match(html, /<section[^>]+aria-labelledby="tvs-heading"/);
  assert.match(html, /id="tv-summary"/);
  assert.match(html, /id="tvs"[^>]*aria-label="Televisions"/);
  assert.match(html, /id="add-tv"/);
  assert.match(html, /name="active-tv"/);
  assert.match(html, /class="tv-name"/);
  assert.match(html, /class="tv-host"/);
  assert.match(html, /class="tv-port"/);
  assert.match(html, /data-action="delete-tv"/);
  assert.match(html, /TV private IPv4 address/);
  assert.match(html, /Add up to eight TVs on your trusted network/);
  assert.match(html, /<section[^>]+aria-labelledby="shortcuts-heading"/);
  assert.match(html, /id="shortcut-summary"/);
  assert.match(html, /<details class="package-details"/);
  assert.match(html, /class="field-error"[^>]+aria-live="polite"/);
  assert.match(html, /class="save-bar"/);
  assert.match(html, /min-height:44px/);
  assert.match(html, /data-action="move-up"/);
  assert.match(html, /data-action="delete"/);
  assert.match(html, /#shortcuts,#tvs\{list-style:none/);
  assert.match(html, /\.row-actions\{display:flex;flex-wrap:wrap/);
  assert.match(html, /var initialTvs=\[\{"id":1,"name":"Living room"/);
  assert.match(html, /var initialActive=2;/);
});

test('companion migrates legacy settings, persists an edited multi-TV config, reloads it, and launches it', () => {
  const requested = [];
  const first = companion({'shield-remote-settings-v1': JSON.stringify(legacy)}, (settings, action, runtime, done) => {
    requested.push([settings, action]); done({code: STATUS.online});
  });
  first.handlers.ready();
  assert.equal(JSON.parse(first.data.get('shield-remote-settings-v3')).tvs[0].host, '192.168.10.8');
  const edited = multiConfig(2);
  edited.apps.push({id: 9, name: 'Jellyfin', package: 'org.jellyfin.androidtv', enabled: true});
  first.handlers.webviewclosed({response: JSON.stringify(edited)});
  assert.deepEqual(JSON.parse(first.data.get('shield-remote-settings-v3')), edited);
  const restarted = companion(Object.fromEntries(first.data), (settings, action, runtime, done) => {
    requested.push([settings, action]); done({code: STATUS.online});
  });
  restarted.handlers.ready();
  assert.equal(requested.at(-1)[1], 0);
  assert.equal(requested.at(-1)[0].active, 2);
  restarted.handlers.appmessage({payload: {Action: 109, RequestId: 501}});
  const launch = requested.at(-1);
  assert.equal(launch[1], 109);
  assert.deepEqual(remote.route(launch[1], launch[0]), {method: 'POST', path: '/api/launch/org.jellyfin.androidtv'});
});

test('companion probes state after a successful power command', () => {
  const requests = [];
  const timers = [];
  const instance = companion({'shield-remote-settings-v3': JSON.stringify(multiConfig())},
    (settings, action, runtime, done) => { requests.push(action); done({code: STATUS.online}); },
    {setTimeout(callback, ms) { timers.push({callback, ms}); return timers.length; }, clearTimeout() {}});
  instance.handlers.ready();
  assert.deepEqual(requests, [0]);
  instance.handlers.appmessage({payload: {Action: 14, RequestId: 501}});
  assert.deepEqual(requests, [0, 14]);
  assert.equal(instance.replies.filter(message => message.RequestId === 501).length, 1);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 650);
  timers[0].callback();
  assert.deepEqual(requests, [0, 14, 0]);
});

test('configuration changes discard pending action and probe replies before issuing fresh requests', () => {
  const pending = [];
  const instance = companion({'shield-remote-settings-v2': JSON.stringify(remote.config(legacy))},
    (settings, action, runtime, done) => pending.push({settings, action, done}));
  instance.handlers.ready();
  instance.handlers.appmessage({payload: {Action: 1, RequestId: 77}});
  const edited = customConfig();
  instance.handlers.webviewclosed({response: JSON.stringify(edited)});
  assert.deepEqual(pending.map(request => request.action), [0, 1, 0]);
  pending[0].done({code: STATUS.online, app: 'old probe'});
  pending[1].done({code: STATUS.online});
  assert.equal(instance.replies.some(message => message.RequestId === 77 || message.Connection === STATUS.online), false);
  pending[2].done({code: STATUS.asleep});
  instance.handlers.appmessage({payload: {Action: 109, RequestId: 78}});
  assert.deepEqual(remote.route(pending[3].action, pending[3].settings),
    {method: 'POST', path: '/api/launch/org.jellyfin.androidtv'});
  pending[3].done({code: STATUS.online});
  assert.equal(instance.replies.filter(message => message.RequestId === 78).length, 1);
});

test('ignores a repeated AppMessage even after its command completes', () => {
  const requests = [];
  const instance = companion({'shield-remote-settings-v3': JSON.stringify(remote.config(legacy))},
    (settings, action, runtime, done) => { requests.push(action); done({code: STATUS.online}); });
  instance.handlers.ready();
  const command = {payload: {Action: 1, RequestId: 943}};
  instance.handlers.appmessage(command);
  instance.handlers.appmessage(command);
  assert.deepEqual(requests, [0, 1]);
  assert.equal(instance.replies.filter(message => message.RequestId === 943).length, 1);
});
