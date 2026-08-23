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
    filter: 'all',
  };

  const FILTERS = [
    ['all', 'All'],
    ['photo', 'Photo'],
    ['video', 'Video'],
    ['text', 'Text'],
  ];

  function isBookmarksRoute() {
    return !!pageContext();
  }

  function getTitleInfo() {
    const h2 = document.querySelector(
      '[data-testid="primaryColumn"] h2[role="heading"], main[role="main"] h2[role="heading"]'
    );
    if (!h2) return null;
    const text =
      [...h2.querySelectorAll('span')]
        .map((s) => s.textContent?.trim())
        .filter((t) => t && t.length < 80)
        .pop() ||
      h2.textContent?.trim() ||
      'Bookmarks';
    return { h2, text };
  }

  function ensureChrome() {
    let mount = document.getElementById('xmarks-mount');
    if (mount) return mount.querySelector('#xmarks-btn');

    mount = document.createElement('div');
    mount.id = 'xmarks-mount';
    mount.className = 'xmarks-mount';

    const filter = document.createElement('div');
    filter.className = 'xmarks-filter';
    filter.setAttribute('role', 'radiogroup');
    filter.setAttribute('aria-label', 'Show');
    for (const [id, label] of FILTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xmarks-filter-btn' + (state.filter === id ? ' is-on' : '');
      b.dataset.filter = id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', state.filter === id ? 'true' : 'false');
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setFilter(id);
      });
      filter.appendChild(b);
    }
    mount.appendChild(filter);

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
    mount.appendChild(btn);
    document.documentElement.appendChild(mount);

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      togglePanel(btn);
    });

    return btn;
  }

  function setFilter(id) {
    if (!FILTERS.some(([key]) => key === id)) return;
    state.filter = id;
    chrome.storage.local.set({ xmarks_filter: id });
    syncFilterButtons();
    applyFilter();
  }

  function syncFilterButtons() {
    document.querySelectorAll('.xmarks-filter-btn').forEach((b) => {
      const on = b.dataset.filter === state.filter;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function classifyTweet(article) {
    if (
      article.querySelector(
        '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="previewInterstitial"], video'
      )
    ) {
      return 'video';
    }
    if (article.querySelector('[data-testid="tweetPhoto"]')) return 'photo';
    return 'text';
  }

  function applyFilter() {
    const mode = isBookmarksRoute() ? state.filter : 'all';
    document.querySelectorAll('[data-testid="cellInnerDiv"]').forEach((cell) => {
      const article = cell.querySelector('article[data-testid="tweet"]');
      if (!article) {
        cell.classList.remove('xmarks-hide');
        return;
      }
      const kind = classifyTweet(article);
      article.dataset.xmarksKind = kind;
      cell.classList.toggle('xmarks-hide', mode !== 'all' && kind !== mode);
    });
  }

  function clearFilter() {
    document.querySelectorAll('.xmarks-hide').forEach((el) => el.classList.remove('xmarks-hide'));
  }

  /**
   * Sit the pill just to the right of the title, same vertical center.
   * Pure fixed positioning — zero impact on X's header flow.
   */
  function positionButton() {
    if (!isBookmarksRoute()) {
      teardown();
      return;
    }

    const info = getTitleInfo();
    if (!info) {
      hideMount();
      return;
    }

    pinnedH2 = info.h2;
    state.label = info.text;

    const scope = document.getElementById('xmarks-scope');
    if (scope) scope.textContent = state.label;

    const btn = ensureChrome();
    const mount = document.getElementById('xmarks-mount');
    if (!mount || !btn) return;

    const r = info.h2.getBoundingClientRect();
    // Title off-screen or not laid out yet
    if (r.width < 4 || r.height < 4 || r.bottom < 0) {
      hideMount();
      return;
    }

    const gap = 10;
    const btnH = 32;
    const top = r.top + (r.height - btnH) / 2;
    const col = document.querySelector('[data-testid="primaryColumn"]');
    const cr = col?.getBoundingClientRect();
    const mountW = mount.offsetWidth || 280;
    let left = r.right + gap;
    if (cr) {
      const hugRight = cr.right - mountW - 12;
      if (hugRight >= r.right + gap) left = hugRight;
      else left = Math.max(cr.left + 8, hugRight);
    }

    mount.hidden = false;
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
    document.getElementById('xmarks-mount')?.remove();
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
    if (info) state.label = info.text;

    const panel = document.createElement('div');
    panel.id = 'xmarks-panel';
    panel.className = 'xmarks-panel';
    panel.setAttribute('role', 'dialog');

    const isFolder = ctx.kind === 'folder';
    const sub = isFolder
      ? `Only this folder · <strong id="xmarks-scope">${esc(state.label)}</strong>`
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
    const pw = 280;
    let top = r.bottom + 8;
    let left = r.left;
    if (left + pw > innerWidth - 12) left = innerWidth - pw - 12;
    if (left < 12) left = 12;
    if (top + 260 > innerHeight - 8) top = Math.max(8, r.top - 260);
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

  function tick() {
    const path = location.pathname;
    if (path !== lastPath) {
      lastPath = path;
      teardown();
    }
    if (isBookmarksRoute()) {
      positionButton();
      applyFilter();
    } else teardown();
  }

  const obs = new MutationObserver(() => {
    if (tick._raf) return;
    tick._raf = requestAnimationFrame(() => {
      tick._raf = 0;
      tick();
    });
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('scroll', () => positionButton(), true);
  window.addEventListener('resize', () => positionButton());
  setInterval(tick, 800);
  tick();

  const twid = document.cookie.match(/twid=u%3D(\d+)/);
  if (twid) chrome.storage.local.set({ xmarks_user_id: twid[1] });

  chrome.storage.local.get('xmarks_filter', (r) => {
    if (FILTERS.some(([id]) => id === r.xmarks_filter)) {
      state.filter = r.xmarks_filter;
      syncFilterButtons();
      applyFilter();
    }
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
