/**
 * Capture auth + GraphQL query IDs. Proxy media downloads.
 */

const GRAPHQL_PATTERN =
  /\/graphql\/([^/]+)\/(Bookmarks|BookmarkFoldersSlice|BookmarkFolderTimeline|Likes)\b/;

const CAPTURE_HEADERS = [
  'authorization',
  'x-csrf-token',
  'x-client-uuid',
  'x-client-transaction-id',
];

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    try {
      const url = new URL(details.url);
      const headerMap = {};

      for (const h of details.requestHeaders || []) {
        const name = h.name.toLowerCase();
        if (CAPTURE_HEADERS.includes(name)) headerMap[name] = h.value;
      }

      const match = url.pathname.match(GRAPHQL_PATTERN);
      if (match) {
        const [, queryId, operation] = match;
        headerMap[`queryId_${operation}`] = queryId;
      }

      const featuresParam = url.searchParams.get('features');
      if (featuresParam) headerMap.captured_features = featuresParam;

      if (!Object.keys(headerMap).length) return;

      chrome.storage.local.get('xmarks_creds', (result) => {
        const prev = result.xmarks_creds || {};
        chrome.storage.local.set({
          xmarks_creds: { ...prev, ...headerMap, captured_at: Date.now() },
        });
      });
    } catch {
      /* ignore */
    }
  },
  {
    urls: [
      'https://x.com/i/api/graphql/*',
      'https://twitter.com/i/api/graphql/*',
    ],
    types: ['xmlhttprequest'],
  },
  ['requestHeaders', 'extraHeaders']
);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'DOWNLOAD') {
    chrome.downloads
      .download({
        url: msg.url,
        filename: msg.filename,
        conflictAction: 'uniquify',
        saveAs: false,
      })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});

chrome.action.onClicked.addListener(async (tab) => {
  const url = tab?.url || '';
  if (/x\.com\/i\/(bookmarks|history)|twitter\.com\/i\/(bookmarks|history)/.test(url)) return;
  await chrome.tabs.create({ url: 'https://x.com/i/history' });
});
