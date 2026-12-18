import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ThemeProvider } from './components/themeContext';
import { AuthProvider, useAuth } from './authContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { Home } from './pages/Home';
import { About } from './pages/About';
import { Prediction } from './pages/Prediction';
import { Report } from './pages/Report';
import { History } from './pages/History';
import { Contact } from './pages/Contact';
import { AuthPage } from './pages/AuthPage';
import { PredictionResult, User } from './types';
import { historyService } from './services/historyService';
import { adminService } from './services/adminService';
import { ApiError } from './services/api';

const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));

const pageFromLocation = () => {
  if (window.location.pathname === '/admin/login') return 'auth';
  if (window.location.pathname.startsWith('/admin')) return 'admin-dashboard';
  if (window.location.pathname === '/login' || window.location.pathname === '/signup' || window.location.pathname === '/auth') return 'auth';
  return 'home';
};

function AppContent() {
  const [currentPage, setCurrentPage] = useState<string>(pageFromLocation);
  const [selectedPrediction, setSelectedPrediction] = useState<PredictionResult | null>(null);
  const [selectedAdminPrediction, setSelectedAdminPrediction] = useState<PredictionResult | null>(null);
  const [adminReportError, setAdminReportError] = useState('');
  const [adminAccessNotice, setAdminAccessNotice] = useState('');
  const [pendingAuthentication, setPendingAuthentication] = useState(false);
  const [reportAccessError, setReportAccessError] = useState('');
  const [authReturnPage, setAuthReturnPage] = useState('home');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>(() => (
    window.location.pathname === '/signup' ? 'signup' : 'login'
  ));
  const { user, isAuthenticated, ready, logout } = useAuth();

  const navigateAdmin = (replace = false) => {
    const path = '/admin';
    if (window.location.pathname !== path) {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
    }
    setCurrentPage('admin-dashboard');
  };

  const navigateLogin = (replace = false) => {
    if (window.location.pathname !== '/login') {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', '/login');
    }
    setAuthMode('login');
    setCurrentPage('auth');
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage]);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPage(pageFromLocation());
      if (window.location.pathname === '/signup') setAuthMode('signup');
      else if (window.location.pathname === '/login' || window.location.pathname === '/auth') setAuthMode('login');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (currentPage === 'auth' && window.location.pathname === '/admin/login') {
      window.history.replaceState({}, '', '/login');
    }
  }, [currentPage]);

  useEffect(() => {
    if (!ready || !currentPage.startsWith('admin-')) return;
    if (user?.role === 'Admin') {
      return;
    }
    setAdminAccessNotice('Admin access requires signing in with an administrator account.');
    navigateLogin(true);
  }, [currentPage, ready, user]);

  useEffect(() => {
    if (ready && !isAuthenticated) {
      setSelectedPrediction(null);
      if (currentPage === 'reports') setCurrentPage('home');
    }
  }, [currentPage, isAuthenticated, ready]);

  const handleNavigate = (page: string) => {
    if (page === 'features') page = 'about';
    if (page === 'admin' || page === 'admin-dashboard') {
      navigateAdmin();
      return;
    }
    if (page === 'admin-login') {
      navigateLogin();
      return;
    }
    if (page === 'signup' || page === 'auth') {
      setAuthReturnPage(currentPage === 'auth' ? 'home' : currentPage);
      const mode = page === 'signup' ? 'signup' : 'login';
      setAuthMode(mode);
      const path = mode === 'signup' ? '/signup' : '/login';
      if (window.location.pathname !== path) window.history.pushState({}, '', path);
      setCurrentPage('auth');
      return;
    }
    setCurrentPage(page);
  };

  const handleAuthenticationRequired = () => {
    setReportAccessError('');
    setPendingAuthentication(true);
    setAuthReturnPage('prediction');
    setAuthMode('login');
    setCurrentPage('auth');
  };

  const handleViewSavedReport = async (prediction: PredictionResult) => {
    try {
      const report = await historyService.getReport(prediction.id);
      setSelectedPrediction({
        ...report,
        mriImageUrl: report.mriImageUrl || prediction.mriImageUrl,
        heatmapImageUrl: report.heatmapImageUrl || prediction.heatmapImageUrl,
      });
      setReportAccessError('');
      setCurrentPage('reports');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAuthReturnPage('history');
        setAuthMode('login');
        setCurrentPage('auth');
        return;
      }
      setReportAccessError(error instanceof Error ? error.message : 'The report could not be loaded.');
      setSelectedPrediction(null);
      setCurrentPage('reports');
    }
  };

  const handleViewReport = (prediction: PredictionResult) => {
    if (!isAuthenticated || !prediction.reportSaved) {
      setPendingAuthentication(true);
      setAuthReturnPage('prediction');
      setAuthMode('login');
      setCurrentPage('auth');
      return;
    }
    void handleViewSavedReport(prediction);
  };

  const handleAuthSuccess = async (pendingReportIds: string[] = [], authenticatedRole?: User['role']) => {
    if (adminAccessNotice && authenticatedRole !== 'Admin' && user?.role !== 'Admin') {
      setAdminAccessNotice('This account does not have administrator access. Sign in with an Admin account.');
      return;
    }

    if (pendingReportIds.length > 0) {
      try {
        const report = await historyService.getReport(pendingReportIds[0]);
        setSelectedPrediction(report);
        setPendingAuthentication(false);
        setReportAccessError('');
        setCurrentPage('reports');
      } catch (error) {
        setReportAccessError(error instanceof Error ? error.message : 'The pending report could not be loaded.');
        setPendingAuthentication(false);
        setCurrentPage('reports');
      }
      return;
    }

    setPendingAuthentication(false);
    if (pendingAuthentication) {
      setReportAccessError(
        'The temporary prediction session expired. Please submit the prediction again to view its results.'
      );
      setCurrentPage('prediction');
      return;
    }
    if (authenticatedRole === 'Admin' || user?.role === 'Admin') {
      setAdminAccessNotice('');
      navigateAdmin();
      return;
    }
    setCurrentPage(authReturnPage === 'auth' ? 'home' : authReturnPage);
  };

  const handleLogout = () => {
    setSelectedPrediction(null);
    setPendingAuthentication(false);
    setCurrentPage('home');
  };

  const handleAdminLogout = async () => {
    try {
      await logout();
      setSelectedAdminPrediction(null);
      navigateLogin(true);
    } catch (error) {
      setAdminReportError(error instanceof Error ? error.message : 'Unable to sign out. Please try again.');
    }
  };

  const handleAdminViewReport = async (reportId: string, isPrediction = false) => {
    setAdminReportError('');
    try {
      const report = await adminService.getReport(reportId, isPrediction);
      setSelectedAdminPrediction(report);
      setCurrentPage('admin-report');
    } catch (error) {
      setAdminReportError(error instanceof Error ? error.message : 'The report could not be opened.');
    }
  };

  const isDashboardPage = currentPage.startsWith('admin-');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans selection:bg-cyan-500 selection:text-slate-950 transition-colors duration-300">
      {!isDashboardPage && (
        <Navbar
          currentPage={currentPage}
          activePage={currentPage}
          onNavigate={handleNavigate}
          setActivePage={handleNavigate}
          onLogout={handleLogout}
        />
      )}

      <main className="grow">
        {(currentPage === 'admin-dashboard' || currentPage === 'admin-report') && !ready && (
          <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Checking secure session…</div>
        )}

        {currentPage === 'admin-dashboard' && ready && user?.role === 'Admin' && (
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading admin dashboard…</div>}>
            <AdminDashboard user={user} adminError={adminReportError} onLogout={() => { void handleAdminLogout(); }} onViewReport={handleAdminViewReport} />
          </Suspense>
        )}

        {currentPage === 'admin-report' && ready && user?.role === 'Admin' && selectedAdminPrediction && (
          <>
            {adminReportError && <p role="alert" className="mx-auto mt-4 max-w-5xl rounded-xl bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{adminReportError}</p>}
            <Report
              prediction={selectedAdminPrediction}
              adminMode
              onBackToHistory={() => setCurrentPage('admin-dashboard')}
            />
          </>
        )}

        {currentPage === 'admin-report' && !selectedAdminPrediction && (
          <div className="mx-auto max-w-xl px-4 py-20 text-center">
            <h1 className="text-xl font-bold">Report unavailable</h1>
            <p className="mt-2 text-sm text-slate-500">{adminReportError || 'Open a report from the dashboard.'}</p>
            <button onClick={() => setCurrentPage('admin-dashboard')} className="mt-5 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-bold text-white">Back to dashboard</button>
          </div>
        )}

        {currentPage === 'home' && (
          <Home
            onStartPrediction={() => handleNavigate('prediction')}
            onViewReport={handleViewReport}
            onNavigate={handleNavigate}
          />
        )}

        {currentPage === 'about' && (
          <About onStartPrediction={() => handleNavigate('prediction')} />
        )}

        {currentPage === 'prediction' && (
          <Prediction
            onViewReport={handleViewReport}
            onAuthenticationRequired={handleAuthenticationRequired}
          />
        )}

        {currentPage === 'reports' && selectedPrediction && (
          <Report
            prediction={selectedPrediction}
            onNewPrediction={() => handleNavigate('prediction')}
            onBackToHistory={() => handleNavigate('history')}
          />
        )}

        {currentPage === 'reports' && !selectedPrediction && (
          <div className="max-w-2xl mx-auto px-4 py-20 text-center">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {reportAccessError ? 'Report unavailable' : 'No report selected'}
            </h1>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              {reportAccessError || 'Open a report from your personal history, or start a new prediction.'}
            </p>
            <button
              onClick={() => handleNavigate(isAuthenticated ? 'history' : 'auth')}
              className="mt-6 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
            >
              {isAuthenticated ? 'View History' : 'Sign in to continue'}
            </button>
          </div>
        )}

        {currentPage === 'history' && (
          <History
            onViewReport={handleViewSavedReport}
            isAuthenticated={isAuthenticated}
            onLogin={() => handleNavigate('auth')}
            onSignup={() => handleNavigate('signup')}
          />
        )}

        {currentPage === 'contact' && <Contact />}

        {currentPage === 'auth' && (
          <AuthPage
            key={`${authMode}-${adminAccessNotice ? 'admin' : 'regular'}`}
            onSuccess={handleAuthSuccess}
            onAdminPanel={() => navigateAdmin()}
            adminAccessRequired={Boolean(adminAccessNotice)}
            initialMode={authMode}
            authRequiredNotice={adminAccessNotice || (pendingAuthentication
              ? 'Your prediction has been generated successfully. Please log in or create an account to securely view your prediction results and detailed report.'
              : undefined)}
          />
        )}
      </main>

      {!isDashboardPage && <Footer onNavigate={handleNavigate} setActivePage={handleNavigate} />}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
