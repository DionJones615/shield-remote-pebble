'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const packageJson = require('../package.json');
const settingsPage = require('../src/pkjs/settings');

test('release metadata identifies Pebble TV Remote without changing its package identity', () => {
  assert.equal(packageJson.name, 'shield-remote-pebble');
  assert.equal(packageJson.version, '0.4.0');
  assert.equal(packageJson.pebble.displayName, 'Pebble TV Remote');
  assert.equal(packageJson.pebble.uuid, '1dd12196-358a-4b5f-bc93-83e7e9315b48');
});

test('rendered settings identify Pebble TV Remote and retain Android TV as the target', () => {
  const html = decodeURIComponent(settingsPage({host: '192.168.10.8', port: 8080, shortcuts: '123'})
    .split(',')[1]);
  assert.match(html, /<title>Pebble TV Remote settings<\/title>/);
  assert.match(html, /<h1>Pebble TV Remote<\/h1>/);
  assert.match(html, /TV Remote on your Android TV device/);
  assert.match(html, /TV private IPv4 address/);
  assert.match(html, /Add up to eight TVs on your trusted network/);
  assert.doesNotMatch(html, /Shield/);
});

test('watch-facing status text identifies Pebble TV Remote and the Android TV device', () => {
  const source = require('node:fs').readFileSync(
    require.resolve('../src/c/shield-remote-pebble.c'), 'utf8');
  assert.match(source, /Set TV IP in Pebble/);
  assert.match(source, /TV display off/);
  assert.match(source, /TV ADB disconnected/);
  assert.match(source, /Pebble TV Remote/);
  assert.match(source, /Select TV/);
  assert.match(source, /TV selected/);
  assert.doesNotMatch(source, /Shield/);
});
