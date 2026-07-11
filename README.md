# Xmarks

Export X bookmarks from the **current page** — all bookmarks, or just one folder.

Free · local · no account · no 20-item limit.

## Install

1. `chrome://extensions` → Developer mode → **Load unpacked**
2. Select this `xmarks` folder
3. Open [x.com/i/bookmarks](https://x.com/i/bookmarks) (must be logged in)

## Use

| Page | What gets exported |
|------|--------------------|
| `x.com/i/bookmarks` | All bookmarks |
| `x.com/i/bookmarks/<folderId>` | **Only that folder** |

A **Download** control appears next to the title (same place as other bookmark tools).  
Click → pick JSON/CSV → optional media → **Download**. No separate tab, no logs.

## Notes

- Uses X’s web session (GraphQL). Stay logged in.
- First run: open the folder once so query IDs can be captured.
- Everything stays on your machine.

## License

MIT
