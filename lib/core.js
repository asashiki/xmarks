/**
 * Minimal GraphQL export core for the content-script popover.
 * In-memory only — no IndexedDB, no logs.
 */

const BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const DEFAULT_FEATURES = {
  graphql_timeline_v2_bookmark_timeline: true,
  rweb_tipjar_consumption_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_awards_web_tipping_enabled: false,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  rweb_video_timestamps_enabled: true,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getCt0() {
  const m = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function getTwid() {
  const m = document.cookie.match(/twid=u%3D(\d+)/);
  return m ? m[1] : null;
}

async function getCreds() {
  return new Promise((resolve) => {
    chrome.storage.local.get('xmarks_creds', (r) => resolve(r.xmarks_creds || {}));
  });
}

function getFeatures(creds) {
  if (creds?.captured_features) {
    try {
      return JSON.parse(decodeURIComponent(creds.captured_features));
    } catch {
      /* fallthrough */
    }
  }
  return DEFAULT_FEATURES;
}

function mutateTxnId(id) {
  if (!id) return null;
  const chars = id.split('');
  const digits = [];
  for (let i = 0; i < chars.length; i++) if (/\d/.test(chars[i])) digits.push(i);
  if (!digits.length) return id;
  const p = digits[Math.floor(Math.random() * digits.length)];
  chars[p] = String((parseInt(chars[p], 10) + 1) % 10);
  return chars.join('');
}

async function graphql(queryId, operationName, variables, creds) {
  const ct0 = getCt0() || creds['x-csrf-token'] || '';
  const features = getFeatures(creds);
  const params = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: JSON.stringify(features),
  });
  const url = `https://x.com/i/api/graphql/${queryId}/${operationName}?${params}`;

  const headers = {
    authorization: `Bearer ${BEARER}`,
    'x-csrf-token': ct0,
    'x-twitter-active-user': 'yes',
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-client-language': document.documentElement.lang || 'en',
    'content-type': 'application/json',
  };

  if (creds['x-client-uuid']) headers['x-client-uuid'] = creds['x-client-uuid'];
  const txn = mutateTxnId(creds['x-client-transaction-id']);
  if (txn) {
    headers['x-client-transaction-id'] = txn;
    creds['x-client-transaction-id'] = txn;
  }

  const res = await fetch(url, { method: 'GET', headers, credentials: 'include' });
  if (res.status === 429) return { error: 'rate_limited' };
  if (res.status === 401 || res.status === 403) return { error: 'auth' };
  if (!res.ok) return { error: 'http', status: res.status };

  const data = await res.json();
  if (data.errors?.some((e) => e.code === 88)) return { error: 'rate_limited' };
  if (data.errors) return { error: 'graphql', errors: data.errors };
  return { data };
}

function getInstructions(data) {
  return (
    data?.data?.bookmark_timeline_v2?.timeline?.instructions ||
    data?.data?.bookmark_timeline?.timeline?.instructions ||
    data?.data?.bookmark_collection_timeline?.timeline?.instructions ||
    data?.data?.user?.result?.timeline?.timeline?.instructions ||
    data?.data?.user?.result?.timeline_v2?.timeline?.instructions ||
    null
  );
}

function extractMedia(legacy) {
  const items = [];
  const seen = new Set();
  for (const list of [legacy.extended_entities?.media, legacy.entities?.media]) {
    for (const item of list || []) {
      const key = item.media_url_https || item.id_str || item.id;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      items.push(item);
    }
  }
  return items.map((m) => {
    const base = {
      type: m.type,
      url:
        m.type === 'photo'
          ? `${m.media_url_https}?format=jpg&name=orig`
          : m.media_url_https,
    };
    if (m.type === 'video' || m.type === 'animated_gif') {
      const variants = (m.video_info?.variants || [])
        .filter((v) => v.content_type === 'video/mp4')
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      base.download_url = variants[0]?.url || m.media_url_https;
      base.thumbnail_url = m.media_url_https;
    } else {
      base.download_url = base.url;
    }
    return base;
  });
}

