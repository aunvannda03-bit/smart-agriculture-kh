// News, tips and warnings from staff (weather, floods, pests, markets…), for the farmer's province.
import { AlertTriangle, BellRing, CloudRain, ExternalLink, Info, Lightbulb, Siren } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Card, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type FarmAlert } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { useTextToSpeech } from '../../lib/speech';

const STYLE: Record<FarmAlert['severity'], string> = {
  danger: 'border-alert-100 bg-alert-50',
  warning: 'border-harvest-100 bg-harvest-50',
  info: '',
};
const ICON: Record<FarmAlert['severity'], JSX.Element> = {
  danger: <Siren size={20} className="text-alert-500" aria-hidden />,
  warning: <AlertTriangle size={20} className="text-harvest-500" aria-hidden />,
  info: <Info size={20} className="text-leaf-600" aria-hidden />,
};
const KIND_ICON: Partial<Record<FarmAlert['kind'], JSX.Element>> = { weather: <CloudRain size={14} aria-hidden />, flood: <CloudRain size={14} aria-hidden />, tip: <Lightbulb size={14} aria-hidden /> };

export function AlertCard({ a, clamp }: { a: FarmAlert; clamp?: boolean }) {
  const { t, lang } = useI18n();
  const tts = useTextToSpeech(lang);
  return (
    <Card className={clsx('space-y-2 p-4', STYLE[a.severity])}>
      <div className="flex items-center gap-2">
        {ICON[a.severity]}
        <Badge tone={a.severity === 'danger' ? 'red' : a.severity === 'warning' ? 'amber' : 'green'}>{KIND_ICON[a.kind]}{t(`alert.kind.${a.kind}` as MessageKey)}</Badge>
        <span className="ml-auto text-xs text-ink-muted">{formatLongDate(new Date(a.createdAt), lang)}</span>
      </div>
      <p className="font-bold leading-snug">{a.title}</p>
      <p className={clsx('whitespace-pre-line text-sm text-ink-soft', clamp && 'line-clamp-4')}>{a.body}</p>
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
        {a.validUntil && <span>{t('alert.until', { d: formatLongDate(new Date(`${a.validUntil}T00:00:00`), lang) })}</span>}
        {a.source && <span>{t('adm.source')}: {a.source}</span>}
        {a.sourceUrl && <a href={a.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-leaf-700"><ExternalLink size={14} aria-hidden />{t('lib.openSource')}</a>}
        {tts.available && (
          <button type="button" onClick={() => tts.speak(a.id, `${a.title}. ${a.body}`)} className="font-semibold text-leaf-700">{tts.speakingId === a.id ? t('common.stop') : t('common.listen')}</button>
        )}
      </div>
    </Card>
  );
}

export function useAlerts() {
  const live = useAuth().status === 'signedIn';
  return useApi(() => api.alerts.list().then((r) => r.alerts), [], live);
}

export function AlertsPage() {
  const { t } = useI18n();
  const list = useAlerts();
  return (
    <>
      <PageHeader back title={t('home.tips')} subtitle={t('alert.subtitle')} />
      <Page className="space-y-3 pt-5">
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState icon={<BellRing size={28} />} title={t('alert.none')} body={t('alert.noneSub')} /></Card>}
        {list.data?.map((a) => <AlertCard key={a.id} a={a} />)}
      </Page>
    </>
  );
}
