# Xmarks

**Export all your X (Twitter) bookmarks—or just one folder—to JSON or CSV, with optional media downloads.**

Free browser extension · no extra account · no paywall · no 20-item limit · 100% local.

<p align="center">
  <img width="1090" height="647" alt="Xmarks export controls added to the X bookmarks page" src="https://github.com/user-attachments/assets/9dd0a35d-3408-4342-934b-d3fad6a35681" />
</p>

<p align="center"><strong><a href="https://github.com/asashiki/xmarks/archive/refs/heads/master.zip">Download extension (ZIP)</a></strong></p>

## Install (Chrome / Edge / Brave / Arc)

1. Download: [Code → Download ZIP](https://github.com/asashiki/xmarks/archive/refs/heads/master.zip) and unzip  
   (or `git clone https://github.com/asashiki/xmarks.git`)
2. Open `chrome://extensions` (or `edge://extensions`)
3. Enable **Developer mode**
4. **Load unpacked** → select the `xmarks` folder
5. Open [x.com/i/history](https://x.com/i/history) while logged in

## Use

X moved Bookmarks into **History** (历史). The left tab is bookmarks, the right tab is likes; folders still sit under bookmarks.

<p align="center">
  <img width="1256" height="633" alt="Xmarks export dialog with JSON, CSV, and media options" src="https://github.com/user-attachments/assets/1c55ab5b-dd4e-4f13-83db-12f7958d58f1" />
</p>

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

Home and profile pages also use Hide. The feed request is filtered when possible; the visible list is filtered the same way as History so a refresh cannot leave Hide doing nothing. History / Download are unchanged.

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
