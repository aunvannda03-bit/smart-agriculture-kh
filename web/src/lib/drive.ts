// Admins upload a PDF straight to their own Google Drive; the app stores the share link.
// Scope drive.file: the app can only see and change files it created itself, nothing else in the Drive.
// Each file is shared "anyone with the link can view", so every app user (with or without an account)
// can open it without signing in to Google.
import { firebaseAuth, isNativeApp, mapFirebaseError } from './firebase';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Smart Agriculture (app files)';
let cached: { token: string; at: number } | null = null;

export class DriveError extends Error {
  constructor(public code: 'drive_denied' | 'drive_api_disabled' | 'drive_failed' | 'drive_too_large' | 'firebase_cancelled', public detail?: string) { super(code); }
}

/** An access token for Drive, from the admin's Google account (asks once for permission). */
async function accessToken(): Promise<string> {
  if (cached && Date.now() - cached.at < 45 * 60_000) return cached.token;
  let token: string | undefined;
  try {
    if (isNativeApp) {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      // The classic Google account dialog returns an OAuth access token for extra scopes.
      const r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true, useCredentialManager: false, scopes: [DRIVE_SCOPE] });
      token = r.credential?.accessToken;
    } else {
      const auth = await firebaseAuth();
      const { GoogleAuthProvider, reauthenticateWithPopup } = await import('firebase/auth');
      const provider = new GoogleAuthProvider();
      provider.addScope(DRIVE_SCOPE);
      const r = await reauthenticateWithPopup(auth.currentUser!, provider);
      token = GoogleAuthProvider.credentialFromResult(r)?.accessToken;
    }
  } catch (err) {
    const m = mapFirebaseError(err);
    throw new DriveError(m.code === 'firebase_cancelled' ? 'firebase_cancelled' : 'drive_denied', m.detail);
  }
  if (!token) throw new DriveError('drive_denied', 'no access token');
  cached = { token, at: Date.now() };
  return token;
}

async function call(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 401) cached = null;
    const code = /has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(text) ? 'drive_api_disabled' : res.status === 401 || res.status === 403 ? 'drive_denied' : 'drive_failed';
    throw new DriveError(code, `${res.status} ${text.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  return res;
}

async function folderId(token: string): Promise<string> {
  const saved = localStorage.getItem('sa.driveFolder');
  if (saved) return saved;
  const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = await (await call(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, token)).json() as { files: { id: string }[] };
  let id = found.files[0]?.id;
  if (!id) {
    const made = await (await call('https://www.googleapis.com/drive/v3/files?fields=id', token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    })).json() as { id: string };
    id = made.id;
  }
  try { localStorage.setItem('sa.driveFolder', id); } catch { /* storage may be unavailable */ }
  return id;
}

/** Largest file accepted (Drive itself allows far more; this keeps a phone upload reasonable). */
export const MAX_UPLOAD_MB = 2048;
export const MAX_PDF_MB = MAX_UPLOAD_MB;
export const MAX_VIDEO_MB = MAX_UPLOAD_MB;
export type Progress = (sent: number, total: number) => void;

/** Uploads the PDF, shares it with "anyone with the link", and returns the link to store. */
export async function uploadPdfToDrive(file: File, onProgress?: Progress): Promise<string> {
  const name = file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`;
  return uploadToDrive(file, name, 'application/pdf', onProgress);
}
/** Uploads a video (e.g. for a disaster report) to the user's own Drive, shared by link. */
export async function uploadVideoToDrive(file: File, onProgress?: Progress): Promise<string> {
  return uploadToDrive(file, file.name || `video-${Date.now()}.mp4`, file.type || 'video/mp4', onProgress);
}
/** Uploads an audio recording (knowledge "audio articles"), shared by link. */
export async function uploadAudioToDrive(file: File, onProgress?: Progress): Promise<string> {
  return uploadToDrive(file, file.name || `audio-${Date.now()}.m4a`, file.type || 'audio/mpeg', onProgress);
}

// Pieces of 8 MB (a multiple of 256 KB, as Drive requires): a weak connection only repeats one piece.
const CHUNK = 8 * 1024 * 1024;

async function uploadToDrive(file: File, name: string, mime: string, onProgress?: Progress): Promise<string> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new DriveError('drive_too_large');
  const token = await accessToken();
  let parent: string | undefined;
  try { parent = await folderId(token); } catch { localStorage.removeItem('sa.driveFolder'); }
  const start = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(file.size) },
    body: JSON.stringify({ name, mimeType: mime, ...(parent ? { parents: [parent] } : {}) }),
  });
  const session = start.headers.get('Location');
  let id: string;
  if (session) id = await sendInPieces(session, token, file, mime, onProgress);
  else {
    // Some WebViews hide the Location header: fall back to a single multipart request (smaller files).
    if (file.size > 200 * 1024 * 1024) throw new DriveError('drive_failed', 'no resumable session');
    const boundary = `sa${Date.now()}`;
    const meta = JSON.stringify({ name, mimeType: mime, ...(parent ? { parents: [parent] } : {}) });
    const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, file, `\r\n--${boundary}--`]);
    const r = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', token, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    id = ((await r.json()) as { id: string }).id;
    onProgress?.(file.size, file.size);
  }
  await call(`https://www.googleapis.com/drive/v3/files/${id}/permissions`, token, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  });
  return `https://drive.google.com/file/d/${id}/view`;
}

/** Sends the file piece by piece to a resumable session; retries a failed piece a few times. */
async function sendInPieces(session: string, token: string, file: File, mime: string, onProgress?: Progress): Promise<string> {
  const total = file.size;
  let offset = 0;
  onProgress?.(0, total);
  while (true) {
    const end = Math.min(offset + CHUNK, total);
    let res: Response | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        res = await fetch(session, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': mime, 'Content-Range': total ? `bytes ${offset}-${end - 1}/${total}` : 'bytes */0' },
          body: file.slice(offset, end),
        });
        if (res.status < 500) break;
      } catch { res = null; }
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
    if (!res) throw new DriveError('drive_failed', 'network');
    if (res.status === 200 || res.status === 201) {
      onProgress?.(total, total);
      return ((await res.json()) as { id: string }).id;
    }
    if (res.status === 308) {
      // Drive says how much it has; without that header, assume the whole piece arrived.
      const range = res.headers.get('Range');
      offset = range ? Number(range.split('-')[1]) + 1 : end;
      onProgress?.(offset, total);
      continue;
    }
    const text = await res.text().catch(() => '');
    throw new DriveError(res.status === 401 || res.status === 403 ? 'drive_denied' : 'drive_failed', `${res.status} ${text.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
}
