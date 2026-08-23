/**
 * MAIN world, document_start. Home feed only.
 * Strip hidden tweets from GraphQL, keep cursors, never extra-fetch.
 * DOM hiding on Home collapses the virtualizer and the feed spins forever.
 */
(function XmarksHomeFilter() {
  const EMPTY = { quote: false, photo: false, video: false, gif: false, text: false };
  let hide = { ...EMPTY };

  try {
    const raw = sessionStorage.getItem('xmarks_hide');
    if (raw) hide = { ...EMPTY, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }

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

  function onHome() {
    return /^\/home\/?$/.test(location.pathname);
  }

  function anyHide() {
    return !!(hide.quote || hide.photo || hide.video || hide.gif || hide.text);
  }

  function isHomeFeed(url) {
    const m = String(url).match(/\/graphql\/[^/?#]+\/([A-Za-z0-9_]+)/);
    if (!m) return false;
    const op = m[1];
    return (
      op === 'HomeTimeline' ||
      op === 'HomeLatestTimeline' ||
      op === 'Following' ||
      /Home[A-Za-z]*Timeline/.test(op)
    );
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
    const media = (legacy.extended_entities || legacy.entities || {}).media || [];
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
    if (!root || typeof root !== 'object') return;
    const stack = [root];
    let steps = 0;
    while (stack.length && steps < 60) {
      steps += 1;
      const node = stack.pop();
      if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
      if (Array.isArray(node.instructions)) {
        for (const inst of node.instructions) {
          if (!inst) continue;
          if (inst.type === 'TimelineAddEntries' && Array.isArray(inst.entries)) {
            inst.entries = inst.entries.filter(keepEntry);
          }
          if (Array.isArray(inst.moduleItems)) {
            inst.moduleItems = inst.moduleItems.filter(keepEntry);
          }
        }
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) stack.push(v);
      }
    }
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

  const origFetch = window.fetch.bind(window);
  window.fetch = async function xmarksHomeFetch(input, init) {
    const url = requestUrl(input);
    if (!onHome() || !anyHide() || !isHomeFeed(url)) {
      return origFetch(input, init);
    }
    const res = await origFetch(input, init);
    if (!res.ok) return res;
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('json')) return res;
    try {
      const data = await res.clone().json();
      filterData(data);
      return jsonResponse(res, data);
    } catch {
      return res;
    }
  };
})();
