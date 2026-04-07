/**
 * Popup script - handles tab switching and requests data from background.
 */
(function () {
  'use strict';

  const MAX_LOGS = 200;
  const MAX_REQUESTS = 200;

  function init() {
    setupTabs();
    setupConsoleCopyDelegation();
    setupNetworkDelegation();
    loadData();
  }

  function setupTabs() {
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        const panelId = 'panel-' + tab.dataset.tab;
        document.getElementById(panelId).classList.add('active');
      });
    });
  }

  function setupConsoleCopyDelegation() {
    document.getElementById('console-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-copy');
      if (!btn || !btn.closest('#console-list')) return;
      e.preventDefault();
      e.stopPropagation();
      const text = btn.getAttribute('data-copy') || '';
      copyToClipboard(text);
    });
  }

  function setupNetworkDelegation() {
    const netList = document.getElementById('network-list');

    netList.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('.btn-copy');
        if (!btn || !netList.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute('data-copy-target');
        const el = id ? document.getElementById(id) : null;
        const text = el ? el.textContent : '';
        copyToClipboard(text);
      },
      false
    );

    netList.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('.request-details')) {
          e.stopPropagation();
        }
      },
      true
    );

    netList.addEventListener(
      'mousedown',
      (e) => {
        if (e.target.closest('.request-details')) {
          e.stopPropagation();
        }
      },
      true
    );
  }

  function bindRequestRowInteractions(row) {
    const header = row.querySelector('.request-header');
    const details = row.querySelector('.request-details');
    if (!header || !details) return;

    const scrollKey = '_detailTabScroll';
    if (!row[scrollKey]) row[scrollKey] = {};

    function toggleExpand() {
      const wasHidden = details.hidden;
      details.hidden = !wasHidden;
      row.classList.toggle('expanded', !wasHidden);
      header.setAttribute('aria-expanded', String(!wasHidden));
    }

    header.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleExpand();
    });

    header.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggleExpand();
    });

    details.addEventListener('click', (e) => e.stopPropagation());
    details.addEventListener('mousedown', (e) => e.stopPropagation());

    const tabButtons = row.querySelectorAll('.detail-tab');
    const panels = row.querySelectorAll('.detail-tab-panel');

    tabButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const name = btn.getAttribute('data-detail-tab');
        if (!name) return;

        panels.forEach((p) => {
          if (!p.hidden) {
            const key = p.getAttribute('data-detail-tab');
            if (key) row[scrollKey][key] = p.scrollTop;
          }
        });

        panels.forEach((p) => {
          const tabName = p.getAttribute('data-detail-tab');
          const show = tabName === name;
          p.hidden = !show;
          if (show) {
            const saved = row[scrollKey][name];
            p.scrollTop = typeof saved === 'number' ? saved : 0;
          }
        });

        tabButtons.forEach((b) =>
          b.classList.toggle('active', b.getAttribute('data-detail-tab') === name)
        );
      });
    });
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  }

  function loadData() {
    const consoleList = document.getElementById('console-list');
    const networkList = document.getElementById('network-list');
    const consoleScroll = consoleList.scrollTop;
    const networkScroll = networkList.scrollTop;

    chrome.runtime.sendMessage({ type: 'GET_LOGS' }, (logs) => {
      if (chrome.runtime.lastError) return;
      renderConsoleLogs(Array.isArray(logs) ? logs : []);
      consoleList.scrollTop = consoleScroll;
    });
    chrome.runtime.sendMessage({ type: 'GET_REQUESTS' }, (requests) => {
      if (chrome.runtime.lastError) return;
      renderNetworkRequests(Array.isArray(requests) ? requests : []);
      networkList.scrollTop = networkScroll;
    });
  }

  function renderConsoleLogs(logs) {
    const list = document.getElementById('console-list');
    list.innerHTML = '';
    logs.slice(-MAX_LOGS).forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'log-row log-' + (entry.type || 'log');
      const msg = entry.message != null ? String(entry.message) : '';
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
    const auth = headers.Authorization || headers.authorization;
    if (typeof auth === 'string' && auth.length > 0) return auth.length > 200 ? auth.slice(0, 200) + '…' : auth;
    return '(none)';
  }

  function renderNetworkRequests(requests) {
    const list = document.getElementById('network-list');
    list.innerHTML = '';
    (requests.slice(-MAX_REQUESTS) || []).forEach((req, i) => {
      const row = document.createElement('div');
      row.className = 'request-row';
      row.dataset.index = String(i);

      const idBase = 'net-' + i + '-' + Math.random().toString(36).slice(2, 8);
      const hId = idBase + '-h';
      const pId = idBase + '-p';
      const rId = idBase + '-r';
      const rhId = idBase + '-rh';
      const uId = idBase + '-u';
      const tId = idBase + '-t';

      const headersStr = formatHeaders(req.headers);
      const payloadStr = formatBody(req.payload);
      const responseStr = formatBody(req.response);
      const respHeadersStr = formatHeaders(req.responseHeaders);
      const urlFull = req.url != null ? String(req.url) : '';
      const tokenStr = extractToken(req.headers);
      const statusLabel = req.status != null ? String(req.status) + ' OK' : '-';

      row.innerHTML =
        '<div class="request-header" role="button" tabindex="0" aria-expanded="false">' +
        '<span class="chevron" aria-hidden="true">▶</span>' +
        '<span class="req-status">' + escapeHtml(String(req.status != null ? req.status : '-')) + '</span> ' +
        '<span class="req-method">' + escapeHtml(req.method || 'GET') + '</span> ' +
        '<span class="req-url">' + escapeHtml(shortUrl(urlFull)) + '</span> ' +
        '<span class="req-time">' + escapeHtml(String(req.time || '-')) + '</span>' +
        '<span class="req-type">' + escapeHtml(req.requestType || '') + '</span>' +
        '</div>' +
        '<div class="request-details" hidden>' +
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
        '</div>';

      list.appendChild(row);
      bindRequestRowInteractions(row);
    });
  }

  function shortUrl(url) {
    if (!url) return '';
    try {
      const u = new URL(url);
      return u.pathname + u.search || url;
    } catch (e) {
      return url.length > 48 ? url.slice(0, 45) + '…' : url;
    }
  }

  function formatHeaders(h) {
    if (h == null || typeof h !== 'object') return '(none)';
    const keys = Object.keys(h);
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
      const t = body.trim();
      if (t.startsWith('{') || t.startsWith('[')) {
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
    const div = document.createElement('div');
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
