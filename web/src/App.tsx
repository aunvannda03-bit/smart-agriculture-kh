import { BrowserRouter, HashRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n/I18nProvider';
import { AppStateProvider } from './lib/AppState';
import { AppShell } from './components/layout/AppShell';
import { HomePage } from './features/home/HomePage';
import { AssistantPage } from './features/assistant/AssistantPage';
import { ScannerPage } from './features/scanner/ScannerPage';
import { MyFarmPage } from './features/farm/MyFarmPage';
import { MorePage } from './features/more/MorePage';
import { MarketPage, NotFoundPage, OfficersPage, PlannedPage, ReportPage, SettingsPage, WeatherPage } from './features/more/SubPages';

// Single-file previews have no server rewrites, so they use hash routing; production uses clean URLs.
const Router = import.meta.env.MODE === 'single' ? HashRouter : BrowserRouter;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="scan" element={<ScannerPage />} />
        <Route path="farm" element={<MyFarmPage />} />
        <Route path="more" element={<MorePage />} />
        <Route path="weather" element={<WeatherPage />} />
        <Route path="market" element={<MarketPage />} />
        <Route path="officers" element={<OfficersPage />} />
        <Route path="report" element={<ReportPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="planned/:id" element={<PlannedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppStateProvider>
        <Router>
          <AppRoutes />
        </Router>
      </AppStateProvider>
    </I18nProvider>
  );
}
