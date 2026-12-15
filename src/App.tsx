import React, { useEffect, useState } from 'react';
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
import { PredictionResult } from './types';
import { historyService } from './services/historyService';
import { ApiError } from './services/api';

function AppContent() {
  const [currentPage, setCurrentPage] = useState<string>('home');
  const [selectedPrediction, setSelectedPrediction] = useState<PredictionResult | null>(null);
  const [pendingAuthentication, setPendingAuthentication] = useState(false);
  const [reportAccessError, setReportAccessError] = useState('');
  const [authReturnPage, setAuthReturnPage] = useState('home');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const { isAuthenticated, ready } = useAuth();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage]);

  useEffect(() => {
    if (ready && !isAuthenticated) {
      setSelectedPrediction(null);
      if (currentPage === 'reports') setCurrentPage('home');
    }
  }, [currentPage, isAuthenticated, ready]);

  const handleNavigate = (page: string) => {
    if (page === 'features') page = 'about';
    if (page === 'signup' || page === 'auth') {
      setAuthReturnPage(currentPage === 'auth' ? 'home' : currentPage);
      setAuthMode(page === 'signup' ? 'signup' : 'login');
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

  const handleAuthSuccess = async (pendingReportIds: string[] = []) => {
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
    setCurrentPage(authReturnPage === 'auth' ? 'home' : authReturnPage);
  };

  const handleLogout = () => {
    setSelectedPrediction(null);
    setPendingAuthentication(false);
    setCurrentPage('home');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans selection:bg-cyan-500 selection:text-slate-950 transition-colors duration-300">
      <Navbar
        currentPage={currentPage}
        activePage={currentPage}
        onNavigate={handleNavigate}
        setActivePage={handleNavigate}
        onLogout={handleLogout}
      />

      <main className="grow">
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
            key={authMode}
            onSuccess={handleAuthSuccess}
            initialMode={authMode}
            authRequiredNotice={pendingAuthentication
              ? 'Your prediction has been generated successfully. Please log in or create an account to securely view your prediction results and detailed report.'
              : undefined}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} setActivePage={handleNavigate} />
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
