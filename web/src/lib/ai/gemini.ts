// Gemini through Firebase AI Logic (Gemini Developer API), as in the Digital Care app: no API key in the
// app — requests go through the Firebase project and its per-user limits. Models are tried in order when
// one is busy, rate-limited or unavailable.
import { firebaseApp } from '../firebase';

export interface AiTurn { role: 'user' | 'model'; text: string }
export interface AiImage { mimeType: 'image/jpeg' | 'application/pdf'; base64: string }

export class AiError extends Error {
  /** `detail`: what the service actually said, shown small under the message so problems can be reported. */
  constructor(public code: 'app_check' | 'ai_not_enabled' | 'ai_key_blocked' | 'ai_busy' | 'ai_blocked' | 'network_error' | 'ai_failed', public detail?: string) { super(code); }
}

/** The useful part of an SDK error: the server's message without the long request URL. */
export function aiErrorDetail(err: unknown): string | undefined {
  const m = (err as Error)?.message;
  if (typeof m !== 'string' || !m) return undefined;
  return m.replace(/Error fetching from https?:\/\/\S+:\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 240);
}

export function classifyAiError(err: unknown): AiError['code'] {
  const text = `${(err as { code?: string })?.code ?? ''} ${(err as Error)?.message ?? ''}`.toLowerCase();
  // The order matters: a disabled API or a key restriction also mentions the request headers.
  if (/api_key_service_blocked|api key not valid|api_key_invalid|requests from this android client|requests to this api .* are blocked|referer|api_key_android_app_blocked/.test(text)) return 'ai_key_blocked';
  if (/api-not-enabled|has not been used|service_disabled|is disabled|firebasevertexai\.googleapis\.com.*(enable|disabled)/.test(text)) return 'ai_not_enabled';
  if (/app check token|firebase app check|appcheck token|x-firebase-appcheck.*(invalid|missing)/.test(text)) return 'app_check';
  // Busy or slow (503, deadline): try again — not "AI is not enabled".
  if (/429|resource_exhausted|quota|overloaded|503|unavailable|deadline|timed? ?out|500|internal/.test(text)) return 'ai_busy';
  if (/api-not-enabled|not been used|is disabled|permission_denied|403/.test(text)) return 'ai_not_enabled';
  if (/safety|blocked|prohibited/.test(text)) return 'ai_blocked';
  if (/network|fetch|failed to fetch|offline|timeout/.test(text)) return 'network_error';
  if (/not found|404|unsupported model/.test(text)) return 'ai_failed';
  return 'ai_failed';
}

export async function askGemini(models: string[], system: string, turns: AiTurn[], image?: AiImage | null): Promise<string> {
  const [{ getAI, getGenerativeModel, GoogleAIBackend }, app] = await Promise.all([import('firebase/ai'), firebaseApp()]);
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const contents = turns.map((t, i) => ({
    role: t.role,
    parts: [
      ...(image && i === turns.length - 1 ? [{ inlineData: { mimeType: image.mimeType, data: image.base64 } }] : []),
      { text: t.text },
    ],
  }));
  let last: AiError['code'] = 'ai_failed';
  let lastDetail: string | undefined;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const m = getGenerativeModel(ai, { model, systemInstruction: system, generationConfig: { temperature: 0.4, maxOutputTokens: 2048 } });
        const r = await m.generateContent({ contents });
        const text = r.response.text().trim();
        if (!text) throw new Error('empty response');
        return text;
      } catch (err) {
        last = classifyAiError(err);
        lastDetail = aiErrorDetail(err);
        if (last === 'app_check' || last === 'ai_not_enabled' || last === 'ai_key_blocked' || last === 'ai_blocked' || last === 'network_error') throw new AiError(last, lastDetail);
        if (last !== 'ai_busy') break; // e.g. model not found: try the next model
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw new AiError(last, lastDetail);
}

