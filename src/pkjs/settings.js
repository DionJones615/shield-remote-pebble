// SPDX-License-Identifier: GPL-3.0-only
'use strict';

var remote = require('./remote');

function formScript() {
  var list = document.getElementById('shortcuts');
  list.addEventListener('click', function (event) {
    var button = event.target;
    if (button.tagName !== 'BUTTON') return;
    var row = button.parentNode;
    if (button.dataset.move === 'up' && row.previousElementSibling) {
      list.insertBefore(row, row.previousElementSibling);
    } else if (button.dataset.move === 'down' && row.nextElementSibling) {
      list.insertBefore(row.nextElementSibling, row);
    }
  });
  document.getElementById('settings').addEventListener('submit', function (event) {
    event.preventDefault();
    var host = document.getElementById('host').value;
    var port = document.getElementById('port').value;
    var shortcuts = Array.prototype.map.call(list.querySelectorAll('input:checked'),
      function (input) { return input.value; }).join('');
    var settings = validate({host: host, port: port, shortcuts: shortcuts});
    document.getElementById('error').hidden = Boolean(settings);
    if (settings) {
      // The SDK emulator supplies a loopback callback instead of a Pebble URL handler.
      var callback = new URLSearchParams(location.search).get('return_to');
      var target = /^http:\/\/localhost:[0-9]+\/close\?$/.test(callback) ?
        callback : 'pebblejs://close#';
      location.href = target + encodeURIComponent(JSON.stringify(settings));
    }
  });
}

function page(saved) {
  var current = saved || {host: '', port: 8080, shortcuts: remote.DEFAULT_SHORTCUTS};
  var order = current.shortcuts + '1234567'.split('').filter(function (id) {
    return current.shortcuts.indexOf(id) === -1;
  }).join('');
  var rows = order.split('').map(function (id) {
    var name = remote.APPS[Number(id) - 1][1];
    return '<li><label><input type="checkbox" value="' + id + '"' +
      (current.shortcuts.indexOf(id) >= 0 ? ' checked' : '') + '> ' + name +
      '</label><button type="button" data-move="up" aria-label="Move ' + name +
      ' up">↑</button><button type="button" data-move="down" aria-label="Move ' +
      name + ' down">↓</button></li>';
  }).join('');
  var html = '<!doctype html><meta charset="utf-8"><meta name="viewport" ' +
    'content="width=device-width, initial-scale=1"><title>Pebble TV Remote settings</title>' +
    '<style>body{font:16px system-ui;margin:1.2rem auto;padding:0 1rem;max-width:28rem}' +
    'input,button{font:inherit}input[type=text],input[type=number]{display:block;padding:.5rem;margin:.25rem 0 1rem}' +
    'ol{padding:0}li{display:flex;align-items:center;gap:.5rem;margin:.35rem 0}li label{flex:1}' +
    'button{min-width:2.5rem;min-height:2.5rem}#error{color:#a12727}</style>' +
    '<h1>Pebble TV Remote</h1><form id="settings">' +
    '<label>TV private IPv4 address <input id="host" type="text" inputmode="decimal" ' +
    'autocomplete="off" placeholder="192.168.x.x" value="' + current.host + '" required></label>' +
    '<label>TV Remote HTTP port <input id="port" type="number" min="1" max="65535" value="' +
    current.port + '" required></label><p>Use the address and port displayed by TV Remote on your Android TV device.</p>' +
    '<h2>App shortcuts</h2><p>Tick the apps to show. Use the arrows to change their order.</p>' +
    '<ol id="shortcuts">' + rows + '</ol><p id="error" role="alert" hidden>Enter a private IPv4 ' +
    'address and a port from 1 to 65535.</p><button type="submit">Save settings</button></form>' +
    '<script>var validate = ' + remote.config.toString() + ';(' + formScript.toString() + ')();</script>';
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

module.exports = page;
