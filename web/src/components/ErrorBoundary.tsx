import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { translate } from '../i18n/I18nProvider';
import { readStore } from '../lib/storage';
import type { Lang } from '../lib/format';

/**
 * Catches rendering errors so one broken widget never blanks the whole app (important inside the
 * Android app, where a white screen gives the farmer no way out). Wrap sections with `inline`.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; inline?: boolean; resetKey?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('UI error', error, info.componentStack); }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    const lang = readStore<Lang>('lang', 'km');
    const box = (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-3xl border border-line bg-white p-6 text-center">
        <TriangleAlert size={28} className="text-harvest-500" aria-hidden />
        <p className="font-bold">{translate(lang, 'state.errorTitle')}</p>
        <button type="button" onClick={() => (this.props.inline ? this.setState({ failed: false }) : window.location.reload())}
          className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-700 px-5 font-semibold text-white"><RefreshCw size={18} aria-hidden />{translate(lang, 'common.retry')}</button>
      </div>
    );
    return this.props.inline ? box : <div className="mx-auto max-w-md p-6 pt-20">{box}</div>;
  }
}
