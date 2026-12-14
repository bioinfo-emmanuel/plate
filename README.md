# PLATE

Profiles, Loading, Advising, Timetables, Evaluation. Department web app for Biology and Environmental Science, College of Arts and Sciences, Pampanga State University.

PLATE runs in the browser and keeps its data on the device that opens it. It works offline after the first visit.

## Put it on GitHub Pages

1. Sign in to GitHub and create a new repository (for example `plate`). Public or private both work for Pages on paid plans; on a free account the repository must be public. The repository holds only the app, not your data.
2. On the repository page, choose **Add file → Upload files**, drag in everything from this folder (keep the `fonts` folder), and commit.
3. Open **Settings → Pages**. Under *Build and deployment*, set *Source* to **Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
4. After a minute the site is at `https://<your-username>.github.io/plate/`. Open it in Chrome or Edge and choose **Install** in the address bar to use it like an app.

## What's in v2

- **Loading:** pick a faculty member, then subjects and sections, or drag a section onto a faculty card. Subjects are ranked for that person (taught before, qualified, same field, other), with search and field chips. Assigning a subject teaches PLATE what each person has handled.
- **Faculty:** a gallery of portrait cards, and a profile page with portrait, education and affiliation logos, this week's schedule, teaching record, designations and achievements. Details are edited in a side panel.
- **Schedule:** drag a class onto the week. Every start time lights up as fits (green), fits with a cost (amber) or blocked (dark), with the reason on hover. Generate schedule fills the rest and places 3 consultation hours per faculty member.
- **Readiness bar** under the header: sections → staffed → timed → no clashes → printed → signed.
- **Search and commands:** press `/`. Try `assign CHEM114 CIT 2A to Sotto`.
- **Faculty:** program status (printed, changed since printed, emailed, signed), Gmail draft from the department account with the reply-by date, preferences, load history.
- **Students:** grades by curriculum, prerequisite checks, suggested load without clashes, advising slip.
- **Exams:** timetable for Biology and Environmental Science sections with proctors.
- **Reports:** faculty profile, load history, room use, servicing, classes per section, as CSV or print.
- **Servicing, both ways:** classes you teach for other colleges (numbered sections, ranges, Distribute), and classes other units teach your sections (NSTP, PE, GE, math, languages, IT). Generate holds slots for those and prints an offer sheet per unit; confirmed times stay fixed.
- **Scenarios:** save the term's arrangement, try another, compare, switch back.
- **Google Sheets copy:** Term → Data. Uses `sync.gs` as an Apps Script web app.

## Your data

- Everything you enter stays in this browser on this device. Nothing is sent to GitHub.
- Use **Back up** (top right) regularly and keep the file in Google Drive. **Term → Data → Restore** loads a backup on another device.
- The Evaluation page is encrypted with your passcode. Keep the recovery key somewhere safe; without it a forgotten passcode cannot be reset.

## Updating the app

Replace the changed files in the repository, and raise `VERSION` in `sw.js` (for example `plate-v1.0.1`) so installed copies fetch the update.

## Check the rules

`node tests.mjs` runs the scheduling, consultation, advising and exam rule checks.

Fonts: Inter and Archivo, SIL Open Font License (see `fonts/`).
