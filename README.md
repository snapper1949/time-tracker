# Time Tracker

Personal time tracker: projects, a start/stop timer, session list with automatic totals,
weekly report and QuickBooks Online export. Runs in the browser on Mac, iPad and iPhone
(add it to the Home Screen from Safari's Share menu). A native Apple app is the end goal.

Plain HTML/CSS/JS, no build step. Open `index.html` through any static server, e.g.
`python3 -m http.server` in this folder, then visit http://localhost:8000.

Data is stored in the browser. Optional cloud sync between devices and a
**Send week to QuickBooks** button use Supabase; see [SETUP.md](SETUP.md).

- `index.html`, `styles.css`, `app.js`: the app
- `store.js`: local data; `sync.js` + `cloud-ui.js`: sync, sign-in and QuickBooks
- `supabase/`: database schema and QuickBooks edge functions, deployed by
  `.github/workflows/deploy-backend.yml`
