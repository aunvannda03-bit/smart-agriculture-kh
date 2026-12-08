import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n/I18nProvider';
import { AppStateProvider } from './lib/AppState';
import { AuthProvider, useAuth } from './lib/auth';
import { AppShell, BrandMark } from './components/layout/AppShell';
import { HomePage } from './features/home/HomePage';
import { AssistantPage } from './features/assistant/AssistantPage';
import { ScannerPage } from './features/scanner/ScannerPage';
import { MyFarmPage } from './features/farm/MyFarmPage';
import { MorePage } from './features/more/MorePage';
import { MarketPage, NotFoundPage, OfficersPage, PlannedPage, ReportPage, SettingsPage, WeatherPage } from './features/more/SubPages';
import { WelcomePage } from './features/account/WelcomePage';
import { ProfileFormPage } from './features/account/ProfileFormPage';
import { PrivacyPage } from './features/account/PrivacyPage';
import { AdminUsersPage } from './features/account/AdminUsersPage';
import { CalculatorsPage } from './features/tools/CalculatorsPage';
import { FinancePage } from './features/finance/FinancePage';
import { AnimalGroupPage } from './features/farm/records';
import { LiveWeatherPage } from './features/weather/weather';
import { CalendarPage } from './features/calendar/CalendarPage';
import { WaterPage } from './features/water/WaterPage';
import { SoilPage } from './features/soil/SoilPage';

// Single-file previews have no server rewrites, so they use hash routing; production uses clean URLs.
const Router = import.meta.env.MODE === 'single' ? HashRouter : BrowserRouter;

function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
      <div className="animate-pulse"><BrandMark /></div>
    </div>
  );
}

/** Signed out -> welcome; signed in without a profile -> onboarding; demo and signed-in farmers -> app. */
/** Live forecast for signed-in farmers; the clearly labelled demo page in demo mode. */
function WeatherRoute() {
  return useAuth().status === 'signedIn' ? <LiveWeatherPage /> : <WeatherPage />;
}

function SessionGate() {
  const { status, needsOnboarding } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'signedOut') return <Navigate to="/welcome" replace />;
  if (needsOnboarding) return <Navigate to="/onboarding" replace />;
  return <AppShell />;
}

function WelcomeRoute() {
  const { status, needsOnboarding } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'signedIn') return <Navigate to={needsOnboarding ? '/onboarding' : '/'} replace />;
  return <WelcomePage />;
}

function OnboardingRoute() {
  const { status, needsOnboarding } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status !== 'signedIn') return <Navigate to="/welcome" replace />;
  if (!needsOnboarding) return <Navigate to="/" replace />;
  return <ProfileFormPage mode="onboarding" />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="welcome" element={<WelcomeRoute />} />
      <Route path="onboarding" element={<OnboardingRoute />} />
      <Route element={<SessionGate />}>
        <Route index element={<HomePage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="scan" element={<ScannerPage />} />
        <Route path="farm" element={<MyFarmPage />} />
        <Route path="farm/edit" element={<ProfileFormPage mode="edit" />} />
        <Route path="farm/animals/:id" element={<AnimalGroupPage />} />
        <Route path="calculators" element={<CalculatorsPage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="more" element={<MorePage />} />
        <Route path="weather" element={<WeatherRoute />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="water" element={<WaterPage />} />
        <Route path="soil" element={<SoilPage />} />
        <Route path="market" element={<MarketPage />} />
        <Route path="officers" element={<OfficersPage />} />
        <Route path="report" element={<ReportPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="admin/users" element={<AdminUsersPage />} />
        <Route path="planned/:id" element={<PlannedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <AppStateProvider>
          <Router>
            <AppRoutes />
          </Router>
        </AppStateProvider>
      </AuthProvider>
    </I18nProvider>
  );
}