/** Writes down what was said in a short voice recording (Khmer or English), for the question box. */
export async function transcribeAudio(models: string[], audio: Blob, lang: 'km' | 'en'): Promise<string> {
  const bytes = new Uint8Array(await audio.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const [{ getAI, getGenerativeModel, GoogleAIBackend }, app] = await Promise.all([import('firebase/ai'), firebaseApp()]);
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const prompt = lang === 'km'
    ? 'សរសេរពាក្យដែលបាននិយាយក្នុងសម្លេងនេះ ជាអក្សរខ្មែរ ឱ្យបានត្រឹមត្រូវ។ សរសេរតែពាក្យដែលបាននិយាយប៉ុណ្ណោះ គ្មានការពន្យល់។ បើគ្មានពាក្យ សរសេរទទេ។'
    : 'Write down exactly what is said in this recording. Only the words, no explanation. If nothing is said, return nothing.';
  let last: AiError['code'] = 'ai_failed';
  for (const model of models) {
    try {
      const m = getGenerativeModel(ai, { model, generationConfig: { temperature: 0, maxOutputTokens: 512 } });
      const r = await m.generateContent({ contents: [{ role: 'user', parts: [{ inlineData: { mimeType: (audio.type || 'audio/webm').split(';')[0], data: btoa(bin) } }, { text: prompt }] }] });
      return r.response.text().trim().replace(/^["“]|["”]$/g, '');
    } catch (err) {
      last = classifyAiError(err);
      if (last !== 'ai_busy' && last !== 'ai_failed') throw new AiError(last, aiErrorDetail(err));
    }
  }
  throw new AiError(last);
}

/** Largest PDF sent to the AI (inline requests must stay under about 20 MB once encoded). */
export const MAX_AI_PDF_BYTES = 15 * 1024 * 1024;

const isPdf = (f: Blob) => f.type === 'application/pdf' || ('name' in f && /\.pdf$/i.test((f as File).name));

/** A file for the AI: PDFs go as they are; photos are shrunk (see below). */
export async function fileForAi(file: Blob): Promise<AiImage> {
  if (!isPdf(file)) return photoForAi(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mimeType: 'application/pdf', base64: btoa(bin) };
}

/** Shrinks a photo to at most 1024 px and JPEG, so it uploads quickly on a rural connection. */
export async function photoForAi(file: Blob, max = 1024): Promise<AiImage> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  return { mimeType: 'image/jpeg', base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

/**
 * Copies out the text of a document (a PDF, or photos of its pages) with the AI — used by admins so
 * the assistant can answer from Khmer and scanned PDFs, whose text PDF.js cannot read well.
 */
export async function readDocumentText(models: string[], parts: AiImage[]): Promise<string> {
  const [{ getAI, getGenerativeModel, GoogleAIBackend }, app] = await Promise.all([import('firebase/ai'), firebaseApp()]);
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const prompt = 'Copy out all the text of this document exactly as written, in its own language (Khmer or English). '
    + 'Keep headings, numbered steps and lists; write each table row on one line with " | " between cells. '
    + 'Write plain text only: no commentary, no translation, no summary.';
  let last: AiError['code'] = 'ai_failed';
  let detail: string | undefined;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const m = getGenerativeModel(ai, { model, generationConfig: { temperature: 0, maxOutputTokens: 32_768 } });
        const r = await m.generateContent({ contents: [{ role: 'user', parts: [...parts.map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.base64 } })), { text: prompt }] }] });
        const text = r.response.text().trim();
        if (!text) throw new Error('empty response');
        return text;
      } catch (err) {
        last = classifyAiError(err); detail = aiErrorDetail(err);
        if (last !== 'ai_busy' && last !== 'ai_failed') throw new AiError(last, detail);
        if (last !== 'ai_busy') break;
        await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
      }
    }
  }
  throw new AiError(last, detail);
}

/** A short summary and keywords of a document, for the catalog the assistant searches first. */
export async function summarizeForIndex(models: string[], title: string, text: string): Promise<{ summary: string; keywords: string[] } | null> {
  const [{ getAI, getGenerativeModel, GoogleAIBackend }, app] = await Promise.all([import('firebase/ai'), firebaseApp()]);
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const prompt = `Document title: ${title}\n\nDocument text:\n${text.slice(0, 30_000)}\n\n`
    + 'Return JSON {"summary": string, "keywords": string[]}. summary: 4-6 sentences in Khmer saying what the document covers '
    + '(crops/animals, practices, diseases, numbers it gives). keywords: 20-35 search words, Khmer and English, including names of crops, '
    + 'animals, pests, diseases, inputs and methods in the text.';
  for (const model of models) {
    try {
      const m = getGenerativeModel(ai, { model, generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: 'application/json' } });
      const r = await m.generateContent(prompt);
      const j = JSON.parse(r.response.text()) as { summary?: unknown; keywords?: unknown };
      if (typeof j.summary === 'string' && Array.isArray(j.keywords)) return { summary: j.summary, keywords: j.keywords.filter((k): k is string => typeof k === 'string') };
    } catch { /* try the next model */ }
  }
  return null;
}
