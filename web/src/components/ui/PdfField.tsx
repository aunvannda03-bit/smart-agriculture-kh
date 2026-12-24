import { useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, FileUp, ImageDown, Loader2 } from 'lucide-react';
import { PhotoPicker } from './PhotoPicker';
import { useI18n } from '../../i18n/I18nProvider';
import { errorMessage } from '../../lib/auth';
import { webConfig } from '../../lib/firebase';
import { TextInput } from './form';

const DRIVE_API_PAGE = `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${encodeURIComponent(webConfig.projectId)}`;

/** PDF for admin forms: upload to the admin's Google Drive (link filled in automatically) or paste a link. */
export function PdfField({ value, onChange, onFile }: { value: string; onChange: (v: string) => void; onFile?: (file: File) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const { t, n, lang } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; enableLink?: boolean } | null>(null);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg(null); setProgress(null);
    try {
      const { uploadPdfToDrive } = await import('../../lib/drive');
      onChange(await uploadPdfToDrive(f, (sent, total) => setProgress(total ? Math.round((sent / total) * 100) : 0)));
      onFile?.(f);
      setMsg({ ok: true, text: t('pdf.uploaded', { name: f.name }) });
    } catch (e) {
      if ((e as { code?: string }).code !== 'firebase_cancelled') {
        const { code, detail } = e as { code?: string; detail?: string };
        // The raw Google response is only useful for unexpected failures; known ones get a plain message.
        const showDetail = detail && code === 'drive_failed';
        setMsg({ ok: false, text: errorMessage(lang, e) + (showDetail ? ` (${detail.slice(0, 160)})` : ''), enableLink: code === 'drive_api_disabled' });
      }
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
      <p className="text-sm font-semibold text-ink-soft">{t('pdf.title')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></p>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 font-semibold text-white disabled:opacity-60">
        {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <FileUp size={18} aria-hidden />}{busy ? `${t('pdf.uploading')}${progress != null ? ` ${n(progress)}%` : ''}` : t('pdf.upload')}
      </button>
      {busy && progress != null && <div className="h-2 overflow-hidden rounded-full bg-cream-200" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-leaf-600 transition-all" style={{ width: `${progress}%` }} /></div>}
      <p className="text-xs text-ink-muted">{t('pdf.uploadHelp')}</p>
      <TextInput label={t('pdf.orLink')} type="url" inputMode="url" placeholder="https://drive.google.com/…" value={value} onChange={(e) => onChange(e.target.value)} />
      {value && /^https:\/\//.test(value) && <a href={value} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-sm font-semibold text-leaf-700"><ExternalLink size={14} aria-hidden />{t('lib.openPdf')}</a>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'flex items-center gap-1 text-sm font-semibold text-leaf-700' : 'rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700'}>{msg.ok && <CheckCircle2 size={16} aria-hidden />}{msg.text}</p>}
      {msg?.enableLink && <a href={DRIVE_API_PAGE} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-leaf-700"><ExternalLink size={14} aria-hidden />{t('pdf.enableApi')}</a>}
    </div>
  );
}

/**
 * Cover image for a document card: made from page 1 of the PDF (automatically after an upload, or on
 * request from a pasted link), or a picture the admin chooses.
 */
export function CoverField({ value, onChange, pdfUrl }: { value: string | null; onChange: (v: string | null) => void; pdfUrl: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const make = async () => {
    setBusy(true); setFailed(false);
    try {
      const { fetchPdfBytes, pdfThumbnail } = await import('../../lib/pdf');
      onChange(await pdfThumbnail(await fetchPdfBytes(pdfUrl.trim())));
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
      <PhotoPicker label={t('pdf.cover')} value={value} onChange={onChange} max={480} />
      <p className="text-xs text-ink-muted">{t('pdf.coverHelp')}</p>
      {/^https:\/\//.test(pdfUrl.trim()) && (
        <button type="button" disabled={busy} onClick={make} className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-leaf-700 disabled:opacity-60">
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <ImageDown size={16} aria-hidden />}{busy ? t('pdf.makingCover') : t('pdf.makeCover')}
        </button>
      )}
      {failed && <p role="alert" className="text-sm font-semibold text-alert-700">{t('pdf.coverFailed')}</p>}
    </div>
  );
}
