import { ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AuthUser } from '../types';

export function AdminDashboard() {
  const { user, setSession, login } = useAuth();
  const [bootstrapStatus, setBootstrapStatus] = useState<{ claimed: boolean; passcodeConfigured: boolean } | null>(null);

  // First-run admin claim form
  const [claimForm, setClaimForm] = useState({
    fullName: 'Platform Administrator',
    email: 'admin@physioconnect.in',
    password: '',
    passcode: '',
  });
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [authError, setAuthError] = useState('');

  // Admin workspace data
  const [tab, setTab] = useState<'verifications' | 'users' | 'categories' | 'bookings' | 'complaints' | 'reviews' | 'audit'>(
    'verifications'
  );
  const [stats, setStats] = useState<Record<string, number>>({});
  const [pendingPhysios, setPendingPhysios] = useState<Array<Record<string, unknown>>>([]);
  const [usersList, setUsersList] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; slug: string; description: string }>>([]);
  const [bookingsList, setBookingsList] = useState<Array<Record<string, unknown>>>([]);
  const [complaints, setComplaints] = useState<Array<Record<string, unknown>>>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [newCategory, setNewCategory] = useState({ name: '', description: '' });
  const [message, setMessage] = useState('');

  useEffect(() => {
    apiRequest<{ claimed: boolean; passcodeConfigured: boolean }>('/admin/bootstrap-status')
      .then(setBootstrapStatus)
      .catch(() => {});
  }, []);

  const loadAdminData = useCallback(async () => {
    if (user?.role !== 'admin') return;
    try {
      const [sRes, pRes, uRes, cRes, bRes, cmpRes, rRes, aRes] = await Promise.all([
        apiRequest<{ stats: Record<string, number> }>('/admin/stats'),
        apiRequest<{ physiotherapists: Array<Record<string, unknown>> }>('/admin/physios/pending'),
        apiRequest<{ users: Array<Record<string, unknown>> }>('/admin/users'),
        apiRequest<{ categories: Array<{ id: string; name: string; slug: string; description: string }> }>('/categories'),
        apiRequest<{ bookings: Array<Record<string, unknown>> }>('/admin/bookings'),
        apiRequest<{ complaints: Array<Record<string, unknown>> }>('/admin/complaints'),
        apiRequest<{ reviews: Array<Record<string, unknown>> }>('/admin/reviews'),
        apiRequest<{ logs: Array<Record<string, unknown>> }>('/admin/audit-logs'),
      ]);
      setStats(sRes.stats || {});
      setPendingPhysios(pRes.physiotherapists || []);
      setUsersList(uRes.users || []);
      setCategories(cRes.categories || []);
      setBookingsList(bRes.bookings || []);
      setComplaints(cmpRes.complaints || []);
      setReviews(rRes.reviews || []);
      setAuditLogs(aRes.logs || []);
    } catch {
      // handled gracefully
    }
  }, [user]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await apiRequest<{
        user: AuthUser;
        accessToken: string;
        refreshToken: string;
      }>('/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify(claimForm),
      });
      setSession(res.user, res.accessToken, res.refreshToken);
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const logged = await login(loginForm.email, loginForm.password);
      if (logged.role !== 'admin') {
        setAuthError('This account does not have administrator privileges.');
      }
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  if (user?.role !== 'admin') {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8">
          <div className="flex items-center gap-2 text-teal-800 text-xs font-semibold mb-2">
            <ShieldCheck className="w-4 h-4" /> Administrator Access
          </div>
          {bootstrapStatus && !bootstrapStatus.claimed ? (
            <>
              <h1 className="text-xl font-bold text-slate-900 mb-1">Claim Administrator Workspace</h1>
              <p className="text-xs text-slate-600 mb-5">
                First-run setup: create the primary administrator account for PhysioConnect. Once claimed, this setup route locks permanently.
              </p>
              {authError && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{authError}</div>}
              <form onSubmit={handleClaimAdmin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Administrator Name</label>
                  <input
                    required
                    value={claimForm.fullName}
                    onChange={(e) => setClaimForm({ ...claimForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={claimForm.email}
                    onChange={(e) => setClaimForm({ ...claimForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Choose Strong Password (min 8 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={claimForm.password}
                    onChange={(e) => setClaimForm({ ...claimForm, password: e.target.value })}
                    placeholder="Choose your admin password"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                {bootstrapStatus.passcodeConfigured && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Bootstrap Passcode</label>
                    <input
                      type="password"
                      required
                      value={claimForm.passcode}
                      onChange={(e) => setClaimForm({ ...claimForm, passcode: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer">
                  Claim & Open Admin Dashboard
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-xl font-bold text-slate-900 mb-1">Administrator Sign In</h1>
              <p className="text-xs text-slate-600 mb-5">Sign in with your administrator credentials.</p>
              {authError && <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{authError}</div>}
              <form onSubmit={handleAdminLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Admin Email</label>
                  <input
                    type="email"
                    required
                    value={loginForm.email}
                    onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={loginForm.password}
                    onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer">
                  Sign In to Admin
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Administrator Console</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Credential verification, platform governance, and audit logs. Patient medical documents remain strictly private to patients and authorized clinicians.
        </p>
      </div>

      {/* Platform Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Patients', val: stats.patients ?? 0 },
          { label: 'Verified Physios', val: stats.verifiedPhysios ?? 0 },
          { label: 'Pending Review', val: stats.pendingPhysios ?? 0 },
          { label: 'Active Requests', val: stats.activeRequests ?? 0 },
          { label: 'Total Bookings', val: stats.totalBookings ?? 0 },
          { label: 'Open Complaints', val: stats.openComplaints ?? 0 },
        ].map((s) => (
          <div key={s.label} className="border border-slate-200 rounded-xl p-4 bg-white">
            <p className="text-[11px] text-slate-500">{s.label}</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">{s.val}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: 'verifications', label: 'Credential Verification' },
          { id: 'users', label: 'Users' },
          { id: 'categories', label: 'Specializations' },
          { id: 'bookings', label: 'Bookings' },
          { id: 'complaints', label: 'Complaints' },
          { id: 'reviews', label: 'Reviews' },
          { id: 'audit', label: 'Audit Logs' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {message && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{message}</div>}

      {/* CREDENTIAL VERIFICATION */}
      {tab === 'verifications' && (
        <div className="space-y-4">
          {pendingPhysios.map((p) => {
            const id = String(p.user_id);
            const quals = (p.qualifications as Array<{ degree: string; institution: string; year: number }>) || [];
            const docs = (p.verificationDocs as Array<{ id: string; title: string; status: string }>) || [];
            return (
              <div key={id} className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-semibold text-slate-900">{String(p.full_name)}</h3>
                      <StatusText status={String(p.verification_status)} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Reg: <span className="font-mono">{String(p.registration_number)}</span> · {String(p.locality)}, {String(p.city)} ·{' '}
                      <span className="font-mono">{String(p.years_experience)} yrs</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/physios/${id}/verify`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'verified', notes: 'Credentials verified by administrator' }),
                        });
                        setMessage(`${String(p.full_name)} approved and listed publicly.`);
                        await loadAdminData();
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/physios/${id}/verify`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'rejected', notes: 'Registration documentation incomplete' }),
                        });
                        setMessage(`${String(p.full_name)} marked rejected.`);
                        await loadAdminData();
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  Qualifications: {quals.map((q) => `${q.degree} (${q.institution}, ${q.year})`).join(' · ')}
                </p>
                {docs.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {docs.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ signedUrl: string }>(`/admin/physios/${id}/verification-docs/${d.id}/signed-url`);
                          const fileRes = await fetch(res.signedUrl);
                          const blob = await fileRes.blob();
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = `verification-${d.id}`;
                          document.body.appendChild(link);
                          link.click();
                          link.remove();
                        }}
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer"
                      >
                        Inspect {d.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* USERS */}
      {tab === 'users' && (
        <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Name</th>
                <th className="py-3 px-4 font-semibold">Email</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersList.map((u) => {
                const uid = String(u.id);
                const suspended = u.status === 'suspended';
                return (
                  <tr key={uid} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{String(u.full_name)}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{String(u.email)}</td>
                    <td className="py-3 px-4 text-slate-700 capitalize">{String(u.role)}</td>
                    <td className="py-3 px-4">
                      <StatusText status={String(u.status)} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/admin/users/${uid}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ status: suspended ? 'active' : 'suspended' }),
                            });
                            await loadAdminData();
                          }}
                          className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                        >
                          {suspended ? 'Reactivate' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* CATEGORIES */}
      {tab === 'categories' && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-2">
            <h2 className="text-base font-semibold text-slate-900 mb-3">Active Specializations</h2>
            {categories.map((c) => (
              <div key={c.id} className="p-3 border border-slate-200 rounded-lg text-xs">
                <p className="font-semibold text-slate-900">{c.name}</p>
                <p className="text-slate-600 mt-0.5">{c.description}</p>
              </div>
            ))}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/admin/categories', { method: 'POST', body: JSON.stringify(newCategory) });
              setNewCategory({ name: '', description: '' });
              setMessage('Specialization category added.');
              await loadAdminData();
            }}
            className="border border-slate-200 rounded-xl bg-white p-5 space-y-3 self-start"
          >
            <h2 className="text-base font-semibold text-slate-900">Add Specialization Category</h2>
            <input
              required
              placeholder="Category name (e.g., Pediatric Physiotherapy)"
              value={newCategory.name}
              onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <textarea
              rows={2}
              placeholder="Short clinical scope description"
              value={newCategory.description}
              onChange={(e) => setNewCategory({ ...newCategory, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
              Add Specialization
            </button>
          </form>
        </div>
      )}

      {/* BOOKINGS */}
      {tab === 'bookings' && (
        <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Date & Slot</th>
                <th className="py-3 px-4 font-semibold">Patient</th>
                <th className="py-3 px-4 font-semibold">Physiotherapist</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Agreed Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookingsList.map((b) => (
                <tr key={String(b.id)}>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    {String(b.scheduled_date)} · {String(b.scheduled_time)}
                  </td>
                  <td className="py-3 px-4">{String(b.patient_name)}</td>
                  <td className="py-3 px-4">{String(b.physio_name)}</td>
                  <td className="py-3 px-4">
                    <StatusText status={String(b.status)} />
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">₹{String(b.agreed_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* COMPLAINTS */}
      {tab === 'complaints' && (
        <div className="space-y-3">
          {complaints.length === 0 ? (
            <div className="border border-slate-200 rounded-xl bg-white p-8 text-center text-xs text-slate-500">
              No complaints filed.
            </div>
          ) : (
            complaints.map((c) => (
              <div key={String(c.id)} className="border border-slate-200 rounded-xl bg-white p-5 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{String(c.subject)}</h3>
                    <StatusText status={String(c.status)} />
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{String(c.description)}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Reported by {String(c.reporter_name)}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/admin/complaints/${String(c.id)}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status: 'resolved', adminNotes: 'Reviewed and resolved' }),
                    });
                    await loadAdminData();
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-teal-50 text-teal-800 rounded-lg cursor-pointer"
                >
                  Mark Resolved
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* REVIEWS */}
      {tab === 'reviews' && (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={String(r.id)} className="border border-slate-200 rounded-xl bg-white p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  {String(r.patient_name)} → {String(r.physio_name)} ·{' '}
                  <span className="font-mono">{String(r.rating)}/5</span>
                </p>
                <p className="text-xs text-slate-600 mt-1">{String(r.comment)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusText status={String(r.moderation_status)} />
                <button
                  type="button"
                  onClick={async () => {
                    const next = r.moderation_status === 'approved' ? 'hidden' : 'approved';
                    await apiRequest(`/admin/reviews/${String(r.id)}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ moderationStatus: next }),
                    });
                    await loadAdminData();
                  }}
                  className="px-3 py-1 text-xs border border-slate-200 rounded-lg cursor-pointer"
                >
                  {r.moderation_status === 'approved' ? 'Hide' : 'Approve'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Timestamp</th>
                <th className="py-3 px-4 font-semibold">Actor</th>
                <th className="py-3 px-4 font-semibold">Action</th>
                <th className="py-3 px-4 font-semibold">Resource</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={String(log.id)}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                    {new Date(String(log.created_at)).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4">{String(log.actor_email || log.actor_role || 'system')}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-900">{String(log.action)}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-600">
                    {String(log.resource_type)} {log.resource_id ? `· ${String(log.resource_id).slice(0, 8)}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
