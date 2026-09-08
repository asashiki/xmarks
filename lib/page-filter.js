/**
 * MAIN world, document_start.
 * Home + profile feeds: drop hidden tweets from GraphQL, keep cursors.
 * History is not touched here.
 */
(function XmarksFeedFilter() {
  // Keep in sync with content.js — Home/profile Hide UI is unfinished / rarely used.
  const ENABLE_TIMELINE_HIDE_UI = false;
  if (!ENABLE_TIMELINE_HIDE_UI) return;

  const EMPTY = { quote: false, photo: false, video: false, gif: false, text: false };
  const RESERVED = new Set([
    'home', 'explore', 'notifications', 'messages', 'settings', 'search',
    'compose', 'jobs', 'communities', 'premium', 'i', 'login', 'logout',
    'signup', 'about', 'tos', 'privacy',
  ]);

  function readHide() {
    try {
      const raw = sessionStorage.getItem('xmarks_hide');
      if (raw) return { ...EMPTY, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { ...EMPTY };
  }

  let hide = readHide();

  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    if (ev.data?.source !== 'xmarks' || ev.data.type !== 'hide') return;
    hide = { ...EMPTY, ...(ev.data.hide || {}) };
    try {
      sessionStorage.setItem('xmarks_hide', JSON.stringify(hide));
    } catch {
      /* ignore */
    }
  });

  function anyHide() {
    hide = readHide();
    return !!(hide.quote || hide.photo || hide.video || hide.gif || hide.text);
  }

  function feedSurface() {
    const path = (location.pathname || '/').replace(/\/+$/, '') || '/';
    if (path === '/home') return 'home';
    const m = path.match(/^\/([A-Za-z0-9_]{1,15})(?:\/(with_replies|media|highlights))?$/);
    if (m && !RESERVED.has(m[1].toLowerCase())) return 'profile';
    return null;
  }

  function isFeedGraphql(url) {
    const m = String(url).match(/\/graphql\/[^/?#]+\/([A-Za-z0-9_]+)/);
    if (!m) return false;
    const op = m[1];
    const surface = feedSurface();
    if (surface === 'home') {
      return (
        op === 'HomeTimeline' ||
        op === 'HomeLatestTimeline' ||
        op === 'Following' ||
        /Home[A-Za-z]*Timeline/.test(op)
      );
    }
    if (surface === 'profile') {
      return /User(Originals|Tweets|Replies|Media|Photo|Video|Reposts)|UserTweetsAndReplies/.test(op);
    }
    return false;
  }

  function unwrapTweet(result) {
    if (!result) return null;
    if (result.__typename === 'TweetWithVisibilityResults') return result.tweet || result;
    return result;
  }

  function flagsFromResult(result) {
    const t = unwrapTweet(result);
    if (!t) return null;
    const legacy = t.legacy || {};
    const media = [];
    const seen = new Set();
    for (const list of [legacy.extended_entities?.media, legacy.entities?.media]) {
      for (const item of list || []) {
        const key = item.media_url_https || item.id_str || item.id;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        media.push(item);
      }
    }
    const types = new Set(media.map((m) => m.type));
    const gif = types.has('animated_gif');
    const video = !gif && types.has('video');
    const photo = !gif && !video && types.has('photo');
    const quote = !!(legacy.is_quote_status || t.quoted_status_result || legacy.quoted_status_id_str);
    return {
      gif,
      video,
      photo,
      quote,
      text: !gif && !video && !photo && !quote,
    };
  }

  function shouldDrop(flags) {
    if (!flags) return false;
    return !!(
      (hide.quote && flags.quote) ||
      (hide.photo && flags.photo) ||
      (hide.video && flags.video) ||
      (hide.gif && flags.gif) ||
      (hide.text && flags.text)
    );
  }

  function isCursor(entry) {
    const id = entry?.entryId || '';
    return id.startsWith('cursor-') || !!entry?.content?.cursorType;
  }

  function tweetResult(node) {
    return (
      node?.content?.itemContent?.tweet_results?.result ||
      node?.item?.itemContent?.tweet_results?.result ||
      node?.itemContent?.tweet_results?.result ||
      null
    );
  }

  function keepEntry(entry) {
    if (!entry || isCursor(entry)) return true;
    const items = entry.content?.items;
    if (Array.isArray(items)) {
      entry.content.items = items.filter((it) => {
        const r = tweetResult(it);
        if (!r) return true;
        return !shouldDrop(flagsFromResult(r));
      });
      return entry.content.items.length > 0;
    }
    const r = tweetResult(entry);
    if (!r) return true;
    return !shouldDrop(flagsFromResult(r));
  }

  function filterData(data) {
    const root = data?.data;
    if (!root || typeof root !== 'object') return false;
    let touched = false;
    const stack = [root];
    let steps = 0;
    while (stack.length && steps < 80) {
      steps += 1;
      const node = stack.pop();
      if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
      if (Array.isArray(node.instructions)) {
        for (const inst of node.instructions) {
          if (!inst) continue;
          if (inst.type === 'TimelineAddEntries' && Array.isArray(inst.entries)) {
            inst.entries = inst.entries.filter(keepEntry);
            touched = true;
          }
          if (Array.isArray(inst.moduleItems)) {
            inst.moduleItems = inst.moduleItems.filter(keepEntry);
            touched = true;
          }
        }
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) stack.push(v);
      }
    }
    return touched;
  }

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    if (input instanceof Request) return input.url;
    return String(input?.url || input || '');
  }

  function jsonResponse(res, data) {
    const headers = new Headers(res.headers);
    headers.set('content-type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify(data), {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }

  function shouldIntercept(url) {
    return !!(feedSurface() && anyHide() && /\/graphql\//.test(String(url)) && isFeedGraphql(url));
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function xmarksFeedFetch(input, init) {
    const url = requestUrl(input);
    if (!shouldIntercept(url)) return origFetch(input, init);
    const res = await origFetch(input, init);
    if (!res.ok) return res;
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('json')) return res;
    try {
      const data = await res.clone().json();
      if (!filterData(data)) return res;
      return jsonResponse(res, data);
    } catch {
      return res;
    }
  };

  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this._xmarksUrl = url;
    return xhrOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (shouldIntercept(this._xmarksUrl)) {
      this.addEventListener('readystatechange', function onXmarks() {
        if (this.readyState !== 4 || this.status < 200 || this.status >= 300) return;
        try {
          const data = JSON.parse(this.responseText);
          if (!filterData(data)) return;
          const text = JSON.stringify(data);
          Object.defineProperty(this, 'responseText', { configurable: true, get: () => text });
          Object.defineProperty(this, 'response', { configurable: true, get: () => text });
        } catch {
          /* ignore */
        }
      });
    }
    return xhrSend.apply(this, arguments);
  };
})();
