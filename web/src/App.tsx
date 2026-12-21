import { useEffect } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n/I18nProvider';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppStateProvider } from './lib/AppState';
import { AuthProvider, useAuth } from './lib/auth';
import { AppShell } from './components/layout/AppShell';
import { HomePage } from './features/home/HomePage';
import { AssistantPage } from './features/assistant/AssistantPage';
import { CommunityPage, PostPage } from './features/community/CommunityPages';
import { CoopPage, CoopsPage } from './features/coops/CoopPages';
import { NewsDetailPage, NewsListPage } from './features/alerts/News';
import { KnowledgeHome, KnowledgeItem, KnowledgeSector } from './features/knowledge/KnowledgePages';
import { KnowledgeEntryPage, KnowledgeLibraryPage } from './features/knowledge/KnowledgeLibrary';
import { AdminOpportunitiesPage, OpportunitiesPage, OpportunityPage } from './features/opportunities/OpportunityPages';
import { AboutPage } from './features/about/AboutPage';
import { AdminStatsPage, StatsPage } from './features/stats/StatsPage';
import { PdfReaderPage } from './features/library/PdfReaderPage';
import { SpeciesDetailPage, SpeciesListPage } from './features/species/SpeciesPages';
import { AccountsPage } from './features/admin/AccountsPage';
import { AiFilesPage } from './features/admin/AiFilesPage';
import { PublicServicesPage } from './features/services/PublicServicesPage';
import { AdminDisastersPage, DisasterDetailPage, DisasterReportPage, DisastersPage, NewDisasterPage } from './features/disasters/DisasterPages';
import { AdminAlertsPage, AdminCoopsPage } from './features/admin/AdminContentPages';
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
import { DocumentPage, LibraryPage } from './features/library/LibraryPages';
import { CaseDetailPage, CasesPage, NewCasePage, OfficerInboxPage } from './features/cases/CasePages';
import { LiveMarketPage } from './features/market/LiveMarket';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { AdminAiPage, AdminAuditPage, AdminCommunityPage, AdminHubPage, AdminLibraryPage, AdminMarketPage, AdminOfficersPage, AdminPricesPage } from './features/admin/AdminPages';

// Single-file previews have no server rewrites, so they use hash routing; production uses clean URLs.
const Router = import.meta.env.MODE === 'single' ? HashRouter : BrowserRouter;

/** While the account loads: the same green screen as the opening animation (no white flash). */
function Splash() {
  useEffect(() => {
    document.documentElement.dataset.appLoading = '1';
    return () => { delete document.documentElement.dataset.appLoading; };
  }, []);
  return (
    <div className="intro" role="status" aria-live="polite">
      <div className="intro-center"><img src="/icon-192.png" alt="" className="intro-logo-still" /></div>
    </div>
  );
}

/** Signed out -> welcome; signed in without a profile -> onboarding; demo and signed-in farmers -> app. */
/** Live forecast for signed-in farmers; the clearly labelled demo page in demo mode. */
function WeatherRoute() {
  return useAuth().status === 'signedIn' ? <LiveWeatherPage /> : <WeatherPage />;
}

/** Sourced prices and moderated listings when signed in; the labelled sample page in demo mode. */
function MarketRoute() {
  return useAuth().status === 'signedIn' ? <LiveMarketPage /> : <MarketPage />;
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
        <Route path="market" element={<MarketRoute />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="library/:id" element={<DocumentPage />} />
        <Route path="cases" element={<CasesPage />} />
        <Route path="cases/new" element={<NewCasePage />} />
        <Route path="cases/:id" element={<CaseDetailPage />} />
        <Route path="officer/cases" element={<OfficerInboxPage />} />
        <Route path="officer/cases/:id" element={<CaseDetailPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="admin" element={<AdminHubPage />} />
        <Route path="admin/library" element={<AdminLibraryPage />} />
        <Route path="admin/officers" element={<AdminOfficersPage />} />
        <Route path="admin/market" element={<AdminMarketPage />} />
        <Route path="admin/prices" element={<AdminPricesPage />} />
        <Route path="admin/ai" element={<AdminAiPage />} />
        <Route path="admin/ai-files" element={<AiFilesPage />} />
        <Route path="admin/community" element={<AdminCommunityPage />} />
        <Route path="admin/audit" element={<AdminAuditPage />} />
        <Route path="community" element={<CommunityPage />} />
        <Route path="coops" element={<CoopsPage />} />
        <Route path="coops/:id" element={<CoopPage />} />
        <Route path="alerts" element={<NewsListPage />} />
        <Route path="alerts/:id" element={<NewsDetailPage />} />
        <Route path="knowledge" element={<KnowledgeHome />} />
        <Route path="knowledge/:sector" element={<KnowledgeSector />} />
        {/* A crop or animal opens straight on its files (articles, PDFs, audio, pictures); topics page for admins' main articles */}
        <Route path="knowledge/:sector/:item" element={<KnowledgeLibraryPage />} />
        <Route path="knowledge/:sector/:item/library" element={<KnowledgeLibraryPage />} />
        <Route path="knowledge/:sector/:item/topics" element={<KnowledgeItem />} />
        <Route path="knowledge/entry/:id" element={<KnowledgeEntryPage />} />
        <Route path="opportunities" element={<OpportunitiesPage />} />
        <Route path="opportunities/:id" element={<OpportunityPage />} />
        <Route path="admin/opportunities" element={<AdminOpportunitiesPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="public-services" element={<PublicServicesPage />} />
        <Route path="species" element={<SpeciesListPage />} />
        <Route path="species/:id" element={<SpeciesDetailPage />} />
        <Route path="reader" element={<PdfReaderPage />} />
        <Route path="disasters" element={<DisastersPage />} />
        <Route path="disasters/new" element={<NewDisasterPage />} />
        <Route path="disasters/report" element={<DisasterReportPage />} />
        <Route path="disasters/:id" element={<DisasterDetailPage />} />
        <Route path="admin/disasters" element={<AdminDisastersPage />} />
        <Route path="admin/stats" element={<AdminStatsPage />} />
        <Route path="admin/coops" element={<AdminCoopsPage />} />
        <Route path="admin/alerts" element={<AdminAlertsPage />} />
        <Route path="community/:id" element={<PostPage />} />
        <Route path="officers" element={<OfficersPage />} />
        <Route path="report" element={<ReportPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="admin/users" element={<AdminUsersPage />} />
        <Route path="admin/accounts" element={<AccountsPage />} />
        <Route path="planned/:id" element={<PlannedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
    <I18nProvider>
      <AuthProvider>
        <AppStateProvider>
          <Router>
            <AppRoutes />
          </Router>
        </AppStateProvider>
      </AuthProvider>
    </I18nProvider>
    </ErrorBoundary>
  );
}
