import { useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { imageToDataUrl } from '../../lib/image';

/**
 * Photo field for admin forms: take a photo or choose one from the gallery. The picture is shrunk on the
 * phone before saving.
 */
export function PhotoPicker({ label, value, onChange, max = 640, quality = 0.75 }: { label: string; value: string | null; onChange: (v: string | null) => void; max?: number; quality?: number }) {
  const { t } = useI18n();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { onChange(await imageToDataUrl(f, max, quality)); } finally { setBusy(false); }
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink-soft">{label} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></p>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className="h-20 w-20 rounded-2xl object-cover" /> : <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-cream-100 text-ink-faint"><ImagePlus size={28} aria-hidden /></div>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => camera.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-leaf-50 px-3 text-sm font-semibold text-leaf-800"><Camera size={16} aria-hidden />{t('photo.camera')}</button>
          <button type="button" disabled={busy} onClick={() => gallery.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-leaf-50 px-3 text-sm font-semibold text-leaf-800"><ImagePlus size={16} aria-hidden />{t('photo.gallery')}</button>
          {value && <button type="button" onClick={() => onChange(null)} aria-label={t('scan.remove')} className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={16} aria-hidden /></button>}
        </div>
      </div>
    </div>
  );
}
