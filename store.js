// Data lives in this browser (localStorage). Backups are JSON files the chair downloads.
// shortcut: localStorage holds about 5 MB, plenty for one department; move to IndexedDB if photos are stored here.
const KEY = 'plate:data', BACKUP_KEY = 'plate:lastBackup';
export let state = null;
const undoStack = [];
let listeners = [];

export async function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) { try { state = JSON.parse(raw); } catch { state = null; } }
  if (!state) state = await (await fetch('seed.json')).json();
  upgrade(state);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  return state;
}
export const onChange = fn => listeners.push(fn);
// Every edit goes through here so it is saved and can be undone.
export function update(fn, label = 'Edit') {
  undoStack.push({ label, snap: JSON.stringify(state) });
  if (undoStack.length > 30) undoStack.shift();
  fn(state);
  persist();
}
export function persist() {
  state.savedAt = new Date().toISOString();
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alertSave(e); }
  listeners.forEach(f => f());
}
function alertSave(e) { window.dispatchEvent(new CustomEvent('plate-save-failed', { detail: e })); }
export function undo() {
  const last = undoStack.pop(); if (!last) return null;
  state = JSON.parse(last.snap); persist(); return last.label;
}
export const canUndo = () => undoStack.length > 0;
export function downloadBackup() {
  const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'PLATE backup ' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  localStorage.setItem(BACKUP_KEY, new Date().toISOString()); listeners.forEach(f => f());
}
export const lastBackup = () => localStorage.getItem(BACKUP_KEY);
export async function restoreBackup(file) {
  const data = JSON.parse(await file.text());
  for (const k of ['settings', 'faculty', 'subjects', 'offerings', 'terms']) if (!(k in data)) throw new Error('This file is not a PLATE backup (missing ' + k + ').');
  update(s => { Object.keys(s).forEach(k => delete s[k]); Object.assign(s, upgrade(data)); }, 'Restore backup');
}
export async function resetToIntake() {
  const seed = await (await fetch('seed.json')).json();
  update(s => { Object.keys(s).forEach(k => delete s[k]); Object.assign(s, upgrade(seed)); }, 'Reset to intake data');
}
export const uid = () => Math.random().toString(36).slice(2, 10);
// Fields added after v1, so older data and backups still open.
export function upgrade(s) {
  for (const k of ['students', 'records', 'advised', 'preferences', 'consult', 'scenarios', 'exams', 'taught', 'education', 'affiliations', 'achievements', 'loadLocks']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.printLog || typeof s.printLog !== 'object') s.printLog = {};
  for (const f of s.faculty || []) if (f.hired && /^\d{4}-/.test(String(f.hired))) f.hired = String(f.hired).slice(0, 4); // year hired only
  if (!s.examCfg) s.examCfg = { days: 3, hours: '7:00 AM to 5:00 PM', lecMin: 60, labMin: 90, period: 'Midterm', startDate: '' };
  if (s.settings && !('Maximum units for irregular students' in s.settings)) s.settings['Maximum units for irregular students'] = '24';
  if (s.settings && !('Rooms avoided by faculty with deloading' in s.settings)) s.settings['Rooms avoided by faculty with deloading'] = 'CAS-SCI LAB, CAS-CHEMLAB';
  if (s.settings) { // lunch is now one of two hours; Saturday is by hand only; permanent faculty skip the labs from 1 to 4 PM
    if (!('Minimum hours for a new hire' in s.settings)) s.settings['Minimum hours for a new hire'] = '27';
    if (!('Lunch hour options' in s.settings)) s.settings['Lunch hour options'] = '12:00 PM to 1:00 PM; 1:00 PM to 2:00 PM';
    if (!('Labs permanent faculty do not use in the afternoon' in s.settings)) s.settings['Labs permanent faculty do not use in the afternoon'] = 'CAS-SCI LAB, CAS-CHEMLAB';
    if (!('Afternoon hours for that lab rule' in s.settings)) s.settings['Afternoon hours for that lab rule'] = '1:00 PM to 4:00 PM';
    if (!('Subjects kept out of the hot hours' in s.settings)) s.settings['Subjects kept out of the hot hours'] = 'PE, PATHFIT';
    if (!('Hot hours for those subjects' in s.settings) || s.settings['Hot hours for those subjects'] === '11:00 AM to 1:00 PM; 2:00 PM to 4:00 PM') s.settings['Hot hours for those subjects'] = '11:00 AM to 1:00 PM';
    for (const k of ['Lunch period kept free by Generate', 'Saturday classes allowed', 'Lunch window', 'Minimum lunch break (minutes)']) delete s.settings[k];
  }
  if (!('syncUrl' in s)) s.syncUrl = '';
  if (!Array.isArray(s.providers)) s.providers = [
    { prefixes: 'NSTP', unit: 'NSTP Office', hours: 3, days: 'Saturday', contact: '' },
    { prefixes: 'PE', unit: 'COE (Physical Education)', hours: 2, days: 'Weekdays', contact: '' },
    { prefixes: 'ETHICS, CONWORLD, RPH, GENSOC, USELF, ARTAPP, RIZAL, ICC', unit: 'CSSP', hours: 3, days: 'Weekdays', contact: '' },
    { prefixes: 'MMW, BASCAL, MATH', unit: 'CAS Mathematics Department', hours: 3, days: 'Weekdays', contact: '' },
    { prefixes: 'PURCOM, KONKOM, DALFIL, FIL, ENG', unit: 'CAS Language Department', hours: 3, days: 'Weekdays', contact: '' },
    { prefixes: 'INFOTECH, IT', unit: 'CCS', hours: 3, days: 'Weekdays', contact: '' }];
  if (s.settings && !('Latest end for students' in s.settings)) s.settings['Latest end for students'] = '5:00 PM';

  if (!s.logos || typeof s.logos !== 'object') s.logos = {};
  if (!s.logoMeta || typeof s.logoMeta !== 'object') s.logoMeta = {};
  const OLD_HEADER = 'Republic of the Philippines\nPAMPANGA STATE UNIVERSITY\n(former Don Honorio Ventura State University)\nCollege of Arts and Sciences';
  const OLD_FOOTER = 'BACOLOR (MAIN) • MEXICO • PORAC • STO. TOMAS • LUBAO • CANDABA • APALIT • SAN FERNANDO\nOffice Address | CAS Old Building, Cabambangan, Villa de Bacolor, Pampanga, Philippines\nEmail Address | cas@pampangastateu.edu.ph • Telephone | (045) 649 8050 • Website | pampangastateu.edu.ph';
  const FOOTER = 'BACOLOR (MAIN) • MEXICO • PORAC • STO. TOMAS • LUBAO • CANDABA • APALIT • SAN FERNANDO\nOffice Address | 2F New CAS Building, Don Honorio Ventura Campus, Cabambangan, Bacolor, Pampanga, Philippines\nEmail | cas.sciences@pampangastateu.edu.ph • Telephone | (045) 649-8050 • Website | pampangastateu.edu.ph';
  if (!s.printCfg) s.printCfg = { header: OLD_HEADER, footer: FOOTER };
  if (s.printCfg.footer === OLD_FOOTER) s.printCfg.footer = FOOTER; // the older wording, from the TOS template
  return s;
}