function normalizeTweet(result, sortIndex) {
  if (!result) return null;
  if (result.__typename === 'TweetWithVisibilityResults') result = result.tweet;
  if (result.__typename === 'TweetTombstone') {
    return {
      tweet_id: result.rest_id || '',
      status: 'unavailable',
      full_text: result.tombstone?.text?.text || 'Unavailable',
      media: [],
    };
  }

  const legacy = result.legacy || {};
  const user = result.core?.user_results?.result;
  const userLegacy = user?.legacy || {};
  const note = result.note_tweet?.note_tweet_results?.result?.text;
  const id = result.rest_id || legacy.id_str || '';
  const handle = userLegacy.screen_name || 'i';

  return {
    tweet_id: id,
    sort_index: sortIndex,
    status: 'available',
    created_at: legacy.created_at || null,
    full_text: note || legacy.full_text || '',
    url: `https://x.com/${handle}/status/${id}`,
    author: {
      name: userLegacy.name || null,
      screen_name: userLegacy.screen_name || null,
    },
    metrics: {
      likes: legacy.favorite_count || 0,
      retweets: legacy.retweet_count || 0,
      replies: legacy.reply_count || 0,
      views: parseInt(result.views?.count, 10) || 0,
    },
    media: extractMedia(legacy),
    is_quote: !!(legacy.is_quote_status || result.quoted_status_result || legacy.quoted_status_id_str),
  };
}

export function flagsFromBookmark(b) {
  const types = new Set((b.media || []).map((m) => m.type));
  const gif = types.has('animated_gif');
  const video = !gif && types.has('video');
  const photo = !gif && !video && types.has('photo');
  const quote = !!b.is_quote;
  return {
    gif,
    video,
    photo,
    quote,
    text: !gif && !video && !photo && !quote,
  };
}

function parsePage(data) {
  const instructions = getInstructions(data);
  if (!instructions) return { tweets: [], bottomCursor: null };

  const tweets = [];
  let bottomCursor = null;
  const seen = new Set();

  for (const inst of instructions) {
    if (inst.type !== 'TimelineAddEntries' || !inst.entries) continue;
    for (const entry of inst.entries) {
      const entryId = entry.entryId || '';
      if (entryId.startsWith('cursor-bottom-') || entry.content?.cursorType === 'Bottom') {
        bottomCursor = entry.content?.value || bottomCursor;
        continue;
      }
      if (entryId.startsWith('cursor-')) continue;

      const raw = entry.content?.itemContent?.tweet_results?.result;
      if (!raw && !entryId.startsWith('tweet-')) continue;

      let tweet;
      if (!raw) {
        const id = entryId.replace(/^tweet-/, '');
        tweet = {
          tweet_id: id,
          status: 'unavailable',
          full_text: '',
          url: `https://x.com/i/web/status/${id}`,
          media: [],
        };
      } else {
        tweet = normalizeTweet(raw, entry.sortIndex || null);
      }
      if (tweet?.tweet_id && !seen.has(tweet.tweet_id)) {
        seen.add(tweet.tweet_id);
        tweets.push(tweet);
      }
    }
  }
  return { tweets, bottomCursor };
}

const GQL_OPS = ['Bookmarks', 'BookmarkFolderTimeline', 'Likes'];
const FALLBACK_IDS = {
  Bookmarks: 'iblrFnKr6PZUR-dWpfXG6g',
  BookmarkFolderTimeline: 'U16iHLDthyj_mXaEbCuaaQ',
  Likes: 'xA8fDIbrJfy4ojjjXmSR-A',
};

function isKnownOp(name) {
  return GQL_OPS.includes(name);
}

/**
 * Discover GraphQL query IDs.
 * Prefer live-captured IDs, then a client-bundle scrape, then the last known fallback.
 */
