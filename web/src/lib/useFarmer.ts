import { useAuth } from './auth';
import { useI18n } from '../i18n/I18nProvider';
import { demoFarmer } from '../data/demo';
import { PROVINCES } from '../data/provinces';

/** The farmer shown in the UI: the signed-in account's real profile, or the labelled demo farmer. */
export function useFarmer() {
  const { status, me } = useAuth();
  const { lang } = useI18n();
  if (status === 'signedIn' && me) {
    const prov = PROVINCES.find((p) => p.code === me.profile?.provinceCode);
    const name = me.user.displayName ?? '';
    return {
      live: true as const,
      name,
      initials: Array.from(name.trim())[0] ?? '?',
      province: prov ? (lang === 'km' ? (prov.capital ? prov.km : `ខេត្ត${prov.km}`) : prov.en) : '',
      district: me.profile?.district ?? '',
      landHa: me.profile?.landAreaHa ?? null,
      farmingTypes: me.profile?.farmingTypes ?? [],
      plots: null as number | null,
    };
  }
  return {
    live: false as const,
    name: demoFarmer.name[lang],
    initials: demoFarmer.initials[lang],
    province: demoFarmer.province[lang],
    district: demoFarmer.district[lang],
    landHa: demoFarmer.landHa as number | null,
    farmingTypes: [] as string[],
    plots: demoFarmer.plots as number | null,
  };
}
