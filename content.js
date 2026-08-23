/**
 * Xmarks — Download control next to the bookmark title.
 * Button is position:fixed from the title's bounding box so X's
 * header layout is never modified (no flex insertion).
 */

(async function Xmarks() {
  const { pageContext, fetchBookmarks, downloadData, downloadMedia } = await import(
    chrome.runtime.getURL('lib/core.js')
  );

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

  function isFilterRoute() {
    return !!pageContext();
  }

  function isExportRoute() {
    return !!pageContext()?.exportable;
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
    btn.textContent = 'Download';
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

  function isGif(article) {
    const roots = article.querySelectorAll(
      '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="previewInterstitial"]'
    );
    for (const root of roots) {
      if (root.querySelector('[aria-label="GIF"], [aria-label="Gif"]')) return true;
      const aria = root.getAttribute('aria-label') || '';
      if (/(^|[\s([])GIF([\s)\]]|$)/i.test(aria)) return true;
      for (const el of root.querySelectorAll('span, div')) {
        if (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3 && el.textContent.trim() === 'GIF') {
          return true;
        }
      }
    }
    return false;
  }

  function isQuote(article) {
    if (article.querySelector('[data-testid="quoteTweet"]')) return true;
    if (article.querySelectorAll('[data-testid="tweetText"]').length > 1) return true;
    return article.querySelectorAll('[data-testid="User-Name"]').length > 1;
  }

  function tweetFlags(article) {
    const gif = isGif(article);
    const hasPlayer = !gif && !!article.querySelector(
      '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="previewInterstitial"], video'
    );
    const photo = !gif && !hasPlayer && !!article.querySelector('[data-testid="tweetPhoto"]');
    const quote = isQuote(article);
    return {
      gif,
      video: hasPlayer,
      photo,
      quote,
      text: !gif && !hasPlayer && !photo && !quote,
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
        <div class="xmarks-panel-sub">Quotes are posts that cite another post. Export still saves everything.</div>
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
        const was = state.hide[id];
        state.hide[id] = input.checked;
        publishHide();
        syncHideButton();
        applyFilter();
        if (was && !input.checked) remountTimeline();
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

  function remountTimeline() {
    const path = location.pathname;
    const link = document.querySelector(`nav a[href="${path}"], a[href="${path}"][role="tab"], a[href="${path}"][role="link"]`);
    if (link) {
      link.click();
      return;
    }
    location.reload();
  }

  function hideNativeSearch() {
    if (!isExportRoute()) {
      unhideNativeSearch();
      return;
    }
    const col = document.querySelector('[data-testid="primaryColumn"]');
    if (!col) return;
    const top = col.getBoundingClientRect().top;
    col.querySelectorAll('button[aria-label]').forEach((btn) => {
      if (btn.closest('#xmarks-mount, .xmarks-panel')) return;
      const r = btn.getBoundingClientRect();
      if (r.bottom < top || r.top > top + 72) return;
      const label = btn.getAttribute('aria-label') || '';
      if (!SEARCH_LABEL.test(label)) return;
      btn.hidden = true;
      btn.setAttribute('data-xmarks-hidden-search', '');
    });
  }

  function unhideNativeSearch() {
    document.querySelectorAll('[data-xmarks-hidden-search]').forEach((btn) => {
      btn.hidden = false;
      btn.removeAttribute('data-xmarks-hidden-search');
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
    hideNativeSearch();

    const col =
      document.querySelector('[data-testid="primaryColumn"]') ||
      document.querySelector('main[role="main"]');
    const cr = col?.getBoundingClientRect();
    const hr = info?.h2?.getBoundingClientRect();
    const headingOk = hr && hr.width >= 4 && hr.height >= 4 && hr.bottom > 0;
    const box = headingOk ? hr : cr;
    if (!box || box.width < 4) {
      // Last resort: keep it on screen so a layout change can't hide us.
      mount.hidden = false;
      mount.style.top = '12px';
      mount.style.right = '12px';
      mount.style.left = 'auto';
      return;
    }

    const btnH = 32;
    const mountW = mount.offsetWidth || 280;
    const top = headingOk ? hr.top + (hr.height - btnH) / 2 : box.top + 10;
    const hugRight = (cr || box).right - mountW - 12;
    const left = Math.max((cr || box).left + 8, hugRight);

    mount.hidden = false;
    mount.style.right = 'auto';
    mount.style.top = `${Math.round(top)}px`;
    mount.style.left = `${Math.round(left)}px`;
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
    const sub = isFolder
      ? `Only this folder · <strong id="xmarks-scope">${esc(state.label)}</strong>`
      : isLikes
        ? `Liked posts`
        : `All bookmarks`;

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
      const bookmarks = await fetchBookmarks({
        folderId: ctx.folderId,
        kind: ctx.kind,
        signal: stopSignal,
        onProgress: (n) => {
          progressText.textContent = String(n);
          bar.style.width = `${Math.min(88, 15 + n * 2)}%`;
        },
      });

      if (!bookmarks.length) throw new Error('Nothing here to export');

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
    if (isFilterRoute()) positionButton();
    else teardown();
  }

  const obs = new MutationObserver((mutations) => {
    if (isFilterRoute()) {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches?.('article[data-testid="tweet"]')) applyOne(node);
          else node.querySelectorAll?.('article[data-testid="tweet"]').forEach(applyOne);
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
