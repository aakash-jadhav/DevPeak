(function () {
  'use strict';

  if (window.__INSPECTOR_PAGE_HOOK__) return;
  window.__INSPECTOR_PAGE_HOOK__ = true;

  var BRIDGE = 'INSPECTOR_BRIDGE_V1';
  var MAX_BYTES = 51200;

  function truncate(str) {
    if (str == null) return '';
    var s = typeof str === 'string' ? str : String(str);
    if (s.length <= MAX_BYTES) return s;
    return s.slice(0, MAX_BYTES) + '\n… [truncated ' + (s.length - MAX_BYTES) + ' chars]';
  }

  function post(payload) {
    try {
      window.postMessage({ t: BRIDGE, payload: payload }, '*');
    } catch (e) {}
  }

  function resolveUrl(url) {
    try {
      return new URL(url, document.baseURI).href;
    } catch (e) {
      return String(url);
    }
  }

  function bodyToString(body) {
    if (body == null || body === '') return '';
    if (typeof body === 'string') return truncate(body);
    if (body instanceof URLSearchParams) return truncate(body.toString());
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      var parts = [];
      try {
        body.forEach(function (v, k) {
          parts.push(k + '=' + (typeof v === 'string' ? v : '[blob]'));
        });
      } catch (e) {
        return '[FormData]';
      }
      return truncate(parts.join('&'));
    }
    if (body instanceof Blob) return '[Blob ' + body.size + ' bytes]';
    if (body instanceof ArrayBuffer) return '[ArrayBuffer ' + body.byteLength + ' bytes]';
    try {
      return truncate(JSON.stringify(body));
    } catch (e) {
      return '[object]';
    }
  }

  function headersToObject(h) {
    if (!h) return {};
    if (typeof Headers !== 'undefined' && h instanceof Headers) {
      var o = {};
      try {
        h.forEach(function (v, k) {
          o[k] = v;
        });
      } catch (e) {}
      return o;
    }
    if (typeof h === 'object') return h;
    return {};
  }

  function responseHeadersToObject(response) {
    var o = {};
    try {
      response.headers.forEach(function (v, k) {
        o[k] = v;
      });
    } catch (e) {}
    return o;
  }

  function readResponseBody(arrayBuffer, contentType) {
    var ct = (contentType || '').toLowerCase();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return '(empty)';
    if (ct.indexOf('json') >= 0 || ct.indexOf('text/') >= 0 || ct.indexOf('javascript') >= 0 || ct.indexOf('xml') >= 0) {
      try {
        var slice = arrayBuffer.byteLength > MAX_BYTES ? arrayBuffer.slice(0, MAX_BYTES) : arrayBuffer;
        var text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
        if (arrayBuffer.byteLength > MAX_BYTES) {
          text += '\n… [truncated binary]';
        }
        return text;
      } catch (e) {
        return '[binary ' + arrayBuffer.byteLength + ' bytes]';
      }
    }
    return '[binary ' + arrayBuffer.byteLength + ' bytes]';
  }

  /* Console */
  ['log', 'warn', 'error', 'info'].forEach(function (level) {
    var orig = console[level];
    console[level] = function () {
      try {
        orig.apply(console, arguments);
      } catch (e) {}
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        if (a === null) parts.push('null');
        else if (a === undefined) parts.push('undefined');
        else if (typeof a === 'object') {
          try {
            parts.push(JSON.stringify(a));
          } catch (e) {
            parts.push(String(a));
          }
        } else parts.push(String(a));
      }
      post({
        kind: 'CONSOLE',
        logType: level,
        message: truncate(parts.join(' ')),
        time: new Date().toLocaleTimeString()
      });
    };
  });

  /* fetch */
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = '';
      var method = 'GET';
      var reqHeaders = {};
      var payload = '';

      if (typeof input === 'string' || (typeof URL !== 'undefined' && input instanceof URL)) {
        url = String(input);
        method = (init && init.method) || 'GET';
        reqHeaders = headersToObject(init && init.headers);
        if (init && init.body != null) payload = bodyToString(init.body);
      } else if (input && typeof input === 'object' && input.url) {
        url = input.url;
        method = (init && init.method) || input.method || 'GET';
        reqHeaders = Object.assign(headersToObject(input.headers), headersToObject(init && init.headers));
        if (init && init.body != null) payload = bodyToString(init.body);
        else if (input.method && input.method !== 'GET' && input.method !== 'HEAD') {
          payload = '(Request body not duplicated — use string URL + init.body to capture)';
        }
      } else {
        url = String(input || '');
        method = (init && init.method) || 'GET';
        reqHeaders = headersToObject(init && init.headers);
        if (init && init.body != null) payload = bodyToString(init.body);
      }
      var t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

      return origFetch.apply(this, arguments).then(function (response) {
        var clone = response.clone();
        clone
          .arrayBuffer()
          .then(function (buf) {
            var text = readResponseBody(buf, clone.headers.get('content-type'));
            post({
              kind: 'NETWORK',
              requestType: 'fetch',
              method: String(method).toUpperCase(),
              url: resolveUrl(url),
              status: response.status,
              time: new Date().toLocaleTimeString(),
              durationMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
              headers: reqHeaders,
              payload: payload || '(empty)',
              response: text,
              responseHeaders: responseHeadersToObject(response)
            });
          })
          .catch(function () {
            post({
              kind: 'NETWORK',
              requestType: 'fetch',
              method: String(method).toUpperCase(),
              url: resolveUrl(url),
              status: response.status,
              time: new Date().toLocaleTimeString(),
              durationMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
              headers: reqHeaders,
              payload: payload || '(empty)',
              response: '[unreadable response]',
              responseHeaders: responseHeadersToObject(response)
            });
          });
        return response;
      });
    };
  }

  /* XMLHttpRequest */
  (function () {
    var XHR = XMLHttpRequest.prototype;
    var origOpen = XHR.open;
    var origSend = XHR.send;
    var origSetHeader = XHR.setRequestHeader;

    XHR.open = function (method, url) {
      this.__insp = {
        method: method,
        url: String(url),
        headers: {},
        t0: typeof performance !== 'undefined' ? performance.now() : Date.now()
      };
      return origOpen.apply(this, arguments);
    };

    XHR.setRequestHeader = function (name, value) {
      if (this.__insp) {
        this.__insp.headers[name] = value;
      }
      return origSetHeader.apply(this, arguments);
    };

    XHR.send = function (body) {
      var xhr = this;
      var insp = xhr.__insp;
      if (insp) {
        insp.payload = bodyToString(body);
      }

      function onEnd() {
        xhr.removeEventListener('loadend', onEnd);
        if (!insp) return;
        var respHeaders = {};
        try {
          var raw = xhr.getAllResponseHeaders();
          if (raw) {
            raw.trim().split(/[\r\n]+/).forEach(function (line) {
              var idx = line.indexOf(':');
              if (idx > 0) {
                respHeaders[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
              }
            });
          }
        } catch (e) {}
        var text = '';
        try {
          text = xhr.responseType === '' || xhr.responseType === 'text' ? xhr.responseText : '[type:' + xhr.responseType + ']';
        } catch (e) {
          text = '[read error]';
        }
        post({
          kind: 'NETWORK',
          requestType: 'xhr',
          method: String(insp.method || 'GET').toUpperCase(),
          url: resolveUrl(insp.url),
          status: xhr.status,
          time: new Date().toLocaleTimeString(),
          durationMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - insp.t0),
          headers: insp.headers,
          payload: insp.payload || '(empty)',
          response: truncate(text),
          responseHeaders: respHeaders
        });
      }

      xhr.addEventListener('loadend', onEnd);
      return origSend.apply(this, arguments);
    };
  })();
})();
