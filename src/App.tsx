import { useState } from 'react';
import { Navbar, type AppRoute } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminDashboard } from './pages/AdminDashboard';
import { AboutPage, HowItWorksPage, LoginPage, PatientRegisterPage, PhysioRegisterPage } from './pages/AuthPages';
import { DiscoveryPage } from './pages/DiscoveryPage';
import { LandingPage } from './pages/LandingPage';
import { PatientDashboard } from './pages/PatientDashboard';
import { PhysioDashboard } from './pages/PhysioDashboard';
import { PhysioPublicProfilePage } from './pages/PhysioPublicProfilePage';

function AppContent() {
  const { user } = useAuth();
  const [route, setRoute] = useState<AppRoute>({ name: 'landing' });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState('');

  const navigate = (next: AppRoute) => {
    setRoute(next);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const renderPage = () => {
    switch (route.name) {
      case 'landing':
        return (
          <LandingPage
            navigate={navigate}
            onSearchLocality={(q) => setSearchQuery(q)}
            onSelectSpecialty={(slug) => setSelectedSpecialty(slug)}
          />
        );
      case 'discover':
        return (
          <DiscoveryPage
            initialQuery={searchQuery}
            initialSpecialty={selectedSpecialty}
            navigate={navigate}
          />
        );
      case 'physio-profile':
        return <PhysioPublicProfilePage physioId={route.physioId} navigate={navigate} />;
      case 'how-it-works':
        return <HowItWorksPage navigate={navigate} />;
      case 'about':
        return <AboutPage navigate={navigate} />;
      case 'login':
        return <LoginPage navigate={navigate} />;
      case 'register-patient':
        return <PatientRegisterPage navigate={navigate} />;
      case 'register-physio':
        return <PhysioRegisterPage navigate={navigate} />;
      case 'patient-dashboard':
        if (!user || user.role !== 'patient') return <LoginPage navigate={navigate} />;
        return <PatientDashboard initialTab={route.tab} navigate={navigate} />;
      case 'physio-dashboard':
        if (!user || user.role !== 'physiotherapist') return <LoginPage navigate={navigate} />;
        return <PhysioDashboard initialTab={route.tab} />;
      case 'admin':
        return <AdminDashboard />;
      default:
        return (
          <LandingPage
            navigate={navigate}
            onSearchLocality={(q) => setSearchQuery(q)}
            onSelectSpecialty={(slug) => setSelectedSpecialty(slug)}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <Navbar route={route} navigate={navigate} />
      <main id="main-content" className="flex-1">{renderPage()}</main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
