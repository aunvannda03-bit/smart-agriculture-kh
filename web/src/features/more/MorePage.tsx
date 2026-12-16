import { Link } from 'react-router-dom';
import { GuestSignInCard } from '../account/GuestSignIn';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Card, DemoBadge, IconTile } from '../../components/ui/primitives';
import { useI18n } from '../../i18n/I18nProvider';
import { HOME_ROUTES, MODULES, type AppModule } from '../../data/modules';
import type { MessageKey } from '../../i18n/km';
import { useAuth } from '../../lib/auth';

function StatusBadge({ m }: { m: AppModule }) {
  const { t } = useI18n();
  if (m.status === 'demo') return <DemoBadge />;
  if (m.status === 'sample') return <DemoBadge kind="sample" />;
  if (m.status === 'planned') return <Badge tone="gray">{t('common.comingPhase', { n: m.phase ?? 0 })}</Badge>;
  return null; // working modules need no label
}

const GROUPS: { id: AppModule['group']; key: MessageKey }[] = [
  { id: 'farming', key: 'more.groupFarming' },
  { id: 'knowledge', key: 'more.groupKnowledge' },
  { id: 'account', key: 'more.groupAccount' },
];

export function MorePage() {
  const { t } = useI18n();
  const auth = useAuth();
  const visible = MODULES.filter((m) => (!m.permission || auth.can(m.permission)) && !HOME_ROUTES.includes(m.route));
  return (
    <>
      <PageHeader title={t('more.title')} />
      <Page wide className="space-y-8 pt-5">
        <GuestSignInCard />
        {GROUPS.filter((g) => visible.some((m) => m.group === g.id)).map((g) => (
          <section key={g.id} aria-labelledby={`g-${g.id}`}>
            <h2 id={`g-${g.id}`} className="mb-3 text-lg font-bold">{t(g.key)}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.filter((m) => m.group === g.id).map((m) => {
                const Icon = m.icon;
                return (
                  <Link key={m.id} to={m.route} className="group">
                    <Card className={`flex h-full items-start gap-4 p-4 transition-shadow group-hover:shadow-lift ${m.status === 'planned' ? 'bg-white/70' : ''}`}>
                      <IconTile tone={m.tone}><Icon size={24} /></IconTile>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold leading-snug">{t(m.titleKey)}</p>
                        <p className="mt-0.5 line-clamp-2 text-sm text-ink-muted">{t(m.descKey)}</p>
                        <div className="mt-2"><StatusBadge m={m} /></div>
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </Page>
    </>
  );
}
