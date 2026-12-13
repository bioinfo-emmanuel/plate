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
  update(s => { Object.keys(s).forEach(k => delete s[k]); Object.assign(s, data); }, 'Restore backup');
}
export async function resetToIntake() {
  const seed = await (await fetch('seed.json')).json();
  update(s => { Object.keys(s).forEach(k => delete s[k]); Object.assign(s, seed); }, 'Reset to intake data');
}
export const uid = () => Math.random().toString(36).slice(2, 10);
