// Covers for library cards: page 1 of the PDF, made on the phone with PDF.js.
// A cover made by an admin is saved with the document, so everyone gets it; others keep theirs on the
// phone. To spare mobile data, farmers make covers only on Wi-Fi (or when the phone does not say).
import { useEffect, useState } from 'react';
import { api, type DocSummary } from '../../lib/api';
import { readStore, writeStore } from '../../lib/storage';

type Cache = Record<string, { pdf: string; img: string; at: number }>;
const KEY = 'docThumbs';
const MAX_CACHED = 40;
const failed = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();

function cached(d: DocSummary): string | null {
  const c = readStore<Cache>(KEY, {})[d.id];
  return c && c.pdf === d.pdfUrl ? c.img : null;
}
function remember(d: DocSummary, img: string) {
  const all = readStore<Cache>(KEY, {});
  all[d.id] = { pdf: d.pdfUrl!, img, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CACHED);
  try { writeStore(KEY, Object.fromEntries(keep)); } catch { /* storage full: the cover is just not kept */ }
}
function metered(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  return !!c && (c.saveData === true || c.type === 'cellular');
}

/** The card's cover: saved, cached, or made now (once the card is on screen). */
export function useDocThumb(d: DocSummary, visible: boolean, canSave: boolean): string | null {
  const [img, setImg] = useState<string | null>(() => d.thumbnail ?? (d.pdfUrl ? cached(d) : null));
  useEffect(() => {
    if (img || !visible || !d.pdfUrl || failed.has(d.id) || (!canSave && metered())) return;
    let alive = true;
    queue = queue.then(async () => {
      if (!alive) return;
      try {
        const { fetchPdfBytes, pdfCoverAndText } = await import('../../lib/pdf');
        // An admin saves the cover and the PDF's text (for the AI) with the document, for everyone.
        const { thumbnail: url, text } = await pdfCoverAndText(await fetchPdfBytes(d.pdfUrl!), 300);
        remember(d, url);
        if (alive) setImg(url);
        if (canSave) await api.setDocThumbnail(d.id, url, text).catch(() => undefined);
      } catch { failed.add(d.id); }
    });
    return () => { alive = false; };
  }, [img, visible, d, canSave]);
  return img;
}
