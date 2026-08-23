/**
 * Runs in the page (MAIN world) at document_start.
 * Strips hidden tweets from GraphQL timeline payloads so X never mounts
 * them — display:none on cells was collapsing the virtualizer and
 * making the timeline refetch on every scroll.
 */
(function XmarksPageFilter() {
  const TIMELINE_OPS = new Set([
    'Bookmarks',
    'BookmarkFolderTimeline',
    'Likes',
    'HomeTimeline',
    'HomeLatestTimeline',
    'SearchTimeline',
    'ListLatestTweetsTimeline',
    'CommunityTweetsTimeline',
    'UserTweets',
    'UserOriginalsTimeline',
    'UserTweetsAndReplies',
    'UserMedia',
  ]);

  const MIN_KEEP = 10;
  const MAX_EXTRA = 6;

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

  function anyHide() {
    return !!(hide.quote || hide.photo || hide.video || hide.gif || hide.text);
  }

  function unwrapTweet(result) {
    if (!result) return null;
    if (result.__typename === 'TweetWithVisibilityResults') return result.tweet || result;
    return result;
  }

  function flagsFromResult(result) {
    const t = unwrapTweet(result);
    if (!t || (t.__typename && t.__typename !== 'Tweet')) return null;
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

  function isBottomCursor(entry) {
    const id = entry?.entryId || '';
    return id.startsWith('cursor-bottom-') || entry?.content?.cursorType === 'Bottom';
  }

  function cursorValue(entry) {
    return entry?.content?.value || entry?.content?.itemContent?.value || null;
  }

  function tweetResult(entry) {
    return entry?.content?.itemContent?.tweet_results?.result || null;
  }

  function filterEntry(entry) {
    if (isCursor(entry)) return entry;
    const items = entry?.content?.items;
    if (Array.isArray(items)) {
      const kept = items.filter((it) => {
        const r = it?.item?.itemContent?.tweet_results?.result;
        if (!r) return true;
        return !shouldDrop(flagsFromResult(r));
      });
      if (!kept.length) return null;
      entry.content.items = kept;
      return entry;
    }
    const r = tweetResult(entry);
    if (!r) return entry;
    return shouldDrop(flagsFromResult(r)) ? null : entry;
  }

  function eachAddEntries(data, fn) {
    const seen = new Set();
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (seen.has(node)) continue;
      seen.add(node);
      if (Array.isArray(node.instructions)) {
        for (const inst of node.instructions) {
          if (inst?.type === 'TimelineAddEntries' && Array.isArray(inst.entries)) fn(inst);
        }
      }
      const vals = Array.isArray(node) ? node : Object.values(node);
      for (const v of vals) {
        if (v && typeof v === 'object') stack.push(v);
      }
    }
  }

  function filterTimeline(data) {
    let kept = 0;
    eachAddEntries(data, (inst) => {
      const next = [];
      for (const entry of inst.entries) {
        const filtered = filterEntry(entry);
        if (!filtered) continue;
        next.push(filtered);
        if (!isCursor(filtered) && (tweetResult(filtered) || filtered.content?.items)) kept++;
      }
      inst.entries = next;
    });
    return kept;
  }

  function bottomCursor(data) {
    let cur = null;
    eachAddEntries(data, (inst) => {
      for (const entry of inst.entries || []) {
        if (isBottomCursor(entry)) cur = cursorValue(entry) || cur;
      }
    });
    return cur;
  }

  function firstAddEntries(data) {
    let found = null;
    eachAddEntries(data, (inst) => {
      if (!found) found = inst;
    });
    return found;
  }

  function mergeEntries(target, source) {
    const tInst = firstAddEntries(target);
    const sInst = firstAddEntries(source);
    if (!tInst || !sInst) return 0;
    const head = (tInst.entries || []).filter((e) => !isBottomCursor(e));
    const incoming = (sInst.entries || []).filter((e) => {
      const id = e?.entryId || '';
      return !id.startsWith('cursor-top-') && e?.content?.cursorType !== 'Top';
    });
    tInst.entries = head.concat(incoming);
    return incoming.filter((e) => !isCursor(e)).length;
  }

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    if (input instanceof Request) return input.url;
    return String(input?.url || input || '');
  }

  function describe(input, init) {
    const url = requestUrl(input);
    const m = url.match(/\/graphql\/[^/]+\/([A-Za-z0-9_]+)/);
    if (!m || !TIMELINE_OPS.has(m[1])) return null;
    return { url, op: m[1], method: (init?.method || (input instanceof Request ? input.method : 'GET') || 'GET').toUpperCase() };
  }

  function nextGetUrl(url, cursor) {
    try {
      const u = new URL(url);
      const vars = JSON.parse(u.searchParams.get('variables') || '{}');
      vars.cursor = cursor;
      u.searchParams.set('variables', JSON.stringify(vars));
      return u.toString();
    } catch {
      return null;
    }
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
  window.fetch = async function xmarksFetch(input, init) {
    const meta = describe(input, init);
    if (!meta || !anyHide()) return origFetch(input, init);

    const first = await origFetch(input, init);
    if (!first.ok) return first;
    const ctype = first.headers.get('content-type') || '';
    if (!ctype.includes('json')) return first;

    let data;
    try {
      data = await first.clone().json();
    } catch {
      return first;
    }

    filterTimeline(data);
    let kept = 0;
    eachAddEntries(data, (inst) => {
      kept += (inst.entries || []).filter((e) => !isCursor(e)).length;
    });

    let cursor = bottomCursor(data);
    let pages = 0;
    while (anyHide() && kept < MIN_KEEP && cursor && pages < MAX_EXTRA) {
      pages += 1;
      const nextUrl = meta.method === 'GET' ? nextGetUrl(meta.url, cursor) : null;
      if (!nextUrl) break;
      const nextRes = await origFetch(nextUrl, init);
      if (!nextRes.ok) break;
      let nextData;
      try {
        nextData = await nextRes.json();
      } catch {
        break;
      }
      filterTimeline(nextData);
      const added = mergeEntries(data, nextData);
      kept += added;
      const nextCursor = bottomCursor(nextData);
      if (!nextCursor || nextCursor === cursor) break;
      cursor = nextCursor;
    }

    return jsonResponse(first, data);
  };
})();
