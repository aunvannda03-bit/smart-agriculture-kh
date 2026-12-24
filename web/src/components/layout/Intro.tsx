// A short opening animation (about 2 seconds): the app icon springs in, the name and tagline appear,
// rice grains drift up, then everything lifts away to show the app. It starts on the same green as the
// phone's splash screen, so the change from splash to app is seamless. Reduced motion: a quick fade.
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { readStore } from '../../lib/storage';

const KEY = 'sa.introShown';

export function Intro() {
  const [phase, setPhase] = useState<'show' | 'leave' | 'gone'>(() => (sessionStorage.getItem(KEY) ? 'gone' : 'show'));
  useEffect(() => {
    if (phase === 'gone') return;
    sessionStorage.setItem(KEY, '1');
    if (Capacitor.isNativePlatform()) void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 150 })).catch(() => undefined);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Leave once the animation has played and the app has finished loading the account (max 12 s).
    const started = Date.now();
    let t2: ReturnType<typeof setTimeout>;
    const t1 = setInterval(() => {
      const played = Date.now() - started >= (reduced ? 500 : 2100);
      const loading = document.documentElement.dataset.appLoading === '1' && Date.now() - started < 12_000;
      if (played && !loading) {
        clearInterval(t1);
        setPhase('leave');
        t2 = setTimeout(() => setPhase('gone'), reduced ? 300 : 550);
      }
    }, 100);
    return () => { clearInterval(t1); clearTimeout(t2); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'gone') return null;
  const lang = readStore<string>('lang', 'km');
  return (
    <div aria-hidden className={`intro ${phase === 'leave' ? 'intro-leave' : ''}`} onClick={() => setPhase('leave')}>
      <div className="intro-glow" />
      {Array.from({ length: 14 }, (_, i) => (
        <span key={i} className="intro-grain" style={{ left: `${(i * 53) % 100}%`, animationDelay: `${(i % 7) * 0.18}s`, animationDuration: `${2.2 + (i % 4) * 0.35}s` }} />
      ))}
      <div className="intro-center">
        <div className="intro-ring" />
        <img src="/icon-192.png" alt="" className="intro-logo" />
        <h1 className="intro-title">{lang === 'en' ? 'Smart Agriculture' : 'កសិកម្មឆ្លាតវៃ'}</h1>
        <p className="intro-tag">{lang === 'en' ? 'Your smart farming assistant' : 'ជំនួយការកសិកម្មឆ្លាតវៃ សម្រាប់កសិករកម្ពុជា'}</p>
        <p className="intro-by">{lang === 'en' ? 'Developed by Oun Vannda' : 'អភិវឌ្ឍន៍ដោយ អូន វណ្ណដា'}</p>
        <div className="intro-bar"><span /></div>
      </div>
    </div>
  );
}
