// Audio from a Google Drive link (or any https link) for the in-app player. The phone streams it;
// if streaming is refused, the app downloads it once to its cache and plays the copy.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { driveFileId } from './pdf';

/** A URL an <audio> element can stream. */
export function streamUrl(url: string): string {
  const id = driveFileId(url);
  return id ? `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t` : url;
}

const cache = new Map<string, string>();
/** Fallback on the phone: download natively (no browser limits) and play the file from the app cache. */
export async function cachedAudioSrc(url: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  if (cache.has(url)) return cache.get(url)!;
  const r = await CapacitorHttp.get({ url: streamUrl(url), responseType: 'blob', connectTimeout: 20_000, readTimeout: 300_000 });
  if (r.status >= 400 || typeof r.data !== 'string') return null;
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const name = `audio/${(driveFileId(url) ?? String(Math.abs(hash(url))))}.bin`;
  const w = await Filesystem.writeFile({ path: name, data: r.data, directory: Directory.Cache, recursive: true });
  const src = Capacitor.convertFileSrc(w.uri);
  cache.set(url, src);
  return src;
}
function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

/** Length of an audio file in seconds (read on the phone before upload), or null. */
export function audioDuration(src: Blob | string): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = typeof src === 'string' ? streamUrl(src) : URL.createObjectURL(src);
    const done = (v: number | null) => { if (typeof src !== 'string') URL.revokeObjectURL(url); resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration) : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    a.src = url;
  });
}

export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** A small cover (about 240 px wide, JPEG) from a picture data URL or file. */
export async function smallThumb(src: string | Blob, width = 240, quality = 0.7): Promise<string> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const scale = Math.min(1, width / img.naturalWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  if (typeof src !== 'string') URL.revokeObjectURL(url);
  return c.toDataURL('image/jpeg', quality);
}
