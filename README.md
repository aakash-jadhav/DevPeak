# Network Inspector

A **Chrome extension (Manifest V3)** that shows **console output** and **network activity** from the current tab in a popup—useful when you do not want to keep DevTools open.

## Features

### Console

- Captures **`console.log`**, **`console.info`**, **`console.warn`**, and **`console.error`** from the page.
- Chronological list with **timestamp**, **level**, and **message** (color-coded by level).
- **Search** messages and **filter** by level (log / info / warn / error / all).
- **Copy** individual log lines.
- **Clear** console buffer for the current tab.

### Network

- Records **`fetch`** and **`XMLHttpRequest`** calls made by the page (iframes included).
- Shows **method**, **short URL**, **status**, **time**, **duration**, and **type** (fetch / xhr).
- **Expand** a row to inspect **Payload**, **Response**, **Token** (from `Authorization` when present), **request/response headers**, and **full URL**.
- **Inner tabs** to switch between those views; **Copy URL**, **Copy payload**, and **Copy response** with brief success feedback.
- **Search** by URL, method, or request type.
- **Slow requests** (about 1s+) are highlighted.
- Sensitive header values (**Authorization**, **Cookie**, **Set-Cookie**, **X-Api-Key**, etc.) are **redacted** before storage (see in-popup hint).

### General

- Data is kept **per browser tab** (switch tabs → different capture buffers).
- **Last 200** console lines and **last 200** network entries per tab (large bodies truncated).
- **Live updates** while the popup is open; **session storage** helps survive short service-worker sleeps.
- **Export JSON** (logs + requests for the current tab) and **Clear all**.
- **Remembers** whether you last used **Console** or **Networks** when you reopen the popup.
- **Dark-themed** UI with smooth expand/collapse for network rows.

## How to install (development)

1. Open Chrome and go to **`chrome://extensions`**.
2. Turn **Developer mode** on (top right).
3. Click **Load unpacked**.
4. Select this folder (the one that contains **`manifest.json`**).

No build step is required; the extension uses plain HTML, CSS, and JavaScript.

## How to use

1. Open a **normal website** (not `chrome://`, `edge://`, the Chrome Web Store, or another extension page—those URLs usually cannot run this extension’s content scripts).
2. **Reload the page** after installing or updating the extension so the capture script is injected.
3. Click the extension **toolbar icon** to open the popup.
4. Use **Console** to watch logs, or **Networks** to watch requests.
5. On **Networks**, click the **row header** (not the body) to expand or collapse details; use the inner tabs for Payload, Response, etc.
6. After code changes, go to **`chrome://extensions`** and click **Reload** on this extension, then **reload the tab** you are testing.

### Tips

- If the popup says the page cannot be inspected, switch to a regular **https/http** page.
- If you do not see new data, confirm the extension is reloaded and the **page was refreshed**.
- Very strict **Content Security Policy** on a site might block the injected page script; most sites allow extension scripts.

## Permissions (why they exist)

| Permission        | Purpose |
|-------------------|---------|
| **`storage`**     | Persist last popup tab (Console vs Networks), session backup of captures. |
| **`tabs`**        | Know the **active tab** so logs/requests are scoped to that tab. |
| **`<all_urls>`**  | Inject the content script on websites you visit. |

## Project layout (main files)

```
manifest.json      # MV3 manifest
icons/icon.png     # Toolbar & extension icons
popup.html / .css / .js   # Popup UI
background.js      # Per-tab buffers, redaction, messaging
content.js         # Injects page hook and forwards messages
injected.js        # Page context: console + fetch/XHR hooks
utils/constants.js # Shared limits and bridge constants
```

## Privacy note

This tool is for **local debugging**. Captured data stays in the extension (and Chrome **session** storage) for the current session behavior; treat exported JSON as sensitive if your site logs tokens or PII.

## License

Use and modify as needed for your own projects.
