import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, ShieldCheck, Sprout } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { BrandMark, LanguageSwitch, Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Chip, Toggle } from '../../components/ui/primitives';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { PROVINCES } from '../../data/provinces';

export const FARMING_TYPES = ['rice', 'vegetables', 'fruit', 'cash_crops', 'cattle', 'pigs', 'poultry', 'fish', 'shrimp', 'other'] as const;
const inputCls = 'h-12 w-full rounded-2xl border border-line bg-white px-4 text-base placeholder:text-ink-faint focus:border-leaf-500 focus:outline-none';

function Field({ id, label, optional, help, children }: { id: string; label: string; optional?: boolean; help?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label} {optional && <span className="text-sm font-normal text-ink-faint">({t('onb.optional')})</span>}
      </label>
      {children}
      {help && <p className="mt-1 text-xs text-ink-muted">{help}</p>}
    </div>
  );
}

/** First-run onboarding (`mode="onboarding"`) and later edits of the same farm details (`mode="edit"`). */
/** Back from setting up the farm (screen button or the phone's back key): to the sign-in screen. */
function useBackToSignIn() {
  const auth = useAuth();
  const navigate = useNavigate();
  return useCallback(async () => { await auth.signOut().catch(() => undefined); navigate('/welcome', { replace: true }); }, [auth, navigate]);
}
function OnboardingBack() {
  const back = useBackToSignIn();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(({ App }) => App.addListener('backButton', () => { void back(); })).then((h) => { remove = () => void h.remove(); });
    return () => remove?.();
  }, [back]);
  return null;
}

export function ProfileFormPage({ mode }: { mode: 'onboarding' | 'edit' }) {
  const backToSignIn = useBackToSignIn();
  const { t, lang } = useI18n();
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const p = me?.profile;
  const [name, setName] = useState(me?.user.displayName ?? '');
  const [province, setProvince] = useState(p?.provinceCode ?? '');
  const [district, setDistrict] = useState(p?.district ?? '');
  const [commune, setCommune] = useState(p?.commune ?? '');
  const [land, setLand] = useState(p?.landAreaHa != null ? String(p.landAreaHa) : '');
  const [types, setTypes] = useState<string[]>(p?.farmingTypes ?? []);
  const [terms, setTerms] = useState(!!me?.consents.terms_privacy?.granted);
  const [ai, setAi] = useState(!!me?.consents.ai_personalization?.granted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleType = (v: string) => setTypes((ts) => (ts.includes(v) ? ts.filter((x) => x !== v) : [...ts, v]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !province || (mode === 'onboarding' && !terms)) { setError(t('onb.required')); return; }
    const landNum = land.trim() ? Number(land.replace(',', '.')) : null;
    if (landNum !== null && (Number.isNaN(landNum) || landNum < 0)) { setError(t('err.validation_error')); return; }
    const profile = { provinceCode: province, district: district.trim() || null, commune: commune.trim() || null, landAreaHa: landNum, farmingTypes: types };
    setBusy(true); setError(null);
    try {
      if (mode === 'onboarding') {
        setMe(await api.onboarding({ displayName: name.trim(), lang, ...profile, acceptTerms: true, aiPersonalization: ai }));
        navigate('/', { replace: true });
      } else {
        await api.updateAccount({ displayName: name.trim() });
        setMe(await api.updateProfile(profile));
        navigate('/farm', { replace: true });
      }
    } catch (err) {
      setError(errorMessage(lang, err));
      setBusy(false);
    }
  };

  const form = (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Card className="space-y-5 p-5">
        <Field id="name" label={t('onb.name')}>
          <input id="name" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} className={inputCls} />
        </Field>
        <Field id="province" label={t('onb.province')}>
          <select id="province" value={province} onChange={(e) => setProvince(e.target.value)} className={inputCls}>
            <option value="">{t('onb.choose')}</option>
            {PROVINCES.map((pr) => <option key={pr.code} value={pr.code}>{lang === 'km' ? `${pr.km} · ${pr.en}` : `${pr.en} · ${pr.km}`}</option>)}
          </select>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="district" label={t('onb.district')} optional>
            <input id="district" value={district} maxLength={80} onChange={(e) => setDistrict(e.target.value)} className={inputCls} />
          </Field>
          <Field id="commune" label={t('onb.commune')} optional>
            <input id="commune" value={commune} maxLength={80} onChange={(e) => setCommune(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <Field id="land" label={t('onb.land')} optional help={t('onb.landHelp')}>
          <input id="land" inputMode="decimal" value={land} onChange={(e) => setLand(e.target.value)} placeholder="2.5" className={inputCls} />
        </Field>
        <fieldset>
          <legend className="mb-2 font-semibold">{t('onb.farming')}</legend>
          <div className="flex flex-wrap gap-2">
            {FARMING_TYPES.map((ft) => <Chip key={ft} selected={types.includes(ft)} onClick={() => toggleType(ft)}>{t(`ft.${ft}` as MessageKey)}</Chip>)}
          </div>
        </fieldset>
      </Card>

      {mode === 'onboarding' && (
        <Card className="space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck size={20} className="text-leaf-600" aria-hidden />{t('onb.consentTitle')}</h2>
          <p className="rounded-2xl bg-cream p-3 text-sm text-ink-soft">{t('onb.termsSummary')}</p>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="peer sr-only" />
            <span aria-hidden className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-leaf-500 ${terms ? 'border-leaf-600 bg-leaf-600 text-white' : 'border-line bg-white'}`}>
              {terms && <Check size={18} strokeWidth={3} />}
            </span>
            <span className="font-semibold">{t('onb.terms')}</span>
          </label>
          <div className="flex items-start gap-3 border-t border-line pt-4">
            <div className="flex-1">
              <p className="font-semibold">{t('onb.ai')}</p>
              <p className="text-sm text-ink-muted">{t('onb.aiHelp')}</p>
            </div>
            <Toggle checked={ai} onChange={setAi} label={t('onb.ai')} />
          </div>
        </Card>
      )}

      {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
      <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : mode === 'onboarding' ? t('onb.submit') : t('common.confirm')}</Button>
    </form>
  );

  if (mode === 'edit') {
    return (
      <>
        <PageHeader back title={t('farm.editProfile')} />
        <Page className="pt-5">{form}</Page>
      </>
    );
  }
  return (
    <div className="min-h-screen bg-cream">
      <OnboardingBack />
      <header className="mx-auto flex max-w-2xl items-center justify-between px-5 py-5">
        <button type="button" onClick={() => void backToSignIn()} aria-label={t('common.back')} className="-ml-2 mr-1 flex h-11 w-11 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100"><ArrowLeft size={22} aria-hidden /></button>
        <BrandMark />
        <LanguageSwitch />
      </header>
      <Page className="pb-12">
        <div className="mb-6 flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-leaf-700 text-white"><Sprout size={28} aria-hidden /></span>
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">{t('onb.title')}</h1>
            <p className="text-ink-muted">{t('onb.sub')}</p>
          </div>
        </div>
        {form}
      </Page>
    </div>
  );
}
