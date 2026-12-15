// Works out the three generate options off the main thread, so the progress screen keeps moving.
import { computeOption } from './logic.js';
self.onmessage = e => {
  const { base, term, mode, styles } = e.data;
  try { for (const style of styles) self.postMessage({ style, res: computeOption(base, term, mode, style) }); }
  catch (err) { self.postMessage({ error: String((err && err.stack) || err) }); }
};
