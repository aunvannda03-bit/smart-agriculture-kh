// Gemini through Firebase AI Logic (Gemini Developer API), as in the Digital Care app: no API key in the
// app — requests go through the Firebase project and its per-user limits. Models are tried in order when
// one is busy, rate-limited or unavailable.
import { firebaseApp } from '../firebase';

export interface AiTurn { role: 'user' | 'model'; text: string }
export interface AiImage { mimeType: 'image/jpeg'; base64: string }

export class AiError extends Error {
  constructor(public code: 'app_check' | 'ai_not_enabled' | 'ai_busy' | 'ai_blocked' | 'network_error' | 'ai_failed') { super(code); }
}

export function classifyAiError(err: unknown): AiError['code'] {
  const text = `${(err as { code?: string })?.code ?? ''} ${(err as Error)?.message ?? ''}`.toLowerCase();
  if (/app-check|appcheck|app check/.test(text)) return 'app_check';
  if (/api-not-enabled|not been used|is disabled|permission_denied|403|firebasevertexai\.googleapis|firebaseml/.test(text)) return 'ai_not_enabled';
  if (/429|resource_exhausted|quota|overloaded|503|unavailable|500|internal/.test(text)) return 'ai_busy';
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
        if (last === 'app_check' || last === 'ai_not_enabled' || last === 'ai_blocked' || last === 'network_error') throw new AiError(last);
        if (last !== 'ai_busy') break; // e.g. model not found: try the next model
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw new AiError(last);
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
