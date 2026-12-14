// Baut die Datei abseits der Oberfläche, damit die Seite bei 10.000 Seiten nicht einfriert.
import { buildGoodnotes } from './goodnotes.js';

self.onmessage = ({ data }) => {
  try {
    const bytes = buildGoodnotes(data);
    self.postMessage({ type: 'done', ok: true, bytes }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ type: 'done', ok: false, message: String(err?.message || err) });
  }
};

self.postMessage({ type: 'ready' });
