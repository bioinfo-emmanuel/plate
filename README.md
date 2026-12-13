# PLATE

Profiles, Loading, Advising, Timetables, Evaluation. Department web app for Biology and Environmental Science, College of Arts and Sciences, Pampanga State University.

PLATE runs in the browser and keeps its data on the device that opens it. It works offline after the first visit.

## Put it on GitHub Pages

1. Sign in to GitHub and create a new repository (for example `plate`). Public or private both work for Pages on paid plans; on a free account the repository must be public. The repository holds only the app, not your data.
2. On the repository page, choose **Add file → Upload files**, drag in everything from this folder (keep the `fonts` folder), and commit.
3. Open **Settings → Pages**. Under *Build and deployment*, set *Source* to **Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
4. After a minute the site is at `https://<your-username>.github.io/plate/`. Open it in Chrome or Edge and choose **Install** in the address bar to use it like an app.

## Your data

- Everything you enter stays in this browser on this device. Nothing is sent to GitHub.
- Use **Back up** (top right) regularly and keep the file in Google Drive. **Term → Data → Restore** loads a backup on another device.
- The Evaluation page is encrypted with your passcode. Keep the recovery key somewhere safe; without it a forgotten passcode cannot be reset.

## Updating the app

Replace the changed files in the repository, and raise `VERSION` in `sw.js` (for example `plate-v1.0.1`) so installed copies fetch the update.

## Check the rules

`node tests.mjs` runs the scheduling rule checks.

Fonts: Inter and Archivo, SIL Open Font License (see `fonts/`).
