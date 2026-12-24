// A small formatted-text editor for admins: bold, italic, underline, heading, lists and colours.
import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { Bold, Heading3, Italic, List, ListOrdered, Underline } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { TEXT_COLORS, sanitizeHtml } from '../../lib/richText';

export function RichTextEditor({ label, value, onChange }: { label: string; value: string; onChange: (html: string) => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  // The text is set once (and when another item is opened); typing is not re-rendered over.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (box.current && shown.current !== value) { box.current.innerHTML = sanitizeHtml(value); shown.current = value; }
  }, [value]);
  const emit = () => { const html = sanitizeHtml(box.current?.innerHTML ?? ''); shown.current = html; onChange(html); };
  const cmd = (name: string, arg?: string) => { box.current?.focus(); document.execCommand('styleWithCSS', false, 'false'); document.execCommand(name, false, arg); emit(); };
  const btn = 'flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100';
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink-soft">{label}</p>
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div role="toolbar" aria-label={label} className="flex flex-wrap items-center gap-0.5 border-b border-line bg-cream-100 p-1">
          <button type="button" className={btn} aria-label={t('rt.bold')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('bold')}><Bold size={18} aria-hidden /></button>
          <button type="button" className={btn} aria-label={t('rt.italic')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('italic')}><Italic size={18} aria-hidden /></button>
          <button type="button" className={btn} aria-label={t('rt.underline')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('underline')}><Underline size={18} aria-hidden /></button>
          <button type="button" className={btn} aria-label={t('rt.heading')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('formatBlock', 'h3')}><Heading3 size={18} aria-hidden /></button>
          <button type="button" className={btn} aria-label={t('rt.bullets')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertUnorderedList')}><List size={18} aria-hidden /></button>
          <button type="button" className={btn} aria-label={t('rt.numbers')} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertOrderedList')}><ListOrdered size={18} aria-hidden /></button>
          <span className="mx-1 h-6 w-px bg-line" aria-hidden />
          {TEXT_COLORS.map((c) => (
            <button key={c} type="button" aria-label={`${t('rt.color')} ${c}`} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('foreColor', c)} className="flex h-10 w-8 items-center justify-center">
              <span className="h-6 w-6 rounded-full ring-2 ring-white" style={{ background: c }} />
            </button>
          ))}
        </div>
        <div ref={box} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label={label} onInput={emit} onBlur={emit}
          className={clsx('rich-text min-h-[180px] px-4 py-3 text-base outline-none')} />
      </div>
    </div>
  );
}

/** Shows admin-formatted text (cleaned again before it is shown). */
export function RichText({ html, className }: { html: string; className?: string }) {
  // eslint-disable-next-line react/no-danger
  return <div className={clsx('rich-text', className)} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}
