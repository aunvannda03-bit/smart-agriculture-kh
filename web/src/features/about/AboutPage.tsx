// About the app and its creator — the same card as the owner's other apps (Digital Care).
import { Mail, Phone, Send, Sprout } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Card } from '../../components/ui/primitives';
import { useI18n } from '../../i18n/I18nProvider';

export const OWNER = {
  name: 'AUN Vannda',
  email: 'aunvannda01@gmail.com',
  phone: '+855968471250',
  phoneDisplay: '(+855) 968 471 250',
  telegram: 'https://t.me/aunvannda',
  whatsapp: 'https://wa.me/855968471250',
};
const VERSION = import.meta.env.VITE_APP_VERSION || '1.0';

function ContactRow({ href, icon, grad, title, sub }: { href: string; icon: JSX.Element; grad: string; title: string; sub?: string }) {
  return (
    <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer noopener" className="flex items-center gap-4 rounded-2xl border border-line bg-cream/60 p-3 text-left hover:bg-cream">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${grad} text-white`}>{icon}</span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span>{sub && <span className="block text-xs text-ink-muted">{sub}</span>}</span>
    </a>
  );
}

export function AboutPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader back title={t('about.title')} />
      <Page className="space-y-4 pb-10 pt-5">
        <Card className="flex flex-col items-center gap-3 p-6 text-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-leaf-500 to-leaf-800 text-white shadow-lift"><Sprout size={40} aria-hidden /></span>
          <h2 className="text-2xl font-bold">{t('app.name')}</h2>
          <p className="text-ink-muted">{t('about.tagline')}</p>
          <p className="text-xs text-ink-faint">{t('about.version', { v: VERSION })}</p>
          <p className="mt-3 text-sm font-semibold text-ink-muted">{t('about.createdBy')}</p>
          <p className="text-3xl font-bold">{OWNER.name}</p>
          <span className="rounded-full bg-leaf-50 px-4 py-1.5 font-semibold text-leaf-700">{t('about.role')}</span>
          <p className="whitespace-pre-line text-sm text-ink-muted">{t('about.org')}</p>
          <div className="mt-2 w-full space-y-2">
            <ContactRow href={`mailto:${OWNER.email}`} icon={<Mail size={22} aria-hidden />} grad="from-sky-400 to-blue-600" title={OWNER.email} />
            <ContactRow href={`tel:${OWNER.phone}`} icon={<Phone size={22} aria-hidden />} grad="from-emerald-400 to-emerald-600" title={OWNER.phoneDisplay} sub="Telegram / WhatsApp" />
            <div className="grid grid-cols-2 gap-2">
              <a href={OWNER.telegram} target="_blank" rel="noreferrer noopener" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-400 to-blue-600 font-bold text-white"><Send size={18} aria-hidden />Telegram</a>
              <a href={OWNER.whatsapp} target="_blank" rel="noreferrer noopener" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-emerald-600 font-bold text-white"><Phone size={18} aria-hidden />WhatsApp</a>
            </div>
          </div>
        </Card>
        <Card className="border-harvest-100 bg-harvest-50 p-4">
          <p className="font-bold">{t('about.importantTitle')}</p>
          <p className="mt-1 text-sm text-ink-soft">{t('about.important')}</p>
        </Card>
        <Card className="p-4">
          <p className="font-bold">{t('about.sourcesTitle')}</p>
          <p className="mt-1 whitespace-pre-line text-sm text-ink-soft">{t('about.sources')}</p>
          <p className="mt-2 text-xs text-ink-muted">Fonts: Kantumruy Pro (SIL OFL 1.1) · Icons: Lucide (ISC)</p>
        </Card>
      </Page>
    </>
  );
}
