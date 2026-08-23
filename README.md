# Xmarks

Free X (Twitter) bookmarks exporter.

Export from the **page you’re on** — the whole library, or just one folder.  
No account · no paywall · no 20-item limit · 100% local.

**Repo:** https://github.com/asashiki/xmarks

## Install (Chrome / Edge / Brave / Arc)

1. Download: [Code → Download ZIP](https://github.com/asashiki/xmarks/archive/refs/heads/master.zip) and unzip  
   (or `git clone https://github.com/asashiki/xmarks.git`)
2. Open `chrome://extensions` (or `edge://extensions`)
3. Enable **Developer mode**
4. **Load unpacked** → select the `xmarks` folder
5. Open [x.com/i/history](https://x.com/i/history) while logged in

## Use

X moved Bookmarks into **History** (历史). The left tab is bookmarks, the right tab is likes; folders still sit under bookmarks.

| Page | Exports |
|------|---------|
| `x.com/i/history` | All bookmarks |
| `x.com/i/history/likes` | Liked posts |
| `x.com/i/history/bookmarks/<folderId>` | **Only that folder** |
| `x.com/i/bookmarks` (old URL) | Still works if X hasn't redirected you yet |

A **Download** pill sits beside the title (does not push X’s layout).  
Click → JSON / CSV → optional media → Download.

**All / Photo / Video / Text** sits next to it. It only changes what’s visible on the page:

| Switch | Shows |
|--------|--------|
| All | Everything (default) |
| Photo | Tweets with still images |
| Video | Tweets with video or GIF |
| Text | Text-only tweets |

Export still saves the whole folder, not just the filtered view. The last switch is remembered.

## Privacy

- No servers, no analytics, no login for the extension
- Uses your existing X session in the browser
- Open source — audit it yourself

## Notes

- First time in a folder: scroll once so X loads data, then export
- Be gentle with rate limits if you have huge libraries
- Excel users: open the CSV in Excel / Sheets

## License

MIT

