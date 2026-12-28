// PDF helpers: load a PDF (from a Google Drive link or any https link), render pages with PDF.js,
// make a cover thumbnail from page 1, and save or share the file on the phone.
// PDF.js is loaded only when needed, so it does not slow down the rest of the app.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { webConfig } from './firebase';

/** Largest PDF opened inside the app; bigger ones open in another app. */
export const MAX_PDF_BYTES = 150 * 1024 * 1024;
/** Up to this size the reader keeps a copy for Download/Share; above it, those use the link (saves memory). */
export const KEEP_COPY_BYTES = 40 * 1024 * 1024;

export class PdfError extends Error {
  constructor(public code: 'pdf_download_failed' | 'pdf_too_large' | 'pdf_unreadable', public detail?: string) { super(code); }
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
/** PDF.js (legacy build: works on older Android WebViews too). */
export function pdfjs() {
  pdfjsPromise ??= (async () => {
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
    lib.GlobalWorkerOptions.workerSrc = worker;
    return lib as unknown as typeof import('pdfjs-dist');
  })();
  return pdfjsPromise;
}

/** The file id in a Google Drive link (…/file/d/ID/…, ?id=ID, open?id=ID), or null. */
export function driveFileId(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$|drive\.usercontent\.google\.com$/.test(u.hostname)) return null;
    const m = u.pathname.match(/\/d\/([A-Za-z0-9_-]{10,})/);
    return m?.[1] ?? u.searchParams.get('id');
  } catch { return null; }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/^data:[^,]*,/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const looksLikePdf = (b: Uint8Array) => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // "%PDF"

/** What the loader is doing, for the reader's progress line. */
export type PdfStage = 'download' | 'read' | 'open';
export interface PdfProgress { stage: PdfStage; done: number; total: number }

/** Rejects when a step takes too long (instead of loading for ever). */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${what}: timed out`)), ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
  });
}

/** Reads a file saved on the phone: through the app's local server, else in native chunks. */
async function readLocal(path: string, uri: string, size: number, onProgress?: (p: PdfProgress) => void): Promise<Uint8Array> {
  onProgress?.({ stage: 'read', done: 0, total: size });
  try {
    const buf: ArrayBuffer = await within(fetch(Capacitor.convertFileSrc(uri)).then((r) => r.arrayBuffer()), 30_000, 'read');
    return new Uint8Array(buf);
  } catch { /* fall back to native chunks */ }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const out = new Uint8Array(size);
  let at = 0;
  await within(new Promise<void>((resolve, reject) => {
    void Filesystem.readFileInChunks({ path, directory: Directory.Cache, chunkSize: 1024 * 1024 * 3 }, (chunk, err) => {
      if (err) { reject(err instanceof Error ? err : new Error(String(err))); return; }
      if (!chunk || !chunk.data || (typeof chunk.data === 'string' && !chunk.data.length)) { resolve(); return; }
      const b = typeof chunk.data === 'string' ? base64ToBytes(chunk.data) : new Uint8Array(0);
      out.set(b.subarray(0, Math.max(0, size - at)), at);
      at += b.length;
      onProgress?.({ stage: 'read', done: Math.min(at, size), total: size });
      if (at >= size) resolve();
    });
  }), 120_000, 'read chunks');
  return out.subarray(0, Math.min(at, size));
}

/**
 * On the phone: the file is downloaded natively straight to the cache folder (no huge text copy across
 * the bridge, which made big PDFs hang), with progress; opening it again later is instant.
 */
async function nativeDownload(u: string, name: string, onProgress?: (p: PdfProgress) => void): Promise<Uint8Array> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  // Saved at the top of the cache folder (the download did not create a sub-folder: "ENOENT").
  const path = `pdf_${name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)}.pdf`;
  try {
    const st = await Filesystem.stat({ path, directory: Directory.Cache });
    if (st.size > 1000) {
      const b = await readLocal(path, st.uri, st.size, onProgress);
      if (looksLikePdf(b)) return b;
    }
  } catch { /* not downloaded yet */ }
  onProgress?.({ stage: 'download', done: 0, total: 0 });
  // A download that stops moving for 45 s is given up (with a message), not waited on for ever.
  let last = Date.now();
  const h = await Filesystem.addListener('progress', (p) => { last = Date.now(); onProgress?.({ stage: 'download', done: p.bytes, total: p.contentLength > 0 ? p.contentLength : 0 }); });
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const stalled = new Promise<never>((_, reject) => { timer = setInterval(() => { if (Date.now() - last > 45_000) reject(new Error('download stalled')); }, 5000); });
    await Promise.race([Filesystem.downloadFile({ url: u, path, directory: Directory.Cache, progress: true, recursive: true, connectTimeout: 20_000, readTimeout: 45_000 }), stalled]);
  } finally { if (timer) clearInterval(timer); void h.remove(); }
  const st = await Filesystem.stat({ path, directory: Directory.Cache });
  const b = await readLocal(path, st.uri, st.size, onProgress);
  if (!looksLikePdf(b)) await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => undefined);
  return b;
}

/** Downloads the PDF bytes. On the phone the request is made natively (no browser CORS limits). */
export async function fetchPdfBytes(url: string, onProgress?: (p: PdfProgress) => void): Promise<Uint8Array> {
  const id = driveFileId(url);
  const candidates = id
    ? (Capacitor.isNativePlatform()
      ? [`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, `https://drive.google.com/uc?export=download&id=${id}&confirm=t`]
      : [`https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(webConfig.apiKey)}`])
    : [url];
  let lastDetail = '';
  for (const u of candidates) {
    try {
      let bytes: Uint8Array;
      if (Capacitor.isNativePlatform()) {
        try {
          bytes = await nativeDownload(u, id ?? u, onProgress);
        } catch (e) {
          // The older way (worked for smaller files), now with a time limit instead of loading for ever.
          if (String((e as Error)?.message ?? '').includes('stalled')) throw e;
          onProgress?.({ stage: 'download', done: 0, total: 0 });
          const r = await within(CapacitorHttp.get({ url: u, responseType: 'blob', connectTimeout: 20_000, readTimeout: 120_000 }), 180_000, 'download');
          if (r.status >= 400) { lastDetail = `HTTP ${r.status}`; continue; }
          bytes = typeof r.data === 'string' ? base64ToBytes(r.data) : new Uint8Array(r.data as ArrayBuffer);
        }
      } else {
        const r = await fetch(u);
        if (!r.ok) { lastDetail = `HTTP ${r.status}`; continue; }
        bytes = new Uint8Array(await r.arrayBuffer());
      }
      if (bytes.length > MAX_PDF_BYTES) throw new PdfError('pdf_too_large');
      if (!looksLikePdf(bytes)) { lastDetail = 'not a PDF (the file may not be shared publicly)'; continue; }
      return bytes;
    } catch (e) {
      if (e instanceof PdfError) throw e;
      lastDetail = e instanceof Error ? e.message : String(e);
    }
  }
  throw new PdfError('pdf_download_failed', lastDetail);
}

