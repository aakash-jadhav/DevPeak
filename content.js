/**
 * Injects page-world hook and forwards bridge messages to the background.
 */
(function () {
  'use strict';

  var BRIDGE = typeof INSPECTOR !== 'undefined' ? INSPECTOR.BRIDGE_TYPE : 'INSPECTOR_BRIDGE_V1';

  try {
    var s = document.createElement('script');
    s.src = chrome.runtime.getURL('injected.js');
    s.onload = function () {
      s.remove();
    };
    (document.documentElement || document.head).appendChild(s);
  } catch (e) {
    return;
  }

  window.addEventListener(
    'message',
    function (event) {
      if (event.source !== window) return;
      var d = event.data;
      if (!d || d.t !== BRIDGE || !d.payload) return;
      var p = d.payload;

      if (p.kind === 'CONSOLE') {
        chrome.runtime.sendMessage({
          type: 'CONSOLE_LOG',
          logType: p.logType,
          message: p.message,
          time: p.time
        });
      } else if (p.kind === 'NETWORK') {
        chrome.runtime.sendMessage({
          type: 'NETWORK_REQUEST',
          method: p.method,
          url: p.url,
          status: p.status,
          time: p.time,
          durationMs: p.durationMs,
          requestType: p.requestType,
          headers: p.headers,
          payload: p.payload,
          response: p.response,
          responseHeaders: p.responseHeaders
        });
      }
    },
    false
  );
})();
