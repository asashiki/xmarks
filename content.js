/**
 * Xmarks — Download / Hide chrome on History & Bookmarks.
 * History controls are position:fixed beside the native search icon
 * so X's header flex (and search) are never modified or hidden.
 */

(async function Xmarks() {
  const { pageContext, fetchBookmarks, downloadData, downloadMedia, flagsFromBookmark } = await import(
    chrome.runtime.getURL('lib/core.js')
  );

  // Flip to true to restore Hide UI + feed filtering on Home / profiles.
  const ENABLE_TIMELINE_HIDE_UI = false;

  let lastPath = '';
  let exporting = false;
  let stopSignal = { stopped: false };
  let pinnedH2 = null;

  const state = {
    format: 'json',
    media: false,
    label: 'Bookmarks',
    hide: {
      quote: false,
      photo: false,
      video: false,
      gif: false,
      text: false,
    },
  };

  const HIDE_ITEMS = [
    ['quote', 'Quotes'],
    ['photo', 'Photos'],
    ['video', 'Videos'],
    ['gif', 'GIFs'],
    ['text', 'Text'],
  ];

  const SEARCH_LABEL = /search|搜索|搜尋|检索|檢索|検索|chercher|buscar|suchen/i;

  function isExportRoute() {
    return !!pageContext()?.exportable;
  }

  /** Hide / classify chrome + tweet filtering. Bookmarks/History always; timeline only if flagged. */
  function isFilterRoute() {
    const ctx = pageContext();
    if (!ctx) return false;
    if (ctx.exportable) return true;
    return ENABLE_TIMELINE_HIDE_UI && ctx.kind === 'timeline';
  }

  function isHomeFeed() {
    return pageContext()?.kind === 'timeline';
  }

  function getTitleInfo() {
    const root =
      document.querySelector('[data-testid="primaryColumn"]') ||
      document.querySelector('main[role="main"]');
    if (!root) return null;
    const heading = root.querySelector('h2[role="heading"], [role="heading"]');
    if (!heading) return null;
    const text =
      [...heading.querySelectorAll('span')]
        .map((s) => s.textContent?.trim())
        .filter((t) => t && t.length < 80)
        .pop() ||
      heading.textContent?.trim() ||
      '';
    return { h2: heading, text };
  }

  function isGenericTitle(text) {
    return /^(history|历史|履歴|紀錄|纪录|bookmarks|书签|書籤|ブックマーク|likes|喜欢|喜歡|いいね)$/i.test(
      String(text || '').trim()
    );
  }

  function defaultLabel(ctx) {
    if (ctx?.kind === 'likes') return 'Likes';
    if (ctx?.kind === 'folder') return 'Folder';
    return 'Bookmarks';
  }

  function ensureChrome() {
    let mount = document.getElementById('xmarks-mount');
    if (mount) return mount.querySelector('#xmarks-hide-btn') || mount.querySelector('#xmarks-btn');

    mount = document.createElement('div');
    mount.id = 'xmarks-mount';
    mount.className = 'xmarks-mount';

    const hideBtn = document.createElement('button');
    hideBtn.id = 'xmarks-hide-btn';
    hideBtn.type = 'button';
    hideBtn.className = 'xmarks-btn';
    hideBtn.setAttribute('aria-haspopup', 'true');
    hideBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('xmarks-panel')?._cleanup?.();
      toggleHidePanel(hideBtn);
    });
    mount.appendChild(hideBtn);

    const btn = document.createElement('button');
    btn.id = 'xmarks-btn';
    btn.type = 'button';
    btn.className = 'xmarks-btn';
    btn.setAttribute('aria-label', 'Download');
    btn.innerHTML = `
      <span>Download</span>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path fill="currentColor" d="M12 16.5l-6-6h3.75V3h4.5v7.5H18l-6 6zM4.5 18.75h15v2.25h-15v-2.25z"/>
      </svg>
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('xmarks-hide-panel')?._cleanup?.();
      togglePanel(btn);
    });
    mount.appendChild(btn);
    document.documentElement.appendChild(mount);

    syncHideButton();
    syncDownloadButton();
    return hideBtn;
  }

  function syncDownloadButton() {
    const btn = document.getElementById('xmarks-btn');
    if (!btn) return;
    btn.hidden = !isExportRoute();
  }

  function hideCount() {
    return HIDE_ITEMS.reduce((n, [id]) => n + (state.hide[id] ? 1 : 0), 0);
  }

  function publishHide() {
    const hide = { ...state.hide };
    chrome.storage.local.set({ xmarks_hide: hide });
    try {
      sessionStorage.setItem('xmarks_hide', JSON.stringify(hide));
    } catch {
      /* ignore */
    }
    window.postMessage({ source: 'xmarks', type: 'hide', hide }, '*');
  }

  function syncHideButton() {
    const b = document.getElementById('xmarks-hide-btn');
    if (!b) return;
    const n = hideCount();
    b.textContent = n ? `Hide · ${n}` : 'Hide';
    b.classList.toggle('is-on', n > 0);
    b.setAttribute('aria-expanded', document.getElementById('xmarks-hide-panel') ? 'true' : 'false');
    b.setAttribute('aria-label', n ? `Hide ${n} kinds` : 'Hide');
  }

  function mediaNodes(article) {
    return article.querySelectorAll(
      '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="previewInterstitial"], [data-testid="tweetPhoto"]'
    );
  }

  function hasPhotoMedia(article) {
    if (article.querySelector('[data-testid="tweetPhoto"]')) return true;
    if (article.querySelector('a[href*="/photo/"]')) return true;
    for (const img of article.querySelectorAll('img')) {
      const s = img.currentSrc || img.src || '';
      if (!s || /profile_images|profile_banners|emoji|hashflag/.test(s)) continue;
      if (/pbs\.twimg\.com\/media\//.test(s)) return true;
      if (/pbs\.twimg\.com\/.+\.(jpg|jpeg|png|webp)/i.test(s) && !/ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb/.test(s)) {
        return true;
      }
    }
    return false;
  }

  function isGif(article) {
    for (const root of mediaNodes(article)) {
      if (root.querySelector('[aria-label="GIF"], [aria-label="Gif"]')) return true;
      if (/(^|[\s([])GIF([\s)\]]|$)/i.test(root.getAttribute('aria-label') || '')) return true;
      for (const el of root.querySelectorAll('span')) {
        if (el.children.length === 0 && el.textContent.trim() === 'GIF') return true;
      }
    }
    return false;
  }

  function isVideo(article) {
    if (isGif(article)) return false;
    if (
      article.querySelector(
        'video, [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="previewInterstitial"]'
      )
    ) {
      return true;
    }
    for (const img of article.querySelectorAll('img')) {
      const s = img.currentSrc || img.src || '';
      if (/ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|video\.twimg/.test(s)) return true;
    }
    for (const root of mediaNodes(article)) {
      if (/\b\d{1,2}:\d{2}\b/.test(root.textContent || '')) return true;
    }
    return false;
  }

  function isQuote(article) {
    if (article.querySelector('[data-testid="quoteTweet"]')) return true;
    return article.querySelectorAll('[data-testid="tweetText"]').length > 1;
  }

  function tweetFlags(article) {
    const gif = isGif(article);
    const video = !gif && isVideo(article);
    const photo = !gif && !video && hasPhotoMedia(article);
    const quote = isQuote(article);
    return {
      gif,
      video,
      photo,
      quote,
      text: !gif && !video && !photo && !quote,
    };
  }

  function shouldHide(flags) {
    for (const [id] of HIDE_ITEMS) {
      if (state.hide[id] && flags[id]) return true;
    }
    return false;
  }

  function applyOne(article) {
    if (!article?.matches?.('article[data-testid="tweet"]')) return;
    const cell = article.closest('[data-testid="cellInnerDiv"]') || article;
    const hide = isFilterRoute() && shouldHide(tweetFlags(article));
    if (cell.classList.contains('xmarks-hide') !== hide) {
      cell.classList.toggle('xmarks-hide', hide);
    }
  }

  function applyFilter() {
    document.querySelectorAll('article[data-testid="tweet"]').forEach(applyOne);
  }

  function toggleHidePanel(anchor) {
    const existing = document.getElementById('xmarks-hide-panel');
    if (existing) {
      existing._cleanup?.();
      return;
    }
    openHidePanel(anchor);
  }

  function openHidePanel(anchor) {
    const panel = document.createElement('div');
    panel.id = 'xmarks-hide-panel';
    panel.className = 'xmarks-panel';
    panel.setAttribute('role', 'dialog');
    panel.innerHTML = `
      <div class="xmarks-panel-head">
        <div class="xmarks-panel-title">Hide</div>
        <div class="xmarks-panel-sub">Download keeps whatever is not hidden. JSON / CSV / media still apply.</div>
      </div>
      <div class="xmarks-hide-list">
        ${HIDE_ITEMS.map(
          ([id, label]) => `
          <label class="xmarks-check">
            <input type="checkbox" data-hide="${id}" ${state.hide[id] ? 'checked' : ''} />
            <span>${label}</span>
          </label>`
        ).join('')}
      </div>
    `;
    document.documentElement.appendChild(panel);
    positionPanel(panel, anchor);

    panel.querySelectorAll('[data-hide]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.dataset.hide;
        if (!HIDE_ITEMS.some(([key]) => key === id)) return;
        state.hide[id] = input.checked;
        publishHide();
        syncHideButton();
        applyFilter();
      });
    });

    const onDoc = (ev) => {
      if (panel.contains(ev.target) || anchor.contains(ev.target)) return;
      cleanup();
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') cleanup();
    };
    const reposition = () => {
      positionButton();
      positionPanel(panel, anchor);
    };

    function cleanup() {
      document.removeEventListener('mousedown', onDoc, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      panel.remove();
      syncHideButton();
    }

    panel._cleanup = cleanup;
    document.addEventListener('mousedown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    syncHideButton();
    requestAnimationFrame(reposition);
  }

  function clearFilter() {
    document.querySelectorAll('.xmarks-hide').forEach((el) => el.classList.remove('xmarks-hide'));
  }

  function headingActionRow(heading) {
    if (!heading) return null;
    const col =
      document.querySelector('[data-testid="primaryColumn"]') ||
      document.querySelector('main[role="main"]');
    let node = heading.parentElement;
    for (let i = 0; i < 8 && node && (!col || col.contains(node)); i++) {
      const cs = getComputedStyle(node);
      const row = (cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection !== 'column';
      if (row) return node;
      node = node.parentElement;
    }
    return heading.parentElement;
  }

  /** Locate X's header search control (History / Bookmarks). Selectors are best-effort. */
  function findNativeSearchButton(scope) {
    if (!scope) return null;
    const heading = getTitleInfo()?.h2;
    if (!heading) return null;
    const titleRight = heading.getBoundingClientRect().right;
    const top = heading.getBoundingClientRect().top;
    let best = null;
    let bestRight = -Infinity;
    scope.querySelectorAll('button, div[role="button"], a[role="button"]').forEach((el) => {
      if (el.closest('#xmarks-mount, .xmarks-panel')) return;
      const r = el.getBoundingClientRect();
      if (r.height < 8 || r.top > top + 80 || r.right < titleRight - 4) return;
      const text = (el.textContent || '').replace(/\s+/g, '').trim();
      const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
      const iconOnly = !!el.querySelector('svg') && text.length === 0;
      if (!SEARCH_LABEL.test(label) && !iconOnly) return;
      if (r.right >= bestRight) {
        best = el;
        bestRight = r.right;
      }
    });
    return best;
  }

  /** Clear hide attrs left by older builds that covered the search icon. */
  function unhideNativeSearch() {
    document.querySelectorAll('[data-xmarks-hidden-search]').forEach((el) => {
      el.removeAttribute('data-xmarks-hidden-search');
    });
  }

  /**
   * Sit the chrome on the History header row.
   * Pure fixed positioning — zero impact on X's header flow.
   * The 2026 History hub dropped the old Bookmarks h2, so this
   * also pins to the column / viewport if no heading is found.
   */
  function positionButton() {
    if (!isFilterRoute()) {
      teardown();
      return;
    }

    const ctx = pageContext();
    const info = getTitleInfo();
    pinnedH2 = info?.h2 || null;
    state.label =
      info?.text && !isGenericTitle(info.text) ? info.text : defaultLabel(ctx);

    const scope = document.getElementById('xmarks-scope');
    if (scope) scope.textContent = state.label;

    const btn = ensureChrome();
    const mount = document.getElementById('xmarks-mount');
    if (!mount || !btn) return;
    syncDownloadButton();

    // Always restore native search (older builds hid it).
    unhideNativeSearch();

    if (isExportRoute()) {
      placeHistoryHeader(mount);
      return;
    }

    // Timeline Hide UI — gated by ENABLE_TIMELINE_HIDE_UI via isFilterRoute.
    placeHomeDock(mount);
  }

  /**
   * Fixed chrome to the left of the native search icon.
   * Never insert into X's header flex — that pushed / covered search (#2).
   */
  function placeHistoryHeader(mount) {
    const col =
      document.querySelector('[data-testid="primaryColumn"]') ||
      document.querySelector('main[role="main"]');
    const heading = getTitleInfo()?.h2;
    const row = headingActionRow(heading);
    const search = findNativeSearchButton(row || col || document);

    if (mount.parentElement !== document.documentElement) {
      document.documentElement.appendChild(mount);
    }
    mount.classList.add('is-fixed');
    mount.classList.remove('is-inline');
    mount.style.top = '';
    mount.style.left = '';
    mount.style.right = '';
    mount.hidden = false;

    const btnH = 32;
    const gap = 8;
    const w = mount.offsetWidth || 160;
    const cr = col?.getBoundingClientRect();

    if (search) {
      const sr = search.getBoundingClientRect();
      const top = Math.round(sr.top + (sr.height - btnH) / 2);
      let left = Math.round(sr.left - w - gap);
      if (cr && left < cr.left + 8) left = Math.round(cr.left + 8);
      // If we would overlap the title, sit just under the header row instead.
      const hr = heading?.getBoundingClientRect();
      if (hr && left < hr.right + 4) {
        mount.style.top = `${Math.round((row || heading).getBoundingClientRect().bottom + 6)}px`;
        mount.style.left = `${Math.round((cr ? cr.right : sr.right) - w - 12)}px`;
        mount.style.right = 'auto';
        return;
      }
      mount.style.right = 'auto';
      mount.style.top = `${top}px`;
      mount.style.left = `${left}px`;
      return;
    }

    const hr = heading?.getBoundingClientRect();
    const topBox = hr || cr;
    if (!topBox || topBox.width < 4) {
      mount.style.top = '12px';
      mount.style.right = '12px';
      mount.style.left = 'auto';
      return;
    }
    const top = Math.round(topBox.top + (topBox.height - btnH) / 2);
    const rightEdge = cr ? cr.right - 12 : topBox.right;
    mount.style.right = 'auto';
    mount.style.top = `${top}px`;
    mount.style.left = `${Math.round(rightEdge - w)}px`;
  }

  function placeHomeDock(mount) {
    const col = document.querySelector('[data-testid="primaryColumn"]');
    const cr = col?.getBoundingClientRect();
    if (!col || !cr || cr.width < 4) {
      mount.hidden = true;
      return;
    }

    let below = cr.top;
    const tablist = col.querySelector('[role="tablist"]');
    const heading = col.querySelector('h2[role="heading"]');
    const sticky = col.firstElementChild;
    for (const el of [sticky, tablist, heading]) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.height < 220 && r.bottom > below) below = r.bottom;
    }

    if (mount.parentElement !== document.documentElement) {
      document.documentElement.appendChild(mount);
    }
    mount.classList.add('is-fixed');
    mount.classList.remove('is-inline');
    const w = mount.offsetWidth || 80;
    mount.hidden = false;
    mount.style.right = 'auto';
    mount.style.top = `${Math.round(below + 8)}px`;
    mount.style.left = `${Math.round(cr.right - w - 12)}px`;
  }

  function hideMount() {
    const mount = document.getElementById('xmarks-mount');
    if (mount) mount.hidden = true;
  }

  function teardown() {
    document.getElementById('xmarks-panel')?._cleanup?.();
    document.getElementById('xmarks-panel')?.remove();
    document.getElementById('xmarks-hide-panel')?._cleanup?.();
    document.getElementById('xmarks-hide-panel')?.remove();
    document.getElementById('xmarks-mount')?.remove();
    unhideNativeSearch();
    clearFilter();
    pinnedH2 = null;
  }

  function togglePanel(anchor) {
    const existing = document.getElementById('xmarks-panel');
    if (existing) {
      existing._cleanup?.();
      return;
    }
    openPanel(anchor);
  }

  function openPanel(anchor) {
    const ctx = pageContext();
    if (!ctx) return;

    const info = getTitleInfo();
    if (info?.text && !isGenericTitle(info.text)) state.label = info.text;
    else state.label = defaultLabel(ctx);

    const panel = document.createElement('div');
    panel.id = 'xmarks-panel';
    panel.className = 'xmarks-panel';
    panel.setAttribute('role', 'dialog');

    const isFolder = ctx.kind === 'folder';
    const isLikes = ctx.kind === 'likes';
    const nHide = hideCount();
    const where = isFolder
      ? `Only this folder · <strong id="xmarks-scope">${esc(state.label)}</strong>`
      : isLikes
        ? `Liked posts`
        : `All bookmarks`;
    const sub = nHide ? `${where} · Hide is on` : where;

    panel.innerHTML = `
      <div class="xmarks-panel-head">
        <div class="xmarks-panel-title">Export</div>
        <div class="xmarks-panel-sub">${sub}</div>
      </div>

      <div class="xmarks-field">
        <div class="xmarks-label">Format</div>
        <div class="xmarks-seg">
          <button type="button" class="xmarks-seg-btn is-on" data-format="json">JSON</button>
          <button type="button" class="xmarks-seg-btn" data-format="csv">CSV</button>
        </div>
      </div>

      <label class="xmarks-check">
        <input type="checkbox" id="xmarks-media" />
        <span>Include media</span>
      </label>

      <div class="xmarks-progress" id="xmarks-progress" hidden>
        <div class="xmarks-progress-bar"><i id="xmarks-bar"></i></div>
        <div class="xmarks-progress-text" id="xmarks-progress-text"></div>
      </div>

      <div class="xmarks-error" id="xmarks-error" hidden></div>

      <button type="button" class="xmarks-primary" id="xmarks-go">Download</button>
    `;

    document.documentElement.appendChild(panel);
    positionPanel(panel, anchor);

    panel.querySelectorAll('.xmarks-seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        panel.querySelectorAll('.xmarks-seg-btn').forEach((x) => x.classList.remove('is-on'));
        b.classList.add('is-on');
        state.format = b.dataset.format;
      });
    });

    panel.querySelector('#xmarks-media').addEventListener('change', (e) => {
      state.media = e.target.checked;
    });

    panel.querySelector('#xmarks-go').addEventListener('click', () => runExport(panel));

    const onDoc = (ev) => {
      if (exporting) return;
      if (panel.contains(ev.target) || anchor.contains(ev.target)) return;
      cleanup();
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape' && !exporting) cleanup();
    };
    const reposition = () => {
      positionButton();
      positionPanel(panel, anchor);
    };

    function cleanup() {
      document.removeEventListener('mousedown', onDoc, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      panel.remove();
    }

    panel._cleanup = cleanup;
    document.addEventListener('mousedown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    requestAnimationFrame(reposition);
  }

  function positionPanel(panel, anchor) {
    if (!anchor?.isConnected) return;
    const r = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth || 276;
    const ph = panel.offsetHeight || 260;
    let top = r.bottom + 8;
    let left = r.left;
    if (left + pw > innerWidth - 12) left = innerWidth - pw - 12;
    if (left < 12) left = 12;
    if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph);
    panel.style.top = `${Math.round(top)}px`;
    panel.style.left = `${Math.round(left)}px`;
  }

  async function runExport(panel) {
    if (exporting) return;
    const ctx = pageContext();
    if (!ctx) return;

    const go = panel.querySelector('#xmarks-go');
    const progress = panel.querySelector('#xmarks-progress');
    const progressText = panel.querySelector('#xmarks-progress-text');
    const bar = panel.querySelector('#xmarks-bar');
    const err = panel.querySelector('#xmarks-error');

    exporting = true;
    stopSignal = { stopped: false };
    err.hidden = true;
    progress.hidden = false;
    go.disabled = true;
    go.textContent = '…';
    bar.style.width = '25%';
    progressText.textContent = '0';

    try {
      let bookmarks = await fetchBookmarks({
        folderId: ctx.folderId,
        kind: ctx.kind,
        signal: stopSignal,
        onProgress: (n) => {
          progressText.textContent = String(n);
          bar.style.width = `${Math.min(88, 15 + n * 2)}%`;
        },
      });

      if (hideCount()) {
        bookmarks = bookmarks.filter((b) => !shouldHide(flagsFromBookmark(b)));
      }

      if (!bookmarks.length) {
        throw new Error(hideCount() ? 'Nothing left after Hide' : 'Nothing here to export');
      }

      progressText.textContent = String(bookmarks.length);
      bar.style.width = '100%';
      downloadData(bookmarks, state.format, state.label);

      if (state.media) {
        go.textContent = '…';
        await downloadMedia(bookmarks, state.label, (done, total) => {
          progressText.textContent = `${done}/${total}`;
        });
      }

      go.textContent = `Saved · ${bookmarks.length}`;
      setTimeout(() => panel._cleanup?.(), 800);
    } catch (e) {
      err.hidden = false;
      err.textContent = e.message || 'Failed';
      go.disabled = false;
      go.textContent = 'Retry';
    } finally {
      exporting = false;
    }
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function tickChrome() {
    const path = location.pathname;
    if (path !== lastPath) {
      lastPath = path;
      teardown();
    }
    if (isFilterRoute()) {
      positionButton();
      applyFilter();
    } else teardown();
  }

  const obs = new MutationObserver((mutations) => {
    if (isFilterRoute()) {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.('article[data-testid="tweet"]')) applyOne(node);
          else {
            node.querySelectorAll?.('article[data-testid="tweet"]').forEach(applyOne);
            const host = node.closest?.('article[data-testid="tweet"]');
            if (host) applyOne(host);
          }
        }
      }
    }
    if (tickChrome._raf) return;
    tickChrome._raf = requestAnimationFrame(() => {
      tickChrome._raf = 0;
      tickChrome();
    });
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('scroll', () => positionButton(), true);
  window.addEventListener('resize', () => positionButton());
  setInterval(tickChrome, 1500);
  tickChrome();

  const twid = document.cookie.match(/twid=u%3D(\d+)/);
  if (twid) chrome.storage.local.set({ xmarks_user_id: twid[1] });

  chrome.storage.local.get(['xmarks_hide', 'xmarks_filter'], (r) => {
    if (r.xmarks_hide && typeof r.xmarks_hide === 'object') {
      for (const [id] of HIDE_ITEMS) {
        if (typeof r.xmarks_hide[id] === 'boolean') state.hide[id] = r.xmarks_hide[id];
      }
    } else if (r.xmarks_filter === 'photo') {
      state.hide = { quote: false, photo: false, video: true, gif: true, text: true };
    } else if (r.xmarks_filter === 'video') {
      state.hide = { quote: false, photo: true, video: false, gif: false, text: true };
    } else if (r.xmarks_filter === 'text') {
      state.hide = { quote: false, photo: true, video: true, gif: true, text: false };
    }
    publishHide();
    syncHideButton();
    applyFilter();
  });

  function syncTheme() {
    try {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return;
      const lum = (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
      document.documentElement.dataset.colorMode = lum < 0.5 ? 'dark' : 'light';
    } catch {
      /* ignore */
    }
  }
  syncTheme();
  setInterval(syncTheme, 2000);
})();
