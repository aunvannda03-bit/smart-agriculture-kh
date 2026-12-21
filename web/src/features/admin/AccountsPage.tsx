// Accounts admins make: agricultural officers (with the province, district and commune they serve, to
// receive farmers' requests) and farmers. They sign in with a user name and password.
import { useMemo, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Eye, EyeOff, KeyRound, Landmark, Loader2, MapPin, Pencil, Plus, Search, Trash2, UserRound } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Segmented, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import { api, type Account } from '../../lib/api';
import { errorMessage } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { PROVINCES } from '../../data/provinces';
import { searchItems } from '../../shared/search';
import { Guard } from './AdminPages';

const pName = (code: string | null | undefined, lang: string) => { const p = PROVINCES.find((x) => x.code === code); return p ? (lang === 'km' ? p.km : p.en) : ''; };

export function AccountsPage() {
  const { t, lang } = useI18n();
  const list = useApi(() => api.accounts.list().then((r) => r.accounts), []);
  const [role, setRole] = useState<'all' | 'officer' | 'farmer'>('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((a) => role === 'all' || a.role === role);
    return searchItems(rows, q.trim(), (a) => `${a.displayName ?? ''} ${a.username ?? ''} ${a.phone ?? ''} ${pName(a.provinceCode, 'km')}`).map((x) => x.item);
  }, [list.data, role, q]);
  return (
    <Guard perm="users:manage">
      <PageHeader back title={t('acc.title')} subtitle={t('acc.subtitle')}
        actions={<Button size="icon" aria-label={t('acc.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button>} />
      <Page className="space-y-4 pb-10 pt-4">
        <Segmented label={t('acc.role')} value={role} onChange={(v) => setRole(v as typeof role)}
          options={[{ value: 'all', label: t('sp.all') }, { value: 'officer', label: t('acc.officers') }, { value: 'farmer', label: t('acc.farmers') }]} />
        <label className="relative block">
          <span className="sr-only">{t('acc.search')}</span>
          <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('acc.search')} className={clsx(inputCls, 'pl-11')} />
        </label>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data && shown.length === 0 && <Card><EmptyState icon={<UserRound size={28} />} title={q ? t('com.searchNone') : t('acc.empty')}
          action={!q ? <Button onClick={() => setEditing('new')}><Plus size={18} aria-hidden />{t('acc.add')}</Button> : undefined} /></Card>}
        <div className="space-y-3">
          {shown.map((a) => (
            <Card key={a.id} className="flex items-start gap-3 p-4">
              <span className={clsx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', a.role === 'officer' ? 'bg-leaf-100 text-leaf-800' : 'bg-harvest-50 text-harvest-700')}>
                {a.role === 'officer' ? <Landmark size={24} aria-hidden /> : <UserRound size={24} aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-1">
                  <Badge tone={a.role === 'officer' ? 'green' : 'amber'}>{t(a.role === 'officer' ? 'acc.officer' : 'acc.farmer')}</Badge>
                  {a.status !== 'active' && <Badge tone="red">{t('acc.closed')}</Badge>}
                </div>
                <p className="mt-1 font-bold">{a.displayName}</p>
                <p className="text-sm text-ink-muted"><KeyRound size={13} className="mr-1 inline" aria-hidden />{a.username}{a.phone ? ` · ${a.phone}` : ''}</p>
                {a.role === 'officer' && (a.officerProvinces.length > 0 || a.officerDistrict) && (
                  <p className="text-sm text-ink-soft"><MapPin size={13} className="mr-1 inline" aria-hidden />{[a.officerProvinces.map((p) => pName(p, lang)).join(', '), a.officerDistrict, a.officerCommune].filter(Boolean).join(' · ')}</p>
                )}
              </div>
              <div className="flex shrink-0 flex-col">
                <button type="button" aria-label={t('adm.edit')} onClick={() => setEditing(a)} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100"><Pencil size={18} aria-hidden /></button>
                <button type="button" aria-label={t('form.delete')} onClick={() => setDeleting(a)} className="flex h-10 w-10 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={18} aria-hidden /></button>
              </div>
            </Card>
          ))}
        </div>
      </Page>
      {editing && <AccountSheet a={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      <ConfirmDialog open={!!deleting} danger title={t('acc.deleteTitle')} body={t('acc.deleteBody', { n: deleting?.displayName ?? '' })} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.accounts.remove(id).catch(() => undefined); list.reload(); }} />
    </Guard>
  );
}

function AccountSheet({ a, onClose, onSaved }: { a: Account | null; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({
    role: a?.role ?? 'officer' as Account['role'], displayName: a?.displayName ?? '', username: a?.username ?? '', password: '', phone: a?.phone ?? '',
    province: a?.officerProvinces[0] ?? a?.provinceCode ?? '', district: a?.officerDistrict ?? '', commune: a?.officerCommune ?? '',
  });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const username = f.username.trim().toLowerCase();
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (f.displayName.trim().length < 2) { setMsg(t('acc.needName')); return; }
    if (!a && !/^[a-z0-9._-]{3,40}$/.test(username)) { setMsg(t('acc.badUsername')); return; }
    if (!a && f.password.length < 6) { setMsg(t('acc.badPassword')); return; }
    setBusy(true);
    const body = {
      displayName: f.displayName.trim(), role: f.role, phone: f.phone.trim() || null, provinceCode: f.province || null,
      officerProvinces: f.role === 'officer' && f.province ? [f.province] : [], officerDistrict: f.district.trim() || null, officerCommune: f.commune.trim() || null,
    };
    try {
      if (a) await api.accounts.update(a.id, body);
      else {
        const { firebaseCreateAccount } = await import('../../lib/firebase');
        const uid = await firebaseCreateAccount(username, f.password);
        await api.accounts.create({ ...body, uid, username });
      }
      onSaved();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={a ? t('acc.edit') : t('acc.add')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <Segmented label={t('acc.role')} value={f.role} onChange={(v) => setF({ ...f, role: v as Account['role'] })}
          options={[{ value: 'officer', label: t('acc.officer') }, { value: 'farmer', label: t('acc.farmer') }]} />
        <TextInput label={t('acc.name')} value={f.displayName} maxLength={80} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
        {a ? (
          <p className="rounded-xl bg-cream-100 px-3 py-2 text-sm"><KeyRound size={14} className="mr-1 inline" aria-hidden />{t('acc.username')}: <b>{a.username}</b></p>
        ) : (
          <>
            <TextInput label={t('acc.username')} value={f.username} autoCapitalize="none" autoComplete="off" placeholder="sok.takeo" onChange={(e) => setF({ ...f, username: e.target.value.replace(/\s/g, '').toLowerCase() })} />
            <div className="relative">
              <TextInput label={t('acc.password')} type={show ? 'text' : 'password'} value={f.password} autoComplete="new-password" onChange={(e) => setF({ ...f, password: e.target.value })} />
              <button type="button" aria-label={t(show ? 'acc.hidePw' : 'acc.showPw')} onClick={() => setShow(!show)} className="absolute bottom-1 right-1 flex h-11 w-11 items-center justify-center rounded-xl text-ink-soft">{show ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}</button>
            </div>
            <p className="text-xs text-ink-muted">{t('acc.shareNote')}</p>
          </>
        )}
        <TextInput label={t('adm.phone')} optional type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <SelectInput label={t(f.role === 'officer' ? 'acc.serveProvince' : 'onb.province')} optional value={f.province} onChange={(e) => setF({ ...f, province: e.target.value })}
          options={[{ value: '', label: '—' }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
        {f.role === 'officer' && (
          <div className="grid grid-cols-2 gap-3">
            <TextInput label={t('acc.district')} optional value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} />
            <TextInput label={t('acc.commune')} optional value={f.commune} onChange={(e) => setF({ ...f, commune: e.target.value })} />
          </div>
        )}
        {f.role === 'officer' && <p className="text-xs text-ink-muted">{t('acc.officerNote')}</p>}
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{a ? t('form.save') : t('acc.create')}</Button>
      </form>
    </Sheet>
  );
}