export async function resolveQueryIds() {
  const creds = await getCreds();
  const ids = {
    Bookmarks: creds.queryId_Bookmarks || FALLBACK_IDS.Bookmarks,
    BookmarkFolderTimeline: creds.queryId_BookmarkFolderTimeline || FALLBACK_IDS.BookmarkFolderTimeline,
    Likes: creds.queryId_Likes || FALLBACK_IDS.Likes,
  };
  if (creds.queryId_Bookmarks && creds.queryId_BookmarkFolderTimeline && creds.queryId_Likes) {
    return { ids, creds };
  }

  try {
    const html = await (await fetch('https://x.com/i/history', { credentials: 'include' })).text();
    const scripts = [...html.matchAll(/https:\/\/abs\.twimg\.com\/[^"']+\.js/g)].map((m) => m[0]);
    for (const m of html.matchAll(/bundle\.(History|Bookmarks|BookmarkFolders)\.([0-9a-f]+)\.js/g)) {
      scripts.push(`https://abs.twimg.com/responsive-web/client-web/${m[0]}`);
    }
    const named = {};
    for (const m of html.matchAll(/(\d+):"(bundle\.(History|Bookmarks|BookmarkFolders))"/g)) {
      named[m[1]] = m[3];
    }
    for (const [id, name] of Object.entries(named)) {
      const hm = html.match(new RegExp(`${id}:"([0-9a-f]{6,12})"`));
      if (!hm) continue;
      scripts.push(`https://abs.twimg.com/responsive-web/client-web/bundle.${name}.${hm[1]}.js`);
      if (hm[1].length === 7) {
        scripts.push(`https://abs.twimg.com/responsive-web/client-web/bundle.${name}.${hm[1]}a.js`);
      }
    }
    const client = scripts.filter((u) => u.includes('client-web') || u.includes('responsive-web'));
    const opGroup = GQL_OPS.join('|');
    const patterns = [
      new RegExp(`queryId:"([A-Za-z0-9_-]+)"[^}]{0,400}operationName:"(${opGroup})"`, 'g'),
      new RegExp(`operationName:"(${opGroup})"[^}]{0,400}queryId:"([A-Za-z0-9_-]+)"`, 'g'),
      new RegExp(`"queryId":"([A-Za-z0-9_-]+)"[^}]{0,400}"operationName":"(${opGroup})"`, 'g'),
      new RegExp(`"operationName":"(${opGroup})"[^}]{0,400}"queryId":"([A-Za-z0-9_-]+)"`, 'g'),
    ];

    for (const url of client.slice(0, 16)) {
      let js;
      try {
        js = await (await fetch(url)).text();
      } catch {
        continue;
      }
      for (const re of patterns) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(js))) {
          let qid, op;
          if (isKnownOp(m[1])) {
            op = m[1];
            qid = m[2];
          } else {
            qid = m[1];
            op = m[2];
          }
          if (isKnownOp(op) && qid) ids[op] = qid;
        }
      }
      if (ids.Bookmarks && ids.BookmarkFolderTimeline && ids.Likes) break;
    }

    const patch = { ...creds };
    if (ids.Bookmarks) patch.queryId_Bookmarks = ids.Bookmarks;
    if (ids.BookmarkFolderTimeline) patch.queryId_BookmarkFolderTimeline = ids.BookmarkFolderTimeline;
    if (ids.Likes) patch.queryId_Likes = ids.Likes;
    chrome.storage.local.set({ xmarks_creds: patch });
  } catch {
    /* ignore scrape failures */
  }

  return { ids, creds: await getCreds() };
}

/**
 * @param {{ folderId: string|null, kind?: string, onProgress?: (n:number)=>void, signal?: { stopped: boolean } }} opts
 */
