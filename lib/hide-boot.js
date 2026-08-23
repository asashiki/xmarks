/**
 * Isolated world, document_start.
 * Push the last Hide settings into the page before the first GraphQL call.
 */
chrome.storage.local.get(['xmarks_hide', 'xmarks_filter'], (r) => {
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
  } else if (r.xmarks_filter === 'photo') {
    hide.video = hide.gif = hide.text = true;
  } else if (r.xmarks_filter === 'video') {
    hide.photo = hide.text = true;
  } else if (r.xmarks_filter === 'text') {
    hide.photo = hide.video = hide.gif = true;
  }
  try {
    sessionStorage.setItem('xmarks_hide', JSON.stringify(hide));
  } catch {
    /* ignore */
  }
  window.postMessage({ source: 'xmarks', type: 'hide', hide }, '*');
});
