importScripts('utils/constants.js');

(function () {
  'use strict';

  var buckets = new Map();
  var SENSITIVE = {
    authorization: 1,
    cookie: 1,
    'set-cookie': 1,
    'x-api-key': 1,
    'x-auth-token': 1,
    'proxy-authorization': 1
  };

  function getBucket(tabId) {
    if (tabId == null) return null;
    if (!buckets.has(tabId)) {
      buckets.set(tabId, { logs: [], requests: [], _hydrated: false });
    }
    return buckets.get(tabId);
  }

  function redactHeaders(h) {
    if (!h || typeof h !== 'object') return {};
    var out = {};
    var keys = Object.keys(h);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (SENSITIVE.hasOwnProperty(String(k).toLowerCase())) {
        out[k] = '[redacted]';
      } else {
        out[k] = h[k];
      }
    }
    return out;
  }

  function trimForStorage(str) {
    if (str == null) return '';
    var s = typeof str === 'string' ? str : String(str);
    var max = INSPECTOR.MAX_CAPTURE_BYTES;
    if (s.length <= max) return s;
    return s.slice(0, max) + '… [truncated]';
  }

  function normalizeRequestIds(b) {
    if (!b || !b.requests) return;
    var maxId = 0;
    for (var i = 0; i < b.requests.length; i++) {
      var r = b.requests[i];
      if (r.id != null && r.id > maxId) maxId = r.id;
    }
    var next = Math.max(typeof b.nextReqId === 'number' ? b.nextReqId : 1, maxId + 1);
    for (var j = 0; j < b.requests.length; j++) {
      var r2 = b.requests[j];
      if (r2.id == null) r2.id = next++;
    }
    b.nextReqId = next;
  }

  function persistTab(tabId, b) {
    try {
      var key = 'insp_' + tabId;
      var payload = {};
      payload[key] = {
        logs: b.logs,
        requests: b.requests,
        nextReqId: b.nextReqId
      };
      chrome.storage.session.set(payload);
    } catch (e) {}
  }

  function broadcast(tabId) {
    chrome.runtime.sendMessage({ type: 'INSPECTOR_UPDATE', tabId: tabId }).catch(function () {});
  }

  function ensureHydrated(tabId, callback) {
    var b = getBucket(tabId);
    if (!b || b._hydrated) {
      callback(b);
      return;
    }
    b._hydrated = true;
    var key = 'insp_' + tabId;
    chrome.storage.session.get(key, function (r) {
      var d = r[key];
      if (d) {
        if (b.logs.length === 0 && d.logs && d.logs.length) b.logs = d.logs;
        if (b.requests.length === 0 && d.requests && d.requests.length) b.requests = d.requests;
        if (d.nextReqId != null) {
          b.nextReqId = Math.max(typeof b.nextReqId === 'number' ? b.nextReqId : 1, d.nextReqId);
        }
      }
      normalizeRequestIds(b);
      callback(b);
    });
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    var tabId = message.tabId != null ? message.tabId : sender.tab && sender.tab.id;

    if (message.type === 'CONSOLE_LOG') {
      var b = getBucket(tabId);
      if (!b) {
        sendResponse({ ok: false });
        return false;
      }
      var msg = message.message != null ? String(message.message) : '';
      if (msg.indexOf(INSPECTOR.NOISE_PREFIX) === 0) {
        sendResponse({ ok: true });
        return false;
      }
      b.logs.push({
        type: message.logType || 'log',
        message: trimForStorage(msg),
        time: message.time || new Date().toLocaleTimeString()
      });
      if (b.logs.length > INSPECTOR.MAX_LOGS) {
        b.logs = b.logs.slice(-INSPECTOR.MAX_LOGS);
      }
      persistTab(tabId, b);
      broadcast(tabId);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'NETWORK_REQUEST') {
      var b = getBucket(tabId);
      if (!b) {
        sendResponse({ ok: false });
        return false;
      }
      normalizeRequestIds(b);
      var newId = b.nextReqId++;
      b.requests.push({
        id: newId,
        method: message.method || 'GET',
        url: message.url || '',
        status: message.status,
        time: message.time || new Date().toLocaleTimeString(),
        durationMs: message.durationMs,
        requestType: message.requestType || 'unknown',
        headers: redactHeaders(message.headers || {}),
        payload: trimForStorage(message.payload),
        response: trimForStorage(message.response),
        responseHeaders: redactHeaders(message.responseHeaders || {})
      });
      if (b.requests.length > INSPECTOR.MAX_REQUESTS) {
        b.requests = b.requests.slice(-INSPECTOR.MAX_REQUESTS);
      }
      persistTab(tabId, b);
      broadcast(tabId);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'GET_LOGS') {
      ensureHydrated(message.tabId, function (bucket) {
        sendResponse(bucket ? bucket.logs : []);
      });
      return true;
    }

    if (message.type === 'GET_REQUESTS') {
      ensureHydrated(message.tabId, function (bucket) {
        sendResponse(bucket ? bucket.requests : []);
      });
      return true;
    }

    if (message.type === 'GET_SESSION') {
      ensureHydrated(message.tabId, function (bucket) {
        sendResponse({
          logs: bucket ? bucket.logs : [],
          requests: bucket ? bucket.requests : []
        });
      });
      return true;
    }

    if (message.type === 'CLEAR_LOGS') {
      ensureHydrated(message.tabId, function (bucket) {
        if (bucket) {
          bucket.logs = [];
          persistTab(message.tabId, bucket);
          broadcast(message.tabId);
        }
        sendResponse({ ok: true });
      });
      return true;
    }

    if (message.type === 'CLEAR_REQUESTS') {
      ensureHydrated(message.tabId, function (bucket) {
        if (bucket) {
          bucket.requests = [];
          persistTab(message.tabId, bucket);
          broadcast(message.tabId);
        }
        sendResponse({ ok: true });
      });
      return true;
    }

    if (message.type === 'CLEAR_ALL') {
      ensureHydrated(message.tabId, function (bucket) {
        if (bucket) {
          bucket.logs = [];
          bucket.requests = [];
          persistTab(message.tabId, bucket);
          broadcast(message.tabId);
        }
        sendResponse({ ok: true });
      });
      return true;
    }

    return false;
  });

  chrome.tabs.onRemoved.addListener(function (tid) {
    buckets.delete(tid);
    try {
      chrome.storage.session.remove('insp_' + tid);
    } catch (e) {}
  });
})();