export async function fetchBookmarks({ folderId, kind, onProgress, signal }) {
  const { ids, creds } = await resolveQueryIds();
  const isLikes = kind === 'likes';
  const isFolder = !isLikes && !!folderId;
  const operation = isLikes ? 'Likes' : isFolder ? 'BookmarkFolderTimeline' : 'Bookmarks';
  const queryId = ids[operation];
  const userId = getTwid();

  if (!queryId) {
    throw new Error(
      isLikes
        ? 'Open Likes once, then try again.'
        : isFolder
          ? 'Open this folder once, then try again.'
          : 'Open History once, then try again.'
    );
  }
  if (isLikes && !userId) throw new Error('Not logged in');

  const all = [];
  let cursor = null;
  let empty = 0;

  while (true) {
    if (signal?.stopped) break;

    const variables = isLikes
      ? {
          userId,
          count: 100,
          includePromotedContent: false,
          withClientEventToken: false,
          withBirdwatchNotes: false,
        }
      : isFolder
        ? {
            bookmark_collection_id: folderId,
            count: 50,
            includePromotedContent: false,
          }
        : { count: 100, includePromotedContent: false };
    if (cursor) variables.cursor = cursor;

    let result = await graphql(queryId, operation, variables, creds);
    if (result.error === 'rate_limited') {
      await sleep(8000);
      result = await graphql(queryId, operation, variables, creds);
    }
    if (result.error === 'auth') throw new Error('Not logged in');
    if (result.error) throw new Error('Request failed');

    const { tweets, bottomCursor } = parsePage(result.data);
    if (tweets.length) {
      empty = 0;
      all.push(...tweets);
      onProgress?.(all.length);
    } else {
      empty++;
    }

    if (!bottomCursor || bottomCursor === cursor || empty >= 3) break;
    cursor = bottomCursor;
    await sleep(1500 + Math.random() * 800);
  }

  return all;
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function stamp(name) {
  const day = new Date().toISOString().slice(0, 10);
  const safe = String(name || 'bookmarks').replace(/[<>:"/\\|?*]/g, '_').slice(0, 40);
  return `xmarks_${safe}_${day}`;
}

export function downloadData(bookmarks, format, label) {
  const base = stamp(label);
  if (format === 'csv') {
    const headers = [
      'tweet_id',
      'url',
      'created_at',
      'author',
      'handle',
      'text',
      'likes',
      'media_urls',
    ];
    const lines = [headers.join(',')];
    for (const b of bookmarks) {
      lines.push(
        [
          b.tweet_id,
          b.url,
          b.created_at,
          b.author?.name,
          b.author?.screen_name,
          b.full_text,
          b.metrics?.likes ?? 0,
          (b.media || []).map((m) => m.download_url || m.url).join(' | '),
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    trigger(blob, `${base}.csv`);
    return `${base}.csv`;
  }

  // default JSON
  const payload = {
    exported_at: new Date().toISOString(),
    source: label,
    count: bookmarks.length,
    bookmarks,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  trigger(blob, `${base}.json`);
  return `${base}.json`;
}

function trigger(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20_000);
}

export async function downloadMedia(bookmarks, label, onProgress) {
  const root = `xmarks_media_${String(label || 'bookmarks').replace(/[<>:"/\\|?*]/g, '_').slice(0, 40)}`;
  const jobs = [];
  for (const b of bookmarks) {
    (b.media || []).forEach((m, i) => {
      const url = m.download_url || m.url;
      if (!url) return;
      const ext = m.type === 'video' || m.type === 'animated_gif' ? 'mp4' : 'jpg';
      jobs.push({
        url,
        filename: `${root}/${b.tweet_id}/${i + 1}.${ext}`,
      });
    });
  }
  let done = 0;
  for (const job of jobs) {
    try {
      await chrome.runtime.sendMessage({ type: 'DOWNLOAD', ...job });
    } catch {
      /* ignore single failures */
    }
    done++;
    onProgress?.(done, jobs.length);
    await sleep(180);
  }
  return { done, total: jobs.length };
}

const RESERVED_PATHS = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'settings',
  'search',
  'compose',
  'jobs',
  'communities',
  'premium',
  'i',
  'login',
  'logout',
  'signup',
  'about',
  'tos',
  'privacy',
]);

export function pageContext() {
  const path = location.pathname.replace(/\/+$/, '') || '/';

  // 2026 History hub: Bookmarks is the default tab at /i/history.
  // Likes is /i/history/likes. Folders are /i/history/bookmarks/<id>.
  if (path === '/i/history/likes') return { kind: 'likes', folderId: null, exportable: true };
  const histFolder = path.match(/^\/i\/history\/bookmarks\/(\d+)$/);
  if (histFolder) return { kind: 'folder', folderId: histFolder[1], exportable: true };
  if (path === '/i/history') return { kind: 'all', folderId: null, exportable: true };

  // Pre-History routes — still used mid-rollout, then they redirect here.
  const m = path.match(/^\/i\/bookmarks(?:\/([^/?#]+))?$/);
  if (m) {
    const segment = m[1] || null;
    if (!segment || segment === 'all' || segment === 'create_folder') {
      return { kind: 'all', folderId: null, exportable: true };
    }
    if (segment === 'folder') {
      const m2 = path.match(/^\/i\/bookmarks\/folder\/([^/?#]+)$/);
      if (m2) return { kind: 'folder', folderId: m2[1], exportable: true };
      return { kind: 'all', folderId: null, exportable: true };
    }
    if (/^\d+$/.test(segment)) return { kind: 'folder', folderId: segment, exportable: true };
    return { kind: 'folder', folderId: segment, exportable: true };
  }

  if (path === '/home') return { kind: 'timeline', folderId: null, exportable: false };
  if (path === '/search') return { kind: 'timeline', folderId: null, exportable: false };
  if (/^\/i\/lists\/\d+/.test(path)) return { kind: 'timeline', folderId: null, exportable: false };

  const profile = path.match(/^\/([A-Za-z0-9_]{1,15})(?:\/(with_replies|media|highlights))?$/);
  if (profile && !RESERVED_PATHS.has(profile[1].toLowerCase())) {
    return { kind: 'timeline', folderId: null, exportable: false };
  }
  return null;
}

export { getTwid };
