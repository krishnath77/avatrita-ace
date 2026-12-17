# AvaTrita ACE app (preview build, 17 Dec 2026)

Plain files, no build step: index.html, app.css, app.js, store.js, data.js (starting plan), logo.
- Three track tabs (Engineering, Physio, Startup); Home; standard bar with Back, Home, where-you-are, page tabs.
- Left: capability map per track (by stage; tap to highlight where used, edit, add, delete).
- Flow chart landing page per track; every box drills down; boxes can hold their own flow (any depth).
- Edit mode: move, add, delete boxes (delete asks first); Undo for every change.
- Notes on every box and per track; progress tracker per track (sortable on every column, multi-level, group-by, timeline, edit/add/delete).
- Orange crystal look (KinET orange theme recipe), light and dark mode, AvaTrita logo.

Data: store.js keeps it in this browser only. Before the dev site is shared, store.js is switched to one Firestore
document per track with a login, so everyone sees the same notes and changes.

Dev site (only on Krishnath's typed go): new Firebase project (suggested avatrita-ace-dev, free plan),
`firebase deploy --only hosting --project avatrita-ace-dev`, then custom domain ace.avatrita.com
(needs a DNS record at whoever runs avatrita.com).
