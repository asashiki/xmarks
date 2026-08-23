chrome.storage.local.get('xmarks_hide', (r) => {
  const hide = {
    quote: false,
    photo: false,
    video: false,
    gif: false,
    text: false,
  };
  if (r.xmarks_hide && typeof r.xmarks_hide === 'object') {
    for (const k of Object.keys(hide)) {
      if (typeof r.xmarks_hide[k] === 'boolean') hide[k] = r.xmarks_hide[k];
    }
  }
  try {
    sessionStorage.setItem('xmarks_hide', JSON.stringify(hide));
  } catch {
    /* ignore */
  }
  window.postMessage({ source: 'xmarks', type: 'hide', hide }, '*');
});
