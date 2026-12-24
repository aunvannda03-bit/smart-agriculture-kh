import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';

export const inputCls = 'h-12 w-full rounded-2xl border border-line bg-white px-4 text-base placeholder:text-ink-faint focus:border-leaf-500 focus:outline-none disabled:bg-cream-100';

export function Field({ label, help, optional, children, id }: { label: string; help?: string; optional?: boolean; children: (id: string) => ReactNode; id?: string }) {
  const { t } = useI18n();
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div>
      <label htmlFor={fid} className="mb-1.5 block text-sm font-semibold text-ink-soft">
        {label} {optional && <span className="font-normal text-ink-faint">({t('onb.optional')})</span>}
      </label>
      {children(fid)}
      {help && <p className="mt-1 text-xs text-ink-muted">{help}</p>}
    </div>
  );
}

export function TextInput({ label, help, optional, ...rest }: { label: string; help?: string; optional?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return <Field label={label} help={help} optional={optional}>{(id) => <input id={id} className={inputCls} {...rest} />}</Field>;
}

/** Numeric text field: keeps the raw string so farmers can type "1." or "0,5" naturally. */
export function NumberInput({ label, help, optional, value, onChange, ...rest }: { label: string; help?: string; optional?: boolean; value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <Field label={label} help={help} optional={optional}>
      {(id) => <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} className={inputCls} {...rest} />}
    </Field>
  );
}
export const num = (s: string): number => (s.trim() === '' ? Number.NaN : Number(s));
export const numOrNull = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

export function SelectInput({ label, help, optional, options, ...rest }: { label: string; help?: string; optional?: boolean; options: { value: string; label: string }[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} help={help} optional={optional}>
      {(id) => (
        <select id={id} className={inputCls} {...rest}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Bottom sheet on phones, centred dialog on larger screens. Focus moves in on open and Escape closes. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Runs only when the sheet opens/closes — never on parent re-renders, so focus never jumps while typing.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  // A portal at the top of the page, above the bottom bar (a moving card around it cannot move it).
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-var(--sat)-1.5rem)] w-full max-w-lg animate-rise overflow-y-auto rounded-t-4xl bg-cream pb-safe shadow-lift sm:rounded-4xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-cream px-5 py-4">
          <h2 id="sheet-title" className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-cream-100"><X size={22} aria-hidden /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Saves a Blob as a file (used for CSV and JSON exports). */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