/** Opens a PDF from bytes with PDF.js. */
export async function openPdf(data: Uint8Array, keepCopy = true): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  try {
    // PDF.js takes ownership of the buffer, so give it a copy and keep ours for saving/sharing.
    const task = lib.getDocument({
      data: keepCopy ? data.slice() : data, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/',
    });
    return await within(task.promise, 90_000, 'open').catch((e) => { void task.destroy(); throw e; });
  } catch (e) {
    throw new PdfError('pdf_unreadable', e instanceof Error ? e.message : String(e));
  }
}

/** A small cover image of page 1 (WebP, JPEG where WebP is not supported), as a data URL. */
export async function pdfThumbnail(source: Blob | Uint8Array, width = 360): Promise<string> {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
  const doc = await openPdf(bytes);
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.min(Math.round(viewport.height), Math.round(width * 1.5));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    let url = canvas.toDataURL('image/webp', 0.72);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.75);
    // Keep the stored record small (Firestore documents are limited to 1 MB).
    if (url.length > 180_000) url = canvas.toDataURL('image/jpeg', 0.55);
    return url;
  } finally { void doc.destroy(); }
}

const safeName = (s: string) => (s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'document');

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Saves the PDF on the device: Documents/Smart Agriculture on the phone, a normal download in a browser. */
export async function downloadPdf(bytes: Uint8Array, title: string): Promise<string> {
  const name = `${safeName(title)}.pdf`;
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return name;
  }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const path = `Smart Agriculture/${name}`;
  await Filesystem.writeFile({ path, data: bytesToBase64(bytes), directory: Directory.Documents, recursive: true });
  return `Documents/${path}`;
}

/** Opens the phone's share sheet with the PDF file (or the link where files cannot be shared). */
export async function sharePdf(bytes: Uint8Array | null, title: string, link: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const { Share } = await import('@capacitor/share');
    if (bytes) {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const w = await Filesystem.writeFile({ path: `share/${safeName(title)}.pdf`, data: bytesToBase64(bytes), directory: Directory.Cache, recursive: true });
      await Share.share({ title, files: [w.uri] });
    } else {
      await Share.share({ title, url: link });
    }
    return;
  }
  if (navigator.share) {
    const file = bytes ? new File([bytes as BlobPart], `${safeName(title)}.pdf`, { type: 'application/pdf' }) : null;
    if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ title, files: [file] });
    else await navigator.share({ title, url: link });
    return;
  }
  await navigator.clipboard?.writeText(link);
}

/**
 * The text inside a PDF (first pages, up to about 60,000 characters), so the AI can answer from it.
 * PDFs made from scans, or with old Khmer fonts, may give little or garbled text: that is skipped.
 */
export async function pdfTextContent(source: Blob | Uint8Array, maxPages = 80, maxChars = 58_000): Promise<string | null> {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
  const doc = await openPdf(bytes);
  try {
    let out = '';
    for (let i = 1; i <= Math.min(doc.numPages, maxPages) && out.length < maxChars; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      out += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim() + '\n';
    }
    out = out.slice(0, maxChars).trim();
    // Keep it only if it reads as words (Khmer or Latin letters), not as symbols from a broken font.
    const letters = (out.match(/[ក-៿A-Za-z]/g) ?? []).length;
    return out.length >= 200 && letters / out.length > 0.5 ? out : null;
  } finally { void doc.destroy(); }
}

/** Cover and text from one download (used when a PDF is uploaded or an admin opens the library). */
export async function pdfCoverAndText(source: Blob | Uint8Array, width = 360): Promise<{ thumbnail: string; text: string | null }> {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
  const thumbnail = await pdfThumbnail(bytes, width);
  const text = await pdfTextContent(bytes).catch(() => null);
  return { thumbnail, text };
}

/** Photos (JPEG, base64) of the first pages, for the AI to read when the PDF is too big to send whole. */
export async function pdfPageImages(bytes: Uint8Array, maxPages = 30, width = 1100): Promise<{ mimeType: 'image/jpeg'; base64: string }[]> {
  const doc = await openPdf(bytes, false);
  try {
    const out: { mimeType: 'image/jpeg'; base64: string }[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const v = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: width / v.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      out.push({ mimeType: 'image/jpeg', base64: canvas.toDataURL('image/jpeg', 0.72).split(',')[1] });
      canvas.width = 0; canvas.height = 0;
    }
    return out;
  } finally { void doc.destroy(); }
}
