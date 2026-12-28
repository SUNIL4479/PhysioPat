import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from './BrandLogo';

export type AppRoute =
  | { name: 'landing' }
  | { name: 'discover' }
  | { name: 'physio-profile'; physioId: string }
  | { name: 'how-it-works' }
  | { name: 'about' }
  | { name: 'login' }
  | { name: 'register-patient' }
  | { name: 'register-physio' }
  | { name: 'patient-dashboard'; tab?: string }
  | { name: 'physio-dashboard'; tab?: string }
  | { name: 'admin'; tab?: string };

export function Navbar({
  route,
  navigate,
}: {
  route: AppRoute;
  navigate: (next: AppRoute) => void;
}) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const dashboardRoute: AppRoute =
    user?.role === 'physiotherapist'
      ? { name: 'physio-dashboard' }
      : user?.role === 'admin'
        ? { name: 'admin' }
        : { name: 'patient-dashboard' };

  const handleNav = (next: AppRoute) => {
    setMobileOpen(false);
    navigate(next);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => handleNav({ name: 'landing' })}
          className="shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-teal-700 rounded"
          aria-label="PhysioConnect home"
        >
          <BrandLogo />
        </button>

        {/* Zone 2: 4–5 concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => handleNav({ name: 'discover' })}
            className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900 ${
              route.name === 'discover' ? 'text-teal-800 underline underline-offset-4' : ''
            }`}
          >
            Find Physios
          </button>
          <button
            type="button"
            onClick={() => handleNav({ name: 'how-it-works' })}
            className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900 ${
              route.name === 'how-it-works' ? 'text-teal-800 underline underline-offset-4' : ''
            }`}
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav({ name: 'about' })}
            className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900 ${
              route.name === 'about' ? 'text-teal-800 underline underline-offset-4' : ''
            }`}
          >
            About
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => handleNav(dashboardRoute)}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900"
            >
              Dashboard
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav({ name: 'login' })}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900 ${
                route.name === 'login' ? 'text-teal-800 underline underline-offset-4' : ''
              }`}
            >
              Sign In
            </button>
          )}
          {!user && (
            <button
              type="button"
              onClick={() => handleNav({ name: 'admin' })}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-slate-900 ${
                route.name === 'admin' ? 'text-teal-800 underline underline-offset-4' : ''
              }`}
            >
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="hidden md:flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={async () => {
                await logout();
                handleNav({ name: 'landing' });
              }}
              className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav({ name: 'discover' })}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Book Home Visit
            </button>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden p-2 text-slate-700 hover:text-slate-900 rounded-lg cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
          <button
            type="button"
            onClick={() => handleNav({ name: 'discover' })}
            className="block w-full text-left py-2 text-sm font-medium text-slate-700"
          >
            Find Physios
          </button>
          <button
            type="button"
            onClick={() => handleNav({ name: 'how-it-works' })}
            className="block w-full text-left py-2 text-sm font-medium text-slate-700"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav({ name: 'about' })}
            className="block w-full text-left py-2 text-sm font-medium text-slate-700"
          >
            About
          </button>
          {user ? (
            <>
              <button
                type="button"
                onClick={() => handleNav(dashboardRoute)}
                className="block w-full text-left py-2 text-sm font-medium text-teal-800"
              >
                Dashboard
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  handleNav({ name: 'landing' });
                }}
                className="block w-full text-left py-2 text-sm font-medium text-rose-700"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleNav({ name: 'login' })}
                className="block w-full text-left py-2 text-sm font-medium text-slate-700"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => handleNav({ name: 'admin' })}
                className="block w-full text-left py-2 text-sm font-medium text-slate-700"
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => handleNav({ name: 'discover' })}
                className="w-full mt-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg"
              >
                Book Home Visit
              </button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
