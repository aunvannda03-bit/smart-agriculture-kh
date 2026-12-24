import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { useEffect, useRef, type ReactNode } from 'react';
import { AlertTriangle, Info, PlugZap, WifiOff } from 'lucide-react';
import { Button } from './primitives';
import { useI18n } from '../../i18n/I18nProvider';

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-leaf-50 text-leaf-600">{icon ?? <Info size={28} />}</div>
      <p className="text-lg font-bold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** A failed load. With the error, it says what went wrong instead of always blaming the internet. */
export function ErrorState({ onRetry, error }: { onRetry?: () => void; error?: unknown }) {
  const { t } = useI18n();
  const code = (error as { code?: string } | null)?.code;
  const known = code === 'forbidden' || code === 'index_needed' || code === 'app_check';
  return (
    <EmptyState
      icon={<WifiOff size={28} className="text-alert-500" />}
      title={t('state.errorTitle')}
      body={known ? t(`state.error.${code}` as 'state.error.forbidden') : t('state.errorBody')}
      action={onRetry && <Button variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>}
    />
  );
}

type NoticeTone = 'info' | 'warning' | 'danger' | 'integration';
const noticeStyles: Record<NoticeTone, { box: string; icon: ReactNode }> = {
  info: { box: 'bg-sky-50 border-sky-100 text-sky-700', icon: <Info size={20} /> },
  warning: { box: 'bg-harvest-50 border-harvest-100 text-harvest-700', icon: <AlertTriangle size={20} /> },
  danger: { box: 'bg-alert-50 border-alert-100 text-alert-700', icon: <AlertTriangle size={20} /> },
  integration: { box: 'bg-cream-100 border-cream-200 text-ink-soft', icon: <PlugZap size={20} /> },
};

/** Inline notice. Use `integration` tone for features waiting on credentials or official data. */
export function Notice({ tone = 'info', title, children, className }: { tone?: NoticeTone; title?: string; children: ReactNode; className?: string }) {
  const s = noticeStyles[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'note'} className={clsx('flex gap-3 rounded-2xl border p-4 text-sm', s.box, className)}>
      <span className="mt-0.5 shrink-0" aria-hidden>{s.icon}</span>
      <div className="min-w-0">
        {title && <p className="font-bold">{title}</p>}
        <div className={clsx(title && 'mt-0.5')}>{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open, title, body, confirmLabel, danger, onConfirm, onCancel,
}: { open: boolean; title: string; body: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  // Rendered at the top of the page (a portal), so a moving card around it cannot push it off screen,
  // and above the bottom bar.
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/40 p-4 pb-[max(1rem,var(--sab))]" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        className="w-full max-w-sm animate-rise rounded-3xl bg-white p-6 shadow-lift"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="text-xl font-bold">{title}</h2>
        <p id="confirm-body" className="mt-2 text-ink-muted">{body}</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Button ref={cancelRef} variant="secondary" block className="min-w-0" onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} block className="min-w-0" onClick={onConfirm}>{confirmLabel ?? t('common.confirm')}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
