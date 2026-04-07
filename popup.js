/**
 * Popup: per-tab data, filters, clear, export, live updates.
 */
(function () {
  'use strict';

  var cfg = typeof INSPECTOR !== 'undefined' ? INSPECTOR : { MAX_LOGS: 200, MAX_REQUESTS: 200 };

  var currentTabId = null;
  var lastLogs = [];
  var lastRequests = [];

  var STORAGE_KEY_POPUP_TAB = 'inspectorPopupActiveTab';

  function applyMainTab(tabName) {
    var name = tabName === 'network' ? 'network' : 'console';
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    document.querySelectorAll('.panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'panel-' + name);
    });
  }

  function persistMainTab(tabName) {
    var name = tabName === 'network' ? 'network' : 'console';
    try {
      chrome.storage.local.set({ [STORAGE_KEY_POPUP_TAB]: name });
    } catch (e) {}
  }

  function init() {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || tab.id == null) {
        showWarning(true);
        return;
      }
      currentTabId = tab.id;
      var url = tab.url || '';
      if (url.indexOf('chrome-extension://') === 0 || url.indexOf('chrome://') === 0 || url.indexOf('edge://') === 0 || url.indexOf('about:') === 0) {
        showWarning(true);
      } else {
        showWarning(false);
      }

      chrome.storage.local.get([STORAGE_KEY_POPUP_TAB], function (r) {
        if (chrome.runtime.lastError) {
          applyMainTab('console');
        } else {
          applyMainTab(r[STORAGE_KEY_POPUP_TAB]);
        }
        setupTabs();
        setupConsoleCopyDelegation();
        setupNetworkDelegation();
        setupNetworkScrollChaining();
        setupToolbar();
        setupLiveUpdates();
        loadData();
      });
    });
  }

  function showWarning(on) {
    var el = document.getElementById('tab-warning');
    if (el) el.hidden = !on;
  }

  function setupTabs() {
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (t) {
          t.classList.remove('active');
        });
        document.querySelectorAll('.panel').forEach(function (p) {
          p.classList.remove('active');
        });
        tab.classList.add('active');
        var name = tab.getAttribute('data-tab');
        document.getElementById('panel-' + name).classList.add('active');
        persistMainTab(name);
      });
    });
  }

  function setupToolbar() {
    var cs = document.getElementById('console-search');
    var cl = document.getElementById('console-level');
    var ns = document.getElementById('network-search');
    if (cs) cs.addEventListener('input', function () { renderConsoleLogs(lastLogs); });
    if (cl) cl.addEventListener('change', function () { renderConsoleLogs(lastLogs); });
    if (ns) ns.addEventListener('input', function () { renderNetworkRequests(lastRequests); });

    var cc = document.getElementById('clear-console');
    if (cc) {
      cc.addEventListener('click', function () {
        if (currentTabId == null) return;
        chrome.runtime.sendMessage({ type: 'CLEAR_LOGS', tabId: currentTabId }, function () {
          loadData();
        });
      });
    }

    var cn = document.getElementById('clear-network');
    if (cn) {
      cn.addEventListener('click', function () {
        if (currentTabId == null) return;
        chrome.runtime.sendMessage({ type: 'CLEAR_REQUESTS', tabId: currentTabId }, function () {
          loadData();
        });
      });
    }

    var ca = document.getElementById('clear-all');
    if (ca) {
      ca.addEventListener('click', function () {
        if (currentTabId == null) return;
        chrome.runtime.sendMessage({ type: 'CLEAR_ALL', tabId: currentTabId }, function () {
          loadData();
        });
      });
    }

    var ex = document.getElementById('export-json');
    if (ex) {
      ex.addEventListener('click', function () {
        if (currentTabId == null) return;
        chrome.runtime.sendMessage({ type: 'GET_SESSION', tabId: currentTabId }, function (data) {
          if (chrome.runtime.lastError) return;
          var payload = {
            exportedAt: new Date().toISOString(),
            tabId: currentTabId,
            logs: (data && data.logs) || [],
            requests: (data && data.requests) || []
          };
          var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'inspector-tab-' + currentTabId + '.json';
          a.click();
          URL.revokeObjectURL(a.href);
        });
      });
    }
  }

  var loadDebounceTimer = null;
  var LOAD_DEBOUNCE_MS = 300;

  function scheduleLoadData() {
    if (loadDebounceTimer) clearTimeout(loadDebounceTimer);
    loadDebounceTimer = setTimeout(function () {
      loadDebounceTimer = null;
      loadData();
    }, LOAD_DEBOUNCE_MS);
  }

  function setupLiveUpdates() {
    chrome.runtime.onMessage.addListener(function (msg) {
      if (msg && msg.type === 'INSPECTOR_UPDATE' && msg.tabId === currentTabId) {
        scheduleLoadData();
      }
    });
  }

  function setupConsoleCopyDelegation() {
    document.getElementById('console-list').addEventListener('click', function (e) {
      var btn = e.target.closest('.btn-copy');
      if (!btn || !btn.closest('#console-list')) return;
      e.preventDefault();
      e.stopPropagation();
      copyToClipboard(btn.getAttribute('data-copy') || '', btn);
    });
  }

  function setupNetworkDelegation() {
    var netList = document.getElementById('network-list');

    netList.addEventListener(
      'click',
      function (e) {
        var btn = e.target.closest('.btn-copy');
        if (!btn || !netList.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        var id = btn.getAttribute('data-copy-target');
        var el = id ? document.getElementById(id) : null;
        copyToClipboard(el ? el.textContent : '', btn);
      },
      false
    );
  }

  function normalizeWheelDeltaY(e, lineHeight) {
    var y = e.deltaY;
    if (e.deltaMode === 1) {
      y *= lineHeight != null ? lineHeight : 16;
    } else if (e.deltaMode === 2) {
      y *= lineHeight != null ? lineHeight : 100;
    }
    return y;
  }

  /**
   * When a network detail tab panel hits top/bottom, forward wheel delta to #network-list.
   */
  function setupNetworkScrollChaining() {
    var netList = document.getElementById('network-list');
    if (!netList) return;
    netList.addEventListener(
      'wheel',
      function (e) {
        var panel = e.target.closest('.detail-tab-panel');
        if (!panel || !netList.contains(panel) || panel.hidden) return;

        var el = panel;
        var st = el.scrollTop;
        var ch = el.clientHeight;
        var sh = el.scrollHeight;
        var dy = normalizeWheelDeltaY(e, el.clientHeight);
        if (dy === 0) return;

        var eps = 2;
        var cannotScrollInner = sh <= ch + eps;
        var atTop = st <= eps;
        var atBottom = st + ch >= sh - eps;

        if (cannotScrollInner) {
          e.preventDefault();
          netList.scrollTop += dy;
          return;
        }
        if (dy > 0 && atBottom) {
          e.preventDefault();
          netList.scrollTop += dy;
        } else if (dy < 0 && atTop) {
          e.preventDefault();
          netList.scrollTop += dy;
        }
      },
      { passive: false, capture: true }
    );
  }

  /** Scroll the network list so the expanded row (and its inner scrollbar) stays in view */
  function scrollRequestRowIntoView(requestRow) {
    if (!requestRow) return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        try {
          requestRow.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
            behavior: 'smooth'
          });
        } catch (err) {
          requestRow.scrollIntoView(false);
        }
      });
    });
  }

  function bindRequestRowInteractions(row) {
    var header = row.querySelector('.request-header');
    var details = row.querySelector('.request-details');
    if (!header || !details) return;

    var scrollKey = '_detailTabScroll';
    if (!row[scrollKey]) row[scrollKey] = {};

    function toggleExpand() {
      var expanded = row.classList.contains('expanded');
      var willExpand = !expanded;
      row.classList.toggle('expanded', willExpand);
      header.setAttribute('aria-expanded', String(willExpand));
      details.setAttribute('aria-hidden', willExpand ? 'false' : 'true');
      if ('inert' in details) details.inert = !willExpand;
      if (willExpand) {
        scrollRequestRowIntoView(row);
      }
    }

    header.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleExpand();
    });

    header.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggleExpand();
    });

    var tabButtons = row.querySelectorAll('.detail-tab');
    var panels = row.querySelectorAll('.detail-tab-panel');

    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var name = btn.getAttribute('data-detail-tab');
        if (!name) return;

        panels.forEach(function (p) {
          if (!p.hidden) {
            var key = p.getAttribute('data-detail-tab');
            if (key) row[scrollKey][key] = p.scrollTop;
          }
        });

        panels.forEach(function (p) {
          var tabName = p.getAttribute('data-detail-tab');
          var show = tabName === name;
          p.hidden = !show;
          if (show) {
            var saved = row[scrollKey][name];
            p.scrollTop = typeof saved === 'number' ? saved : 0;
          }
        });

        tabButtons.forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-detail-tab') === name);
        });

        scrollRequestRowIntoView(row);
      });
    });

    if ('inert' in details) details.inert = !row.classList.contains('expanded');
  }

  var copyFeedbackTimers = new WeakMap();

  function flashCopyButton(btn, ok) {
    if (!btn || btn.nodeType !== 1) return;
    ok = ok !== false;
    var prev = copyFeedbackTimers.get(btn);
    if (prev) clearTimeout(prev);
    var orig = btn.getAttribute('data-label-backup');
    if (orig == null) {
      orig = btn.textContent;
      btn.setAttribute('data-label-backup', orig);
    }
    btn.classList.remove('btn-copy--success', 'btn-copy--error');
    btn.classList.add(ok ? 'btn-copy--success' : 'btn-copy--error');
    btn.textContent = ok ? '✓' : '!';
    var t = setTimeout(function () {
      copyFeedbackTimers.delete(btn);
      btn.classList.remove('btn-copy--success', 'btn-copy--error');
      btn.textContent = btn.getAttribute('data-label-backup') || orig || 'Copy';
    }, 1800);
    copyFeedbackTimers.set(btn, t);
  }

  function copyToClipboard(text, buttonEl) {
    var t = text != null ? String(text) : '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(t)
        .then(
          function () {
            flashCopyButton(buttonEl, true);
          },
          function () {
            flashCopyButton(buttonEl, false);
          }
        );
    } else {
      flashCopyButton(buttonEl, false);
    }
  }

  function captureExpandedDetailState(listEl) {
    var out = [];
    if (!listEl) return out;
    listEl.querySelectorAll('.request-row.expanded').forEach(function (row) {
      var id = row.getAttribute('data-capture-id');
      if (!id) return;
      var activeBtn = row.querySelector('.detail-tab.active');
      var activeTab = (activeBtn && activeBtn.getAttribute('data-detail-tab')) || 'payload';
      var scrolls = {};
      row.querySelectorAll('.detail-tab-panel').forEach(function (p) {
        var t = p.getAttribute('data-detail-tab');
        if (t) scrolls[t] = p.scrollTop;
      });
      out.push({ id: id, activeTab: activeTab, scrolls: scrolls });
    });
    return out;
  }

  function restoreExpandedDetailState(states) {
    if (!states || !states.length) return;
    states.forEach(function (s) {
      var row = document.querySelector(
        '#network-list .request-row[data-capture-id="' + s.id.replace(/"/g, '') + '"]'
      );
      if (!row) return;
      var details = row.querySelector('.request-details');
      var header = row.querySelector('.request-header');
      if (!details || !header) return;

      row.classList.add('expanded');
      header.setAttribute('aria-expanded', 'true');
      details.setAttribute('aria-hidden', 'false');
      if ('inert' in details) details.inert = false;

      var tabName = s.activeTab || 'payload';
      var scrollKey = '_detailTabScroll';
      row[scrollKey] = Object.assign({}, s.scrolls || {});

      row.querySelectorAll('.detail-tab').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-detail-tab') === tabName);
      });
      row.querySelectorAll('.detail-tab-panel').forEach(function (p) {
        var t = p.getAttribute('data-detail-tab');
        var show = t === tabName;
        p.hidden = !show;
        var st =
          s.scrolls && typeof s.scrolls[t] === 'number' ? s.scrolls[t] : 0;
        p.scrollTop = st;
      });
    });
  }

  function loadData() {
    if (currentTabId == null) return;

    var consoleList = document.getElementById('console-list');
    var networkList = document.getElementById('network-list');
    var consoleScroll = consoleList.scrollTop;
    var networkScroll = networkList.scrollTop;
    var detailState = captureExpandedDetailState(networkList);

    chrome.runtime.sendMessage({ type: 'GET_LOGS', tabId: currentTabId }, function (logs) {
      if (chrome.runtime.lastError) return;
      lastLogs = Array.isArray(logs) ? logs : [];
      renderConsoleLogs(lastLogs);
      consoleList.scrollTop = consoleScroll;
    });

    chrome.runtime.sendMessage({ type: 'GET_REQUESTS', tabId: currentTabId }, function (requests) {
      if (chrome.runtime.lastError) return;
      lastRequests = Array.isArray(requests) ? requests : [];
      renderNetworkRequests(lastRequests, detailState);
      networkList.scrollTop = networkScroll;
    });
  }

  function filterConsoleLogs(logs) {
    var searchEl = document.getElementById('console-search');
    var levelEl = document.getElementById('console-level');
    var q = (searchEl && searchEl.value.trim().toLowerCase()) || '';
    var level = (levelEl && levelEl.value) || 'all';

    return logs.filter(function (entry) {
      if (level !== 'all' && (entry.type || 'log') !== level) return false;
      if (!q) return true;
      var msg = (entry.message != null ? String(entry.message) : '').toLowerCase();
      return msg.indexOf(q) >= 0;
    });
  }

  function filterNetworkRequests(requests) {
    var searchEl = document.getElementById('network-search');
    var q = (searchEl && searchEl.value.trim().toLowerCase()) || '';
    if (!q) return requests;
    return requests.filter(function (req) {
      var url = (req.url || '').toLowerCase();
      var method = (req.method || '').toLowerCase();
      var rt = (req.requestType || '').toLowerCase();
      return url.indexOf(q) >= 0 || method.indexOf(q) >= 0 || rt.indexOf(q) >= 0;
    });
  }

  function renderConsoleLogs(logs) {
    var list = document.getElementById('console-list');
    list.innerHTML = '';
    var filtered = filterConsoleLogs(logs.slice(-cfg.MAX_LOGS));
    filtered.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'log-row log-' + (entry.type || 'log');
      var msg = entry.message != null ? String(entry.message) : '';
      row.innerHTML =
        '<span class="log-time">' + escapeHtml(entry.time || '') + '</span>' +
        '<span class="log-type">[' + escapeHtml((entry.type || 'log').toUpperCase()) + ']</span>' +
        '<span class="log-msg">' + escapeHtml(msg) + '</span>' +
        '<button type="button" class="btn-copy" data-copy="' + escapeAttr(msg) + '">Copy</button>';
      list.appendChild(row);
    });
  }

  function extractToken(headers) {
    if (!headers || typeof headers !== 'object') return '(none)';
    var auth = headers.Authorization || headers.authorization;
    if (typeof auth === 'string' && auth.length > 0) {
      return auth.length > 200 ? auth.slice(0, 200) + '…' : auth;
    }
    return '(none)';
  }

  function renderNetworkRequests(requests, preservedDetailState) {
    var list = document.getElementById('network-list');
    var prevState = preservedDetailState || captureExpandedDetailState(list);
    list.innerHTML = '';
    var filtered = filterNetworkRequests(requests.slice(-cfg.MAX_REQUESTS));
    filtered.forEach(function (req, i) {
      var row = document.createElement('div');
      row.className = 'request-row';
      if (req.durationMs != null && req.durationMs >= 1000) {
        row.classList.add('request-slow');
      }
      row.dataset.index = String(i);
      row.dataset.captureId = String(req.id != null ? req.id : 'i' + i);

      var idBase = 'net-' + i + '-' + Math.random().toString(36).slice(2, 8);
      var hId = idBase + '-h';
      var pId = idBase + '-p';
      var rId = idBase + '-r';
      var rhId = idBase + '-rh';
      var uId = idBase + '-u';
      var tId = idBase + '-t';

      var headersStr = formatHeaders(req.headers);
      var payloadStr = formatBody(req.payload);
      var responseStr = formatBody(req.response);
      var respHeadersStr = formatHeaders(req.responseHeaders);
      var urlFull = req.url != null ? String(req.url) : '';
      var tokenStr = extractToken(req.headers);
      var statusLabel = req.status != null ? String(req.status) + ' OK' : '-';
      var dur =
        req.durationMs != null
          ? ' · ' + (req.durationMs >= 1000 ? (req.durationMs / 1000).toFixed(1) + 's' : req.durationMs + 'ms')
          : '';

      row.innerHTML =
        '<div class="request-header" role="button" tabindex="0" aria-expanded="false">' +
        '<span class="chevron" aria-hidden="true">' +
        '<svg class="chevron-svg" viewBox="0 0 12 12" width="12" height="12" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M3.25 1.75 L8.75 6 L3.25 10.25 Z" fill="currentColor"/>' +
        '</svg></span>' +
        '<span class="req-status">' + escapeHtml(String(req.status != null ? req.status : '-')) + '</span> ' +
        '<span class="req-method">' + escapeHtml(req.method || 'GET') + '</span> ' +
        '<span class="req-url">' + escapeHtml(shortUrl(urlFull)) + '</span> ' +
        '<span class="req-time">' + escapeHtml(String(req.time || '-')) + escapeHtml(dur) + '</span> ' +
        '<span class="req-type">' + escapeHtml(req.requestType || '') + '</span>' +
        '</div>' +
        '<div class="request-details-collapse">' +
        '<div class="request-details" role="region" aria-hidden="true">' +
        '<div class="detail-toolbar">' +
        '<div class="detail-tabs" role="tablist">' +
        '<button type="button" class="detail-tab active" data-detail-tab="payload" role="tab">Payload</button>' +
        '<button type="button" class="detail-tab" data-detail-tab="response" role="tab">Response</button>' +
        '<button type="button" class="detail-tab" data-detail-tab="token" role="tab">Token</button>' +
        '<button type="button" class="detail-tab" data-detail-tab="headers" role="tab">Headers</button>' +
        '<button type="button" class="detail-tab" data-detail-tab="url" role="tab">URL</button>' +
        '</div>' +
        '<button type="button" class="btn-copy btn-copy-inline" data-copy-target="' + uId + '">Copy URL</button>' +
        '</div>' +
        '<div class="detail-panels">' +
        '<div class="detail-tab-panel" data-detail-tab="payload" role="tabpanel">' +
        '<pre class="detail-pre" id="' + pId + '">' + escapeHtml(payloadStr) + '</pre>' +
        '</div>' +
        '<div class="detail-tab-panel" data-detail-tab="response" hidden role="tabpanel">' +
        '<pre class="detail-pre" id="' + rId + '">' + escapeHtml(responseStr) + '</pre>' +
        '</div>' +
        '<div class="detail-tab-panel" data-detail-tab="token" hidden role="tabpanel">' +
        '<pre class="detail-pre" id="' + tId + '">' + escapeHtml(tokenStr) + '</pre>' +
        '</div>' +
        '<div class="detail-tab-panel" data-detail-tab="headers" hidden role="tabpanel">' +
        '<pre class="detail-pre" id="' + hId + '">' + escapeHtml(headersStr) + '</pre>' +
        '<pre class="detail-pre detail-pre-sub" id="' + rhId + '">' + escapeHtml(respHeadersStr) + '</pre>' +
        '</div>' +
        '<div class="detail-tab-panel" data-detail-tab="url" hidden role="tabpanel">' +
        '<pre class="detail-pre" id="' + uId + '">' + escapeHtml(urlFull) + '</pre>' +
        '</div>' +
        '</div>' +
        '<div class="detail-footer">' +
        '<button type="button" class="btn-copy" data-copy-target="' + pId + '">Copy payload</button>' +
        '<span class="detail-status">' + escapeHtml(statusLabel) + '</span>' +
        '<button type="button" class="btn-copy" data-copy-target="' + rId + '">Copy response</button>' +
        '</div>' +
        '</div>' +
        '</div>';

      list.appendChild(row);
      bindRequestRowInteractions(row);
    });
    restoreExpandedDetailState(prevState);
  }

  function shortUrl(url) {
    if (!url) return '';
    try {
      var u = new URL(url);
      var path = u.pathname + u.search;
      return path || url;
    } catch (e) {
      return url.length > 48 ? url.slice(0, 45) + '…' : url;
    }
  }

  function formatHeaders(h) {
    if (h == null || typeof h !== 'object') return '(none)';
    var keys = Object.keys(h);
    if (keys.length === 0) return '(none)';
    try {
      return JSON.stringify(h, null, 2);
    } catch (e) {
      return String(h);
    }
  }

  function formatBody(body) {
    if (body === undefined || body === null) return '(empty)';
    if (typeof body === 'string') {
      var t = body.trim();
      if (t.charAt(0) === '{' || t.charAt(0) === '[') {
        try {
          return JSON.stringify(JSON.parse(t), null, 2);
        } catch (e) {
          return body;
        }
      }
      return body;
    }
    try {
      return JSON.stringify(body, null, 2);
    } catch (e) {
      return String(body);
    }
  }

  function escapeHtml(s) {
    var div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
