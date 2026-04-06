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

    netList.addEventListener('click', (e) => {
      const header = e.target.closest('.request-header');
      if (header && netList.contains(header)) {
        e.preventDefault();
        const row = header.closest('.request-row');
        if (!row) return;
        const details = row.querySelector('.request-details');
        if (!details) return;
        const wasHidden = details.hidden;
        details.hidden = !wasHidden;
        row.classList.toggle('expanded', !wasHidden);
        header.setAttribute('aria-expanded', String(!wasHidden));
        return;
      }

      const btn = e.target.closest('.btn-copy');
      if (btn && netList.contains(btn)) {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute('data-copy-target');
        const el = id ? document.getElementById(id) : null;
        const text = el ? el.textContent : '';
        copyToClipboard(text);
      }
    });

    netList.addEventListener('keydown', (e) => {
      const header = e.target.closest('.request-header');
      if (!header || !netList.contains(header)) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      header.click();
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

      const headersStr = formatHeaders(req.headers);
      const payloadStr = formatBody(req.payload);
      const responseStr = formatBody(req.response);
      const respHeadersStr = formatHeaders(req.responseHeaders);

      row.innerHTML =
        '<div class="request-header" role="button" tabindex="0" aria-expanded="false">' +
        '<span class="chevron" aria-hidden="true">▶</span>' +
        '<span class="req-method">' + escapeHtml(req.method || 'GET') + '</span> ' +
        '<span class="req-url">' + escapeHtml(req.url || '') + '</span> ' +
        '<span class="req-status">' + escapeHtml(String(req.status != null ? req.status : '-')) + '</span> ' +
        '<span class="req-time">' + escapeHtml(String(req.time || '-')) + '</span>' +
        '<span class="req-type">' + escapeHtml(req.requestType || '') + '</span>' +
        '</div>' +
        '<div class="request-details" hidden>' +
        '<div class="detail-section"><h4>Request headers</h4><pre class="detail-pre" id="' + hId + '">' +
        escapeHtml(headersStr) + '</pre></div>' +
        '<div class="detail-section"><h4>Payload</h4><pre class="detail-pre" id="' + pId + '">' +
        escapeHtml(payloadStr) + '</pre>' +
        '<div class="detail-actions"><button type="button" class="btn-copy" data-copy-target="' + pId + '">Copy Request Payload</button></div></div>' +
        '<div class="detail-section"><h4>Response</h4><pre class="detail-pre" id="' + rId + '">' +
        escapeHtml(responseStr) + '</pre>' +
        '<div class="detail-actions"><button type="button" class="btn-copy" data-copy-target="' + rId + '">Copy Response</button></div></div>' +
        '<div class="detail-section"><h4>Response headers</h4><pre class="detail-pre" id="' + rhId + '">' +
        escapeHtml(respHeadersStr) + '</pre></div>' +
        '</div>';

      list.appendChild(row);
    });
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
