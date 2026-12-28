import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleCheck, Download, LogIn, LogOut, MapPin, ShieldCheck, Sparkles, Trash2, UserRound } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Toggle } from '../../components/ui/primitives';
import { Notice } from '../../components/ui/states';
import { TextInput } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, cloudMode } from '../../lib/api';
import { GuestSignInCard } from './GuestSignIn';
import { errorMessage, useAuth } from '../../lib/auth';
import { useAppState } from '../../lib/AppState';
import { formatLongDate, toKhmerDigits } from '../../lib/format';
import { prettyPhone } from './WelcomePage';
import { forgetWeather } from '../weather/weather';

export function PrivacyPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const { aiConsent, setAiConsent } = useAppState();
  const navigate = useNavigate();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmPhone, setConfirmPhone] = useState('');
  const [busy, setBusy] = useState(false);

  if (auth.status !== 'signedIn' || !auth.me) {
    return (
      <>
        <PageHeader back title={t('privacy.title')} />
        <Page className="space-y-4 pt-5">
          <Notice tone="info">{apiEnabled ? t('privacy.demoNote') : t('privacy.offlineNote')}</Notice>
          {apiEnabled && <Button block size="lg" onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={20} aria-hidden />{t('privacy.signIn')}</Button>}
        </Page>
      </>
    );
  }

  const { me } = auth;
  const identity = me.user.phone
    ? (lang === 'km' ? toKhmerDigits(prettyPhone(me.user.phone)) : prettyPhone(me.user.phone))
    : me.user.email ?? (cloudMode ? t('privacy.guest') : 'Google');
  // A Firebase guest account: no phone, no email yet.
  const guest = cloudMode && !me.user.phone && !me.user.email;
  const confirmsByEmail = !me.user.phone && !guest;
  const terms = me.consents.terms_privacy;
  const location = !!me.consents.location?.granted;

  const setLocation = async (v: boolean) => {
    setError(null);
    try {
      const r = await api.setConsent('location', v);
      forgetWeather();
      auth.setMe({ ...me, consents: r.consents, profile: me.profile && !v ? { ...me.profile, latitude: null, longitude: null } : me.profile });
    } catch (err) { setError(errorMessage(lang, err)); }
  };

  const download = async () => {
    setError(null);
    try {
      const blob = await api.exportData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smart-agriculture-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMsg(t('privacy.exported'));
    } catch (err) { setError(errorMessage(lang, err)); }
  };

  const deleteAccount = async () => {
    setBusy(true); setError(null);
    try {
      await api.deleteAccount(confirmPhone);
      await auth.signOut();
      navigate('/welcome', { replace: true });
    } catch (err) {
      setError(errorMessage(lang, err));
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader back title={t('privacy.title')} />
      <Page className="space-y-5 pt-5">
        <section aria-labelledby="acc-title">
          <h2 id="acc-title" className="mb-3 text-lg font-bold">{t('privacy.account')}</h2>
          <Card className="flex items-center gap-4 p-4">
            <IconTile tone="green"><UserRound size={24} /></IconTile>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{me.user.displayName}</p>
              <p className="text-sm text-ink-muted">{t('privacy.signedInAs', { phone: identity })}</p>
              <Badge tone="green" className="mt-1">{t(`role.${me.user.role}` as MessageKey)}</Badge>
            </div>
            <Button variant="secondary" aria-label={t('privacy.signOut')} onClick={async () => { await auth.signOut(); navigate('/welcome', { replace: true }); }}>
              <LogOut size={18} aria-hidden /><span className="hidden sm:inline">{t('privacy.signOut')}</span>
            </Button>
          </Card>
          {guest && <div className="mt-3"><GuestSignInCard /></div>}
          {auth.me.user.email?.endsWith('@accounts.smartagri.app') && <ChangePassword />}
        </section>

        <section aria-labelledby="consent-title">
          <h2 id="consent-title" className="mb-3 text-lg font-bold">{t('privacy.consents')}</h2>
          <Card className="divide-y divide-line">
            <div className="flex items-center gap-4 p-4">
              <IconTile tone="green" size="sm"><ShieldCheck size={20} /></IconTile>
              <div className="flex-1">
                <p className="font-semibold">{t('privacy.terms')}</p>
                {terms && <p className="text-sm text-ink-muted">{t('privacy.accepted')} · {formatLongDate(new Date(terms.at), lang)}</p>}
              </div>
              <CircleCheck size={24} className="text-leaf-600" aria-label={t('privacy.accepted')} />
            </div>
            <div className="flex items-center gap-4 p-4">
              <IconTile tone="green" size="sm"><Sparkles size={20} /></IconTile>
              <div className="flex-1">
                <p className="font-semibold">{t('farm.consent')}</p>
                <p className="text-sm text-ink-muted">{aiConsent ? t('farm.consentOn') : t('farm.consentOff')}</p>
              </div>
              <Toggle checked={aiConsent} onChange={setAiConsent} label={t('farm.consent')} />
            </div>
            <div className="flex items-center gap-4 p-4">
              <IconTile tone="blue" size="sm"><MapPin size={20} /></IconTile>
              <div className="flex-1">
                <p className="font-semibold">{t('privacy.location')}</p>
                <p className="text-sm text-ink-muted">{t('privacy.locationHelp')}</p>
              </div>
              <Toggle checked={location} onChange={setLocation} label={t('privacy.location')} />
            </div>
          </Card>
        </section>

        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="font-semibold">{t('privacy.export')}</p>
            <p className="text-sm text-ink-muted">{t('privacy.exportHelp')}</p>
          </div>
          <Button variant="secondary" onClick={download}><Download size={18} aria-hidden />{t('privacy.export')}</Button>
        </Card>
        {msg && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-leaf-700"><CircleCheck size={18} aria-hidden />{msg}</p>}

        <Card className="border-alert-100 p-4">
          <p className="font-semibold text-alert-700">{t('privacy.delete')}</p>
          <p className="text-sm text-ink-muted">{t('privacy.deleteHelp')}</p>
          {!deleting ? (
            <Button variant="ghost" className="mt-3 text-alert-500 hover:bg-alert-50" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden />{t('privacy.delete')}</Button>
          ) : (
            <div className="mt-4 space-y-3 rounded-2xl bg-alert-50 p-4" role="group" aria-labelledby="del-title">
              <p id="del-title" className="font-bold text-alert-700">{t('privacy.deleteConfirmTitle')}</p>
              <p className="text-sm text-alert-700">{guest ? t('privacy.deleteConfirmGuest') : confirmsByEmail ? t('privacy.deleteConfirmEmail') : t('privacy.deleteConfirmBody')}</p>
              <label htmlFor="confirm-phone" className="sr-only">{confirmsByEmail ? 'Email' : t('auth.phoneLabel')}</label>
              <input id="confirm-phone" type={guest ? 'text' : confirmsByEmail ? 'email' : 'tel'} inputMode={guest ? 'text' : confirmsByEmail ? 'email' : 'tel'} autoCapitalize="none" value={confirmPhone} onChange={(e) => setConfirmPhone(e.target.value)} placeholder={guest ? (lang === 'km' ? 'លុប' : 'DELETE') : confirmsByEmail ? 'name@gmail.com' : '012 345 678'} className="h-12 w-full rounded-2xl border border-alert-100 bg-white px-4 text-base focus:border-alert-500 focus:outline-none" />
              <div className="flex gap-2">
                <Button variant="secondary" block onClick={() => { setDeleting(false); setConfirmPhone(''); }}>{t('common.cancel')}</Button>
                <Button variant="danger" block disabled={busy || (guest ? confirmPhone.trim().length < 3 : confirmsByEmail ? !confirmPhone.includes('@') : confirmPhone.replace(/\D/g, '').length < 8)} onClick={deleteAccount}>{t('privacy.delete')}</Button>
              </div>
            </div>
          )}
        </Card>
        {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
      </Page>
    </>
  );
}

/** Accounts made by an admin (user name + password): the person sets their own password. */
function ChangePassword() {
  const { t, lang } = useI18n();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const { firebaseChangePassword } = await import('../../lib/firebase');
      await firebaseChangePassword(cur, next);
      setCur(''); setNext(''); setMsg({ ok: true, text: t('pw.done') });
    } catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); } finally { setBusy(false); }
  };
  return (
    <Card className="mt-3 p-4">
      <form onSubmit={save} className="space-y-3" noValidate>
        <p className="font-bold">{t('pw.title')}</p>
        <TextInput label={t('pw.current')} type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <TextInput label={t('pw.next')} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        {msg && <p role="status" className={msg.ok ? 'rounded-xl bg-leaf-50 px-3 py-2 text-sm font-semibold text-leaf-800' : 'rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700'}>{msg.text}</p>}
        <Button type="submit" block disabled={busy || cur.length < 6 || next.length < 6}>{t('pw.title')}</Button>
      </form>
    </Card>
  );
}
