# Xmarks
<img width="1090" height="647" alt="image" src="https://github.com/user-attachments/assets/9dd0a35d-3408-4342-934b-d3fad6a35681" />
<img width="1256" height="633" alt="image" src="https://github.com/user-attachments/assets/1c55ab5b-dd4e-4f13-83db-12f7958d58f1" />

Free X (Twitter) bookmarks exporter.

Export from the **page you’re on** — the whole library, or just one folder.  
No account · no paywall · no 20-item limit · 100% local.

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

**Hide** sits next to it (and on Home / other tweet timelines). Each item is optional and they stack:

| Hide | Removes |
|------|---------|
| Quotes | Posts that cite another post, with or without a comment |
| Photos | Still images |
| Videos | Video posts |
| GIFs | GIF posts (separate from video) |
| Text | Standalone text — quotes are a different checkbox |

Want only photos? Hide Quotes, Videos, GIFs, and Text. **Download follows Hide** — JSON / CSV / media still apply, but only to posts that are not hidden. The checks are remembered.

On History the header search icon is hidden. Hide / Download sit in that header row.

Home only shows Hide. X’s Home AppBar right slot is the timeline-settings control (For you / Following), not a tool slot, so Hide is not inserted there. It sits as a small dock just under the Home tabs, on the right edge of the tweet column. Home filtering is applied to the feed data before tweets mount, so the timeline is not collapsed and does not spin-reload.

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

