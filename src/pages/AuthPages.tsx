import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import type { AppRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AuthUser, ServiceCategory } from '../types';

export function LoginPage({ navigate }: { navigate: (route: AppRoute) => void }) {
  const { login, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState<'login' | 'forgot' | 'verify'>('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email, password);
      if (user.role === 'physiotherapist') navigate({ name: 'physio-dashboard' });
      else if (user.role === 'admin') navigate({ name: 'admin' });
      else navigate({ name: 'patient-dashboard' });
    } catch (err) {
      setError((err as Error).message || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setError('');
      setLoading(true);
      try {
        const user = await loginWithGoogle(credential);
        if (user.role === 'physiotherapist') navigate({ name: 'physio-dashboard' });
        else if (user.role === 'admin') navigate({ name: 'admin' });
        else navigate({ name: 'patient-dashboard' });
      } catch (err) {
        setError((err as Error).message || 'Google sign-in failed');
      } finally {
        setLoading(false);
      }
    },
    [loginWithGoogle, navigate]
  );

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');
    try {
      const res = await apiRequest<{ message: string; devPreviewResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail }),
      });
      setStatusMessage(
        res.devPreviewResetToken
          ? `Recovery token issued (preview): ${res.devPreviewResetToken}`
          : res.message
      );
      if (res.devPreviewResetToken) setResetToken(res.devPreviewResetToken);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      setStatusMessage('Password updated. You can now sign in.');
      setMode('login');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyToken }),
      });
      setStatusMessage('Email address verified.');
      setMode('login');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8">
        <div className="flex justify-center mb-5">
          <BrandLogo size="lg" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">
          {mode === 'login' ? 'Sign in to PhysioConnect' : mode === 'forgot' ? 'Recover Password' : 'Verify Email'}
        </h1>
        <p className="text-xs text-slate-600 mb-6">
          Access your patient bookings, physiotherapist practice, or administrator workspace.
        </p>

        {error && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{error}</div>}
        {statusMessage && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-mono break-all">
            {statusMessage}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>

            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center gap-3 py-3">
                <span className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] text-slate-400">or</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
              <GoogleSignInButton onCredential={handleGoogleCredential} disabled={loading} />
            </div>

            <div className="flex items-center justify-between text-xs pt-2">
              <button type="button" onClick={() => setMode('forgot')} className="text-slate-600 hover:text-slate-900 cursor-pointer">
                Forgot password?
              </button>
              <button type="button" onClick={() => setMode('verify')} className="text-slate-600 hover:text-slate-900 cursor-pointer">
                Verify email token
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 text-xs text-slate-600 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => navigate({ name: 'register-patient' })}
                className="text-left text-teal-800 hover:underline cursor-pointer"
              >
                New patient? Create a patient account →
              </button>
              <button
                type="button"
                onClick={() => navigate({ name: 'register-physio' })}
                className="text-left text-sky-800 hover:underline cursor-pointer"
              >
                Licensed physiotherapist? Apply for verification →
              </button>
            </div>
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-4">
            <form onSubmit={handleForgot} className="space-y-3">
              <label className="block text-xs font-medium text-slate-700">Account Email</label>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer">
                Request Recovery Token
              </button>
            </form>

            <form onSubmit={handleReset} className="space-y-3 pt-4 border-t border-slate-200">
              <label className="block text-xs font-medium text-slate-700">Recovery Token</label>
              <input
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <label className="block text-xs font-medium text-slate-700">New Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
                Reset Password
              </button>
            </form>

            <button type="button" onClick={() => setMode('login')} className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer">
              ← Back to Sign In
            </button>
          </div>
        )}

        {mode === 'verify' && (
          <form onSubmit={handleVerifyEmail} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Verification Token</label>
              <input
                required
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                placeholder="Paste email verification token"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
              Confirm Verification
            </button>
            <button type="button" onClick={() => setMode('login')} className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer">
              ← Back to Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export function PatientRegisterPage({ navigate }: { navigate: (route: AppRoute) => void }) {
  const { setSession } = useAuth();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    dob: '',
    gender: '',
    addressLine: '',
    locality: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        accessToken: string;
        refreshToken: string;
      }>('/auth/register/patient', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setSession(res.user, res.accessToken, res.refreshToken);
      navigate({ name: 'patient-dashboard' });
    } catch (err) {
      setError((err as Error).message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <div className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8">
        <div className="flex justify-center mb-5">
          <BrandLogo size="lg" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Patient Registration</h1>
        <p className="text-xs text-slate-600 mb-6">
          Create a private patient account to manage medical reports, discover nearby physiotherapists, and book home visits.
        </p>

        {error && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91-98..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date of Birth</label>
              <input
                type="date"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gender (Optional)</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Prefer not to say</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Home Address Line</label>
            <input
              required
              value={form.addressLine}
              onChange={(e) => setForm({ ...form, addressLine: e.target.value })}
              placeholder="Flat / House No., Street"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Locality</label>
              <input
                required
                value={form.locality}
                onChange={(e) => setForm({ ...form, locality: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <input
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PIN Code</label>
              <input
                required
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-4">
            <button type="button" onClick={() => navigate({ name: 'login' })} className="text-xs text-slate-600 hover:underline cursor-pointer">
              Already registered? Sign in
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {submitting ? 'Creating Account...' : 'Create Patient Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PhysioRegisterPage({ navigate }: { navigate: (route: AppRoute) => void }) {
  const { setSession } = useAuth();
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [selectedCats, setSelectedCats] = useState<string[]>(['cat-ortho']);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    registrationNumber: '',
    yearsExperience: 4,
    degree: 'BPT / MPT',
    institution: '',
    qualificationYear: 2020,
    certificationTitle: '',
    certificationIssuer: '',
    bio: '',
    languages: 'English, Hindi',
    locality: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    maxTravelKm: 15,
    consultationFeeMin: 800,
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ categories: ServiceCategory[] }>('/categories')
      .then((res) => setCategories(res.categories || []))
      .catch(() => {});
  }, []);

  const toggleCat = (id: string) => {
    setSelectedCats((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (selectedCats.length === 0) {
      setError('Select at least one specialization.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        accessToken: string;
        refreshToken: string;
      }>('/auth/register/physiotherapist', {
        method: 'POST',
        body: JSON.stringify({ ...form, categoryIds: selectedCats }),
      });
      setSession(res.user, res.accessToken, res.refreshToken);
      navigate({ name: 'physio-dashboard' });
    } catch (err) {
      setError((err as Error).message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <div className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8">
        <div className="flex justify-center mb-5">
          <BrandLogo size="lg" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Physiotherapist Application</h1>
        <p className="text-xs text-slate-600 mb-6">
          Profiles remain private until an administrator verifies your council registration and academic credentials.
        </p>

        {error && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name (with title)</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Dr. ..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
              <input
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration Number</label>
              <input
                required
                value={form.registrationNumber}
                onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                placeholder="IAP / State Council No."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Years Experience</label>
              <input
                type="number"
                min={0}
                max={60}
                required
                value={form.yearsExperience}
                onChange={(e) => setForm({ ...form, yearsExperience: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Base Consultation Fee (₹)</label>
              <input
                type="number"
                min={100}
                required
                value={form.consultationFeeMin}
                onChange={(e) => setForm({ ...form, consultationFeeMin: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Primary Degree</label>
              <input
                required
                value={form.degree}
                onChange={(e) => setForm({ ...form, degree: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">University / College</label>
              <input
                required
                value={form.institution}
                onChange={(e) => setForm({ ...form, institution: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Graduation Year</label>
              <input
                type="number"
                min={1960}
                max={2027}
                required
                value={form.qualificationYear}
                onChange={(e) => setForm({ ...form, qualificationYear: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Specializations</label>
            <div className="grid sm:grid-cols-2 gap-2">
              {categories.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 border border-slate-200 rounded-lg px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedCats.includes(c.id)}
                    onChange={() => toggleCat(c.id)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Clinical Biography</label>
            <textarea
              required
              rows={3}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              placeholder="Summarize your rehabilitation experience, focus areas, and home-visit approach..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Base Locality</label>
              <input
                required
                value={form.locality}
                onChange={(e) => setForm({ ...form, locality: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <input
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PIN Code</label>
              <input
                required
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max Travel (km)</label>
              <input
                type="number"
                min={2}
                max={60}
                required
                value={form.maxTravelKm}
                onChange={(e) => setForm({ ...form, maxTravelKm: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between">
            <button type="button" onClick={() => navigate({ name: 'login' })} className="text-xs text-slate-600 hover:underline cursor-pointer">
              Already applied? Sign in
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              {submitting ? 'Submitting Application...' : 'Submit for Verification'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function HowItWorksPage({ navigate }: { navigate: (route: AppRoute) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mb-2">How PhysioConnect Works</h1>
        <p className="text-sm text-slate-600">
          Transparent home-visit physiotherapy coordination with patient-controlled medical records and upfront quotations.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {[
          {
            title: '01. Locality-Based Discovery',
            text: 'Patients grant browser geolocation or enter a locality, city, or PIN code. Only admin-verified physiotherapists whose travel radius covers the patient location are listed.',
          },
          {
            title: '02. Consent-Gated Intake',
            text: 'Patients submit their symptoms, history, and choose which X-rays, MRIs, or prescriptions to share. Medical records stay private in encrypted storage unless explicitly authorized.',
          },
          {
            title: '03. Customized Quotations',
            text: 'After assessing suitability, the physiotherapist sends an itemized quotation showing consultation fee, per-session fee, estimated sessions, frequency, travel charges, and an open slot.',
          },
          {
            title: '04. Slot-Locked Confirmation',
            text: 'A quotation never becomes a booking until the patient accepts it. Acceptance atomically locks the appointment slot, prevents double booking, and notifies both participants.',
          },
        ].map((item) => (
          <div key={item.title} className="border border-slate-200 rounded-xl bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-2">{item.title}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{item.text}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => navigate({ name: 'discover' })}
          className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Find Nearby Physiotherapists
        </button>
        <button
          type="button"
          onClick={() => navigate({ name: 'register-patient' })}
          className="px-5 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 rounded-lg cursor-pointer"
        >
          Create Patient Account
        </button>
      </div>
    </div>
  );
}

export function AboutPage({ navigate }: { navigate: (route: AppRoute) => void }) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">About PhysioConnect</h1>
      <p className="text-sm text-slate-600 leading-relaxed">
        PhysioConnect connects patients recovering from orthopedic surgery, sports injuries, neurological events, or age-related mobility loss with qualified physiotherapists who provide structured home care.
      </p>

      <div className="grid md:grid-cols-3 gap-5 pt-2">
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <ShieldCheck className="w-5 h-5 text-teal-700 mb-2" />
          <h2 className="text-sm font-semibold text-slate-900 mb-1">Verified Credentials</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Every clinician undergoes manual registration and qualification checks before appearing in search results.
          </p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <KeyRound className="w-5 h-5 text-sky-700 mb-2" />
          <h2 className="text-sm font-semibold text-slate-900 mb-1">DPDP Act Privacy</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Medical documents are served strictly via short-lived signed URLs after explicit patient authorization.
          </p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <ShieldAlert className="w-5 h-5 text-amber-700 mb-2" />
          <h2 className="text-sm font-semibold text-slate-900 mb-1">Clinical Boundaries</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            PhysioConnect does not generate automated diagnoses. Treating physiotherapists assess every request directly.
          </p>
        </div>
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={() => navigate({ name: 'discover' })}
          className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg inline-flex items-center gap-2 cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" /> Explore Verified Clinicians
        </button>
      </div>
    </div>
  );
}
