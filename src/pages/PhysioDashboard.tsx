import {
  Bell,
  Calendar,
  FileText,
  LocateFixed,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { RequestLifecycleStepper } from '../components/RequestLifecycleStepper';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AvailabilitySlot, Booking, NotificationItem, ServiceCategory, VisitRequest } from '../types';

export function PhysioDashboard({ initialTab = 'requests' }: { initialTab?: string }) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'requests' | 'bookings' | 'slots' | 'profile' | 'notifications'>(
    (initialTab as 'requests' | 'bookings' | 'slots' | 'profile' | 'notifications') || 'requests'
  );

  const [requests, setRequests] = useState<VisitRequest[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);

  // Profile & location state
  const [verificationStatus, setVerificationStatus] = useState<string>('pending');
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    bio: '',
    languages: '',
    yearsExperience: 5,
    locality: '',
    city: '',
    state: '',
    baseLat: 12.9784,
    baseLng: 77.6408,
    maxTravelKm: 15,
    homeVisitActive: true,
    consultationFeeMin: 800,
    workingHours: '08:00 - 20:00',
  });
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);
  const [serviceAreas, setServiceAreas] = useState<
    Array<{ id: string; area_name: string; city: string; pin_code: string; radius_km: number }>
  >([]);
  const [verificationDocs, setVerificationDocs] = useState<
    Array<{ id: string; title: string; doc_type: string; status: string; uploaded_at: string }>
  >([]);
  const [verifFile, setVerifFile] = useState<File | null>(null);
  const [verifTitle, setVerifTitle] = useState('State Council Registration Certificate');

  // Quotation modal state
  const [quoteTargetReq, setQuoteTargetReq] = useState<VisitRequest | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    consultationFee: 900,
    perSessionFee: 800,
    estimatedSessions: 6,
    treatmentDuration: '2 weeks',
    sessionFrequency: '3 sessions/week',
    travelCharges: 150,
    proposedSlotId: '',
    recommendations: '',
  });

  // Info request / Reject inputs
  const [infoPromptMap, setInfoPromptMap] = useState<Record<string, string>>({});
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});
  const [completionNotesMap, setCompletionNotesMap] = useState<Record<string, string>>({});

  // Slot creation
  const [newSlot, setNewSlot] = useState({
    slotDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    startTime: '10:00',
    endTime: '11:00',
  });

  // New service area
  const [newArea, setNewArea] = useState({ areaName: '', city: 'Bengaluru', pinCode: '', radiusKm: 10 });

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [reqRes, bookRes, slotRes, notifRes, profRes, catRes] = await Promise.all([
        apiRequest<{ requests: VisitRequest[] }>('/requests'),
        apiRequest<{ bookings: Booking[] }>('/bookings'),
        apiRequest<{ slots: AvailabilitySlot[] }>('/physio/slots'),
        apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
        apiRequest<{
          user: { full_name: string; phone: string };
          profile: Record<string, unknown>;
          serviceAreas: Array<{ id: string; area_name: string; city: string; pin_code: string; radius_km: number }>;
          specializationIds: string[];
          verificationDocs: Array<{ id: string; title: string; doc_type: string; status: string; uploaded_at: string }>;
        }>('/physio/profile'),
        apiRequest<{ categories: ServiceCategory[] }>('/categories'),
      ]);
      setRequests(reqRes.requests || []);
      setBookings(bookRes.bookings || []);
      setSlots(slotRes.slots || []);
      setNotifications(notifRes.notifications || []);
      setUnreadCount(notifRes.unreadCount || 0);
      setCategories(catRes.categories || []);
      if (profRes.profile) {
        const p = profRes.profile;
        setVerificationStatus(String(p.verification_status || 'pending'));
        setProfileForm({
          fullName: profRes.user?.full_name || '',
          phone: profRes.user?.phone || '',
          bio: String(p.bio || ''),
          languages: String(p.languages || ''),
          yearsExperience: Number(p.years_experience || 0),
          locality: String(p.locality || ''),
          city: String(p.city || ''),
          state: String(p.state || ''),
          baseLat: Number(p.base_lat || 12.9716),
          baseLng: Number(p.base_lng || 77.5946),
          maxTravelKm: Number(p.max_travel_km || 15),
          homeVisitActive: Boolean(p.home_visit_active),
          consultationFeeMin: Number(p.consultation_fee_min || 800),
          workingHours: String(p.working_hours || '08:00 - 20:00'),
        });
        setServiceAreas(profRes.serviceAreas || []);
        setSelectedCatIds(profRes.specializationIds || []);
        setVerificationDocs(profRes.verificationDocs || []);
      }
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openSlots = slots.filter((s) => s.status === 'available');

  const handleReviewRequest = async (id: string) => {
    setError('');
    try {
      await apiRequest(`/requests/${id}/review`, { method: 'POST', body: JSON.stringify({}) });
      setMessage('Request moved to Under Review.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRequestInfo = async (id: string) => {
    const note = (infoPromptMap[id] || '').trim();
    if (!note) return;
    setError('');
    try {
      await apiRequest(`/requests/${id}/request-info`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      setMessage('Information request sent to patient.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRejectRequest = async (id: string) => {
    const reason = (rejectReasonMap[id] || '').trim();
    if (!reason) return;
    setError('');
    try {
      await apiRequest(`/requests/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMessage('Request declined.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleOpenAuthorizedDoc = async (docId: string) => {
    setError('');
    try {
      const res = await apiRequest<{ signedUrl: string }>(`/documents/${docId}/signed-url`);
      const fileRes = await fetch(res.signedUrl);
      const blob = await fileRes.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `authorized-record-${docId}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSubmitQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteTargetReq) return;
    setError('');
    try {
      await apiRequest(`/requests/${quoteTargetReq.id}/quotations`, {
        method: 'POST',
        body: JSON.stringify(quoteForm),
      });
      setQuoteTargetReq(null);
      setMessage('Customized quotation sent to patient for approval.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/physio/slots', { method: 'POST', body: JSON.stringify(newSlot) });
      setMessage('Availability slot added.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    setError('');
    try {
      await apiRequest(`/physio/slots/${slotId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/physio/profile', {
        method: 'PUT',
        body: JSON.stringify({ ...profileForm, categoryIds: selectedCatIds }),
      });
      setMessage('Professional profile & service radius updated.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setProfileForm((prev) => ({
        ...prev,
        baseLat: Math.round(pos.coords.latitude * 10000) / 10000,
        baseLng: Math.round(pos.coords.longitude * 10000) / 10000,
      }));
    });
  };

  const handleUploadVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifFile) return;
    setError('');
    const fd = new FormData();
    fd.append('file', verifFile);
    fd.append('title', verifTitle);
    fd.append('docType', 'registration_certificate');
    try {
      await apiRequest('/physio/verification-docs', { method: 'POST', body: fd });
      setVerifFile(null);
      setMessage('Verification credential uploaded for administrator review.');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBookingAction = async (bookingId: string, action: 'start' | 'complete' | 'cancel') => {
    setError('');
    try {
      const body =
        action === 'complete'
          ? { completionNotes: completionNotesMap[bookingId] || 'Home session completed.' }
          : action === 'cancel'
            ? { reason: 'Cancelled by physiotherapist' }
            : {};
      await apiRequest(`/bookings/${bookingId}/${action}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const calculatedTotal =
    quoteForm.consultationFee + quoteForm.perSessionFee * quoteForm.estimatedSessions + quoteForm.travelCharges;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Physiotherapist Practice Workspace</h1>
          <div className="flex items-center gap-2.5 text-xs text-slate-600 mt-1">
            <span>{user?.fullName}</span>
            <span aria-hidden="true">·</span>
            <StatusText status={verificationStatus} />
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-600">Home-visit status:</span>
          <button
            type="button"
            onClick={async () => {
              const next = !profileForm.homeVisitActive;
              setProfileForm((p) => ({ ...p, homeVisitActive: next }));
              await apiRequest('/physio/profile', {
                method: 'PUT',
                body: JSON.stringify({ ...profileForm, homeVisitActive: next, categoryIds: selectedCatIds }),
              });
            }}
            className={`px-3 py-1.5 font-semibold rounded-lg cursor-pointer ${
              profileForm.homeVisitActive
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-700 border border-slate-200'
            }`}
          >
            {profileForm.homeVisitActive ? 'Active for Home Visits' : 'Paused'}
          </button>
        </div>
      </div>

      {verificationStatus !== 'verified' && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <p className="font-semibold">Verification Status: {verificationStatus.toUpperCase()}</p>
              <p className="mt-0.5">
                Your profile will appear in public patient search results once an administrator approves your registration documents.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className="px-3.5 py-1.5 font-semibold bg-white border border-amber-300 rounded-lg shrink-0 cursor-pointer"
          >
            Upload Credentials
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: 'requests', label: `Patient Requests (${requests.length})` },
          { id: 'bookings', label: `Bookings (${bookings.length})` },
          { id: 'slots', label: `Availability (${openSlots.length} open)` },
          { id: 'profile', label: 'Profile, Location & Verification' },
          { id: 'notifications', label: `Notifications (${unreadCount})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{error}</div>}
      {message && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{message}</div>}

      {/* TAB: PATIENT REQUESTS */}
      {tab === 'requests' && (
        <div className="space-y-4">
          {requests.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-8 text-center bg-white text-sm text-slate-600">
              No patient home-visit requests received yet.
            </div>
          ) : (
            requests.map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-xl bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-slate-900">
                        {r.patient_name} — {r.health_condition}
                      </h3>
                      <StatusText status={r.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Reason: {r.reason} · Preferred:{' '}
                      <span className="font-mono">{r.preferred_date} ({r.preferred_time})</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">Visit address: {r.service_address_text}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === 'REQUESTED' && (
                      <button
                        type="button"
                        onClick={() => handleReviewRequest(r.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        Accept for Assessment
                      </button>
                    )}
                    {['REQUESTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'QUOTATION_SENT'].includes(r.status) && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuoteTargetReq(r);
                          setQuoteForm((prev) => ({
                            ...prev,
                            consultationFee: profileForm.consultationFeeMin,
                            proposedSlotId: openSlots[0]?.id || '',
                          }));
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                      >
                        {r.quotations.length > 0 ? 'Revise Quotation' : 'Propose Quotation'}
                      </button>
                    )}
                  </div>
                </div>

                <RequestLifecycleStepper status={r.status} />

                <div className="text-sm text-slate-700 space-y-1">
                  <p>
                    <span className="font-medium text-slate-900">Symptoms:</span> {r.symptoms}
                  </p>
                  {r.medical_history_snapshot && (
                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-slate-800">Authorized Medical Profile:</span> {r.medical_history_snapshot}
                    </p>
                  )}
                  {r.info_response_note && (
                    <p className="text-xs text-teal-800">
                      <span className="font-medium">Patient Clarification:</span> {r.info_response_note}
                    </p>
                  )}
                </div>

                {/* Authorized Medical Documents */}
                {r.authorizedDocuments.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-xs font-medium text-slate-700 mb-2">Patient-Authorized Medical Reports:</p>
                    <div className="flex flex-wrap gap-2">
                      {r.authorizedDocuments.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => handleOpenAuthorizedDoc(doc.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{doc.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Request info / Reject controls */}
                {['REQUESTED', 'UNDER_REVIEW'].includes(r.status) && (
                  <div className="pt-3 border-t border-slate-100 grid md:grid-cols-2 gap-3">
                    <div className="flex gap-2">
                      <input
                        value={infoPromptMap[r.id] || ''}
                        onChange={(e) => setInfoPromptMap({ ...infoPromptMap, [r.id]: e.target.value })}
                        placeholder="Ask patient for X-ray or clarification..."
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleRequestInfo(r.id)}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200 rounded-lg cursor-pointer"
                      >
                        Request Info
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={rejectReasonMap[r.id] || ''}
                        onChange={(e) => setRejectReasonMap({ ...rejectReasonMap, [r.id]: e.target.value })}
                        placeholder="Reason if declining request..."
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleRejectRequest(r.id)}
                        className="px-3 py-1.5 text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200 rounded-lg cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}

                {/* Quotation History */}
                {r.quotations.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">Quotation Version History</p>
                    {r.quotations.map((q) => (
                      <div key={q.id} className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          v{q.version} · {q.estimated_sessions} sessions × ₹{q.per_session_fee} + ₹{q.consultation_fee} consult + ₹{q.travel_charges} travel
                        </span>
                        <div className="flex items-center gap-3">
                          <StatusText status={q.status} />
                          <span className="font-mono font-bold text-slate-900">₹{q.total_estimated_cost}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: BOOKINGS */}
      {tab === 'bookings' && (
        <div className="space-y-4">
          {bookings.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-8 text-center bg-white text-sm text-slate-600">
              No confirmed bookings yet. Once a patient accepts your quotation, the booking appears here.
            </div>
          ) : (
            bookings.map((b) => (
              <div key={b.id} className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-semibold text-slate-900">
                        {b.patient_name} — {b.health_condition}
                      </h3>
                      <StatusText status={b.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      <span className="font-mono">{b.scheduled_date} ({b.scheduled_time})</span> · Agreed Total:{' '}
                      <span className="font-mono font-semibold text-slate-900">₹{b.agreed_total}</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{b.service_address_text}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {b.status === 'CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(b.id, 'start')}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                      >
                        Start Visit
                      </button>
                    )}
                    {(b.status === 'CONFIRMED' || b.status === 'IN_PROGRESS') && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(b.id, 'cancel')}
                        className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {(b.status === 'CONFIRMED' || b.status === 'IN_PROGRESS') && (
                  <div className="flex gap-2 pt-2 border-t border-slate-100">
                    <input
                      value={completionNotesMap[b.id] || ''}
                      onChange={(e) => setCompletionNotesMap({ ...completionNotesMap, [b.id]: e.target.value })}
                      placeholder="Session summary & home exercise notes..."
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleBookingAction(b.id, 'complete')}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      Mark Completed
                    </button>
                  </div>
                )}

                {b.completion_notes && (
                  <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg">Notes: {b.completion_notes}</p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: AVAILABILITY SLOTS */}
      {tab === 'slots' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleAddSlot} className="lg:col-span-4 border border-slate-200 rounded-xl bg-white p-5 space-y-4 self-start">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-700" /> Add Time Slot
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={newSlot.slotDate}
                onChange={(e) => setNewSlot({ ...newSlot, slotDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Time</label>
                <input
                  type="time"
                  required
                  value={newSlot.startTime}
                  onChange={(e) => setNewSlot({ ...newSlot, startTime: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End Time</label>
                <input
                  type="time"
                  required
                  value={newSlot.endTime}
                  onChange={(e) => setNewSlot({ ...newSlot, endTime: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
              Add Open Slot
            </button>
          </form>

          <div className="lg:col-span-8 border border-slate-200 rounded-xl bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-4">Scheduled Appointment Slots</h2>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-[460px] overflow-y-auto">
              {slots.map((s) => (
                <div
                  key={s.id}
                  className="border border-slate-200 rounded-lg p-3 flex items-center justify-between text-xs bg-slate-50"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{s.slot_date}</p>
                    <p className="font-mono text-slate-600">
                      {s.start_time} - {s.end_time}
                    </p>
                    <StatusText status={s.status} />
                  </div>
                  {s.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSlot(s.id)}
                      className="p-1.5 text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                      aria-label="Delete slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: PROFILE, LOCATION & VERIFICATION */}
      {tab === 'profile' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveProfile} className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Clinical Profile & Service Radius</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                <input
                  required
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Biography</label>
              <textarea
                rows={3}
                value={profileForm.bio}
                onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Experience (yrs)</label>
                <input
                  type="number"
                  value={profileForm.yearsExperience}
                  onChange={(e) => setProfileForm({ ...profileForm, yearsExperience: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Min Fee (₹)</label>
                <input
                  type="number"
                  value={profileForm.consultationFeeMin}
                  onChange={(e) => setProfileForm({ ...profileForm, consultationFeeMin: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Max Travel (km)</label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={profileForm.maxTravelKm}
                  onChange={(e) => setProfileForm({ ...profileForm, maxTravelKm: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Locality</label>
                <input
                  value={profileForm.locality}
                  onChange={(e) => setProfileForm({ ...profileForm, locality: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                <input
                  value={profileForm.city}
                  onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Working Hours</label>
                <input
                  value={profileForm.workingHours}
                  onChange={(e) => setProfileForm({ ...profileForm, workingHours: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={profileForm.baseLat}
                  onChange={(e) => setProfileForm({ ...profileForm, baseLat: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  value={profileForm.baseLng}
                  onChange={(e) => setProfileForm({ ...profileForm, baseLng: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={handleUseGps}
                className="py-2 px-3 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5 text-teal-700" /> Use GPS
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Specializations</label>
              <div className="grid sm:grid-cols-2 gap-2">
                {categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCatIds.includes(c.id)}
                      onChange={() =>
                        setSelectedCatIds((prev) => (prev.includes(c.id) ? prev.filter((i) => i !== c.id) : [...prev, c.id]))
                      }
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <button type="submit" className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
              Save Profile & Coordinates
            </button>
          </form>

          <div className="lg:col-span-5 space-y-6">
            {/* Service Areas */}
            <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Service Areas</h2>
              <div className="space-y-2">
                {serviceAreas.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-xs border border-slate-200 rounded-lg px-3 py-2">
                    <span>
                      {a.area_name}, {a.city} ({a.pin_code}) · {a.radius_km} km
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/physio/service-areas/${a.id}`, { method: 'DELETE' });
                        await loadAll();
                      }}
                      className="text-rose-700 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/physio/service-areas', { method: 'POST', body: JSON.stringify(newArea) });
                  setNewArea({ areaName: '', city: 'Bengaluru', pinCode: '', radiusKm: 10 });
                  await loadAll();
                }}
                className="grid grid-cols-3 gap-2 pt-2"
              >
                <input
                  required
                  placeholder="Area"
                  value={newArea.areaName}
                  onChange={(e) => setNewArea({ ...newArea, areaName: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="PIN"
                  value={newArea.pinCode}
                  onChange={(e) => setNewArea({ ...newArea, pinCode: e.target.value })}
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <button type="submit" className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
            </div>

            {/* Verification Documents */}
            <form onSubmit={handleUploadVerification} className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Upload className="w-4 h-4 text-teal-700" /> Verification Credentials
              </h2>
              <input
                value={verifTitle}
                onChange={(e) => setVerifTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="file"
                required
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setVerifFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600"
              />
              <button
                type="submit"
                disabled={!verifFile}
                className="w-full py-2 text-xs font-semibold text-white bg-slate-900 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Upload Credential for Admin Review
              </button>
              {verificationDocs.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  {verificationDocs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between text-xs">
                      <span className="truncate">{d.title}</span>
                      <StatusText status={d.status} />
                    </div>
                  ))}
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-teal-700" /> Practice Notifications
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await apiRequest('/notifications/read-all', { method: 'POST', body: JSON.stringify({}) });
                  await loadAll();
                }}
                className="text-xs text-teal-800 hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{n.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {new Date(n.created_at).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CUSTOMIZED QUOTATION MODAL */}
      {quoteTargetReq && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitQuotation}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-6 space-y-4 my-8 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Propose Customized Quotation</h2>
                <p className="text-xs text-slate-600">
                  For {quoteTargetReq.patient_name} · {quoteTargetReq.health_condition}
                </p>
              </div>
              <button type="button" onClick={() => setQuoteTargetReq(null)} className="text-xs text-slate-500 cursor-pointer">
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Consultation Fee (₹)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={quoteForm.consultationFee}
                  onChange={(e) => setQuoteForm({ ...quoteForm, consultationFee: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Per-Session Fee (₹)</label>
                <input
                  type="number"
                  min={100}
                  required
                  value={quoteForm.perSessionFee}
                  onChange={(e) => setQuoteForm({ ...quoteForm, perSessionFee: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Est. Sessions</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  required
                  value={quoteForm.estimatedSessions}
                  onChange={(e) => setQuoteForm({ ...quoteForm, estimatedSessions: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Duration</label>
                <input
                  required
                  value={quoteForm.treatmentDuration}
                  onChange={(e) => setQuoteForm({ ...quoteForm, treatmentDuration: e.target.value })}
                  placeholder="e.g. 2 weeks"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Frequency</label>
                <input
                  required
                  value={quoteForm.sessionFrequency}
                  onChange={(e) => setQuoteForm({ ...quoteForm, sessionFrequency: e.target.value })}
                  placeholder="e.g. 3/week"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Travel Charges (₹)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={quoteForm.travelCharges}
                  onChange={(e) => setQuoteForm({ ...quoteForm, travelCharges: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Propose Appointment Slot</label>
              <select
                required
                value={quoteForm.proposedSlotId}
                onChange={(e) => setQuoteForm({ ...quoteForm, proposedSlotId: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
              >
                {openSlots.length === 0 ? (
                  <option value="">No open slots — add slots first</option>
                ) : (
                  openSlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.slot_date} · {s.start_time} - {s.end_time}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Clinical Recommendations & Plan Notes</label>
              <textarea
                rows={3}
                value={quoteForm.recommendations}
                onChange={(e) => setQuoteForm({ ...quoteForm, recommendations: e.target.value })}
                placeholder="Outline assessment plan, home precautions, and expected milestones..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">Total Estimated Package</span>
              <span className="text-lg font-bold font-mono tabular-nums text-slate-900">₹{calculatedTotal}</span>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuoteTargetReq(null)}
                className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!quoteForm.proposedSlotId}
                className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Send Quotation to Patient
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
