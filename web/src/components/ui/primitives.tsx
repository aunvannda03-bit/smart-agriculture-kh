import clsx from 'clsx';
import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, FlaskConical } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';

/* ---------- Button ---------- */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light';
type ButtonSize = 'md' | 'lg' | 'icon';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-leaf-700 text-white hover:bg-leaf-800 active:bg-leaf-900 shadow-sm',
  secondary: 'bg-leaf-50 text-leaf-800 hover:bg-leaf-100 border border-leaf-200',
  ghost: 'text-ink-soft hover:bg-cream-100',
  danger: 'bg-alert-500 text-white hover:bg-alert-700',
  light: 'bg-white/15 text-white hover:bg-white/25 backdrop-blur',
};
const buttonSizes: Record<ButtonSize, string> = {
  md: 'h-12 px-5 text-base gap-2 rounded-2xl',
  lg: 'h-14 px-6 text-lg gap-2.5 rounded-2xl',
  icon: 'h-12 w-12 rounded-2xl',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', block, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        buttonVariants[variant],
        buttonSizes[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  );
});

/* ---------- Card ---------- */
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  // Apply the default white background only when the caller sets none: two bg-* utilities would be
  // resolved by stylesheet order, not by intent (this once hid white text on a coloured card).
  const hasBg = /(^|\s)bg-/.test(className ?? '');
  return <div className={clsx('rounded-3xl border border-line shadow-card', !hasBg && 'bg-white', className)} {...rest} />;
}

/* ---------- Badge ---------- */
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'brown';
const toneClasses: Record<Tone, string> = {
  green: 'bg-leaf-100 text-leaf-800',
  amber: 'bg-harvest-100 text-harvest-700',
  red: 'bg-alert-100 text-alert-700',
  blue: 'bg-sky-100 text-sky-700',
  gray: 'bg-cream-100 text-ink-muted',
  brown: 'bg-soil-50 text-soil-500',
};

export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', toneClasses[tone], className)}>
      {children}
    </span>
  );
}

/** Clearly marks example content. Use on every block that shows demo or sample data. */
export function DemoBadge({ kind = 'demo', className }: { kind?: 'demo' | 'sample'; className?: string }) {
  const { t } = useI18n();
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-harvest-500 bg-harvest-50 px-2 py-0.5 text-xs font-semibold text-harvest-700',
        className,
      )}
    >
      <FlaskConical size={12} aria-hidden />
      {t(kind === 'demo' ? 'common.demo' : 'common.sample')}
    </span>
  );
}

/* ---------- IconTile ---------- */
const tileTones: Record<Tone, string> = {
  green: 'bg-leaf-100 text-leaf-700',
  amber: 'bg-harvest-100 text-harvest-700',
  red: 'bg-alert-100 text-alert-500',
  blue: 'bg-sky-100 text-sky-500',
  gray: 'bg-cream-100 text-ink-soft',
  brown: 'bg-soil-50 text-soil-500',
};
export function IconTile({ tone = 'green', children, size = 'md', className }: { tone?: Tone; children: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-flex shrink-0 items-center justify-center',
        size === 'sm' && 'h-10 w-10 rounded-xl',
        size === 'md' && 'h-12 w-12 rounded-2xl',
        size === 'lg' && 'h-14 w-14 rounded-2xl',
        tileTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ---------- SectionHeader ---------- */
export function SectionHeader({ title, action, to, extra, id }: { title: string; action?: string; to?: string; extra?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <h2 id={id} className="truncate text-lg font-bold text-ink">{title}</h2>
        {extra}
      </div>
      {action && to && (
        <Link to={to} className="inline-flex min-h-[44px] shrink-0 items-center gap-0.5 rounded-xl px-2 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">
          {action}
          <ChevronRight size={16} aria-hidden />
        </Link>
      )}
    </div>
  );
}

/* ---------- ProgressBar ---------- */
export function ProgressBar({ value, tone = 'green', label }: { value: number; tone?: 'green' | 'amber' | 'blue'; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-cream-100">
      <div
        className={clsx('h-full rounded-full transition-[width] duration-500', tone === 'green' && 'bg-leaf-500', tone === 'amber' && 'bg-harvest-500', tone === 'blue' && 'bg-sky-500')}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/* ---------- Toggle ---------- */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors', checked ? 'bg-leaf-600' : 'bg-ink-faint/50')}
    >
      <span className={clsx('inline-block h-6 w-6 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-7' : 'translate-x-1')} />
    </button>
  );
}

/* ---------- Segmented control ---------- */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-2xl bg-cream-100 p-1 scrollbar-none">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'min-h-[44px] flex-1 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-colors',
            value === o.value ? 'bg-white text-leaf-800 shadow-sm' : 'text-ink-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Chip (selectable) ---------- */
export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={clsx(
        'min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors',
        selected ? 'border-leaf-600 bg-leaf-600 text-white' : 'border-line bg-white text-ink-soft hover:border-leaf-300',
      )}
    >
      {children}
    </button>
  );
}

/* ---------- Skeleton ---------- */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('relative overflow-hidden rounded-xl bg-cream-100 before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-gradient-to-r before:from-transparent before:via-white/70 before:to-transparent', className)} />;
}

/* ---------- ListRow (tappable) ---------- */
export function ListRow({ to, icon, title, subtitle, trailing, onClick }: { to?: string; icon?: ReactNode; title: string; subtitle?: string; trailing?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{title}</span>
        {subtitle && <span className="block text-sm text-ink-muted">{subtitle}</span>}
      </span>
      {trailing ?? <ChevronRight size={20} className="shrink-0 text-ink-faint" aria-hidden />}
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-cream min-h-[64px]';
  if (to) return <Link to={to} className={cls}>{inner}</Link>;
  return <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}
