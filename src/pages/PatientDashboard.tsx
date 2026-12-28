import {
  Bell,
  CalendarCheck,
  FileText,
  MapPin,
  Plus,
  Star,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from '../components/Navbar';
import { RequestLifecycleStepper } from '../components/RequestLifecycleStepper';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { Booking, MedicalDocument, NotificationItem, VisitRequest } from '../types';

interface PatientAddress {
  id: string;
  label: string;
  address_line: string;
  locality: string;
  city: string;
  state: string;
  pin_code: string;
  is_default: number;
}

export function PatientDashboard({
  initialTab = 'requests',
  navigate,
}: {
  initialTab?: string;
  navigate: (route: AppRoute) => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState<'requests' | 'bookings' | 'documents' | 'profile' | 'notifications'>(
    (initialTab as 'requests' | 'bookings' | 'documents' | 'profile' | 'notifications') || 'requests'
  );

  const [requests, setRequests] = useState<VisitRequest[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [documents, setDocuments] = useState<MedicalDocument[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [requestFilter, setRequestFilter] = useState<string>('all');
  const [infoResponseMap, setInfoResponseMap] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  // Document upload state
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<'medical_report' | 'prescription' | 'xray' | 'mri' | 'other'>('medical_report');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Profile & Addresses state
  const [profileForm, setProfileForm] = useState({
    fullName: user?.fullName || '',
    phone: '',
    dob: '',
    gender: '',
    medicalHistory: '',
    existingConditions: '',
    allergies: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });
  const [addresses, setAddresses] = useState<PatientAddress[]>([]);
  const [newAddress, setNewAddress] = useState({
    label: 'Parents Home',
    addressLine: '',
    locality: '',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '',
  });

  // Review modal state
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [reqRes, bookRes, docRes, notifRes, profRes] = await Promise.all([
        apiRequest<{ requests: VisitRequest[] }>('/requests'),
        apiRequest<{ bookings: Booking[] }>('/bookings'),
        apiRequest<{ documents: MedicalDocument[] }>('/documents'),
        apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
        apiRequest<{
          user: { full_name: string; phone: string };
          profile: Record<string, string>;
          addresses: PatientAddress[];
        }>('/patient/profile'),
      ]);
      setRequests(reqRes.requests || []);
      setBookings(bookRes.bookings || []);
      setDocuments(docRes.documents || []);
      setNotifications(notifRes.notifications || []);
      setUnreadCount(notifRes.unreadCount || 0);
      setAddresses(profRes.addresses || []);
      if (profRes.user && profRes.profile) {
        setProfileForm({
          fullName: profRes.user.full_name || '',
          phone: profRes.user.phone || '',
          dob: profRes.profile.dob || '',
          gender: profRes.profile.gender || '',
          medicalHistory: profRes.profile.medical_history || '',
          existingConditions: profRes.profile.existing_conditions || '',
          allergies: profRes.profile.allergies || '',
          emergencyContactName: profRes.profile.emergency_contact_name || '',
          emergencyContactPhone: profRes.profile.emergency_contact_phone || '',
        });
      }
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAcceptQuotation = async (quoteId: string) => {
    setActionError('');
    setActionMessage('');
    try {
      const res = await apiRequest<{ bookingId: string; scheduledDate: string; scheduledTime: string }>(
        `/quotations/${quoteId}/accept`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setActionMessage(`Booking confirmed for ${res.scheduledDate} (${res.scheduledTime}).`);
      await loadAll();
      setTab('bookings');
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleRejectQuotation = async (quoteId: string) => {
    setActionError('');
    try {
      await apiRequest(`/quotations/${quoteId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Requesting revised schedule or pricing' }),
      });
      setActionMessage('Quotation declined.');
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleRespondInfo = async (requestId: string) => {
    const note = (infoResponseMap[requestId] || '').trim();
    if (!note) return;
    setActionError('');
    try {
      await apiRequest(`/requests/${requestId}/respond-info`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      setActionMessage('Additional details sent to physiotherapist.');
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setActionError('');
    try {
      await apiRequest(`/requests/${requestId}/cancel`, { method: 'POST', body: JSON.stringify({}) });
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setUploading(true);
    setActionError('');
    try {
      const fd = new FormData();
      fd.append('file', docFile);
      fd.append('title', docTitle || docFile.name);
      fd.append('docType', docType);
      await apiRequest('/documents/upload', { method: 'POST', body: fd });
      setDocTitle('');
      setDocFile(null);
      setActionMessage('Medical document uploaded to your private vault.');
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleViewSignedDoc = async (docId: string) => {
    try {
      const res = await apiRequest<{ signedUrl: string }>(`/documents/${docId}/signed-url`);
      const fileRes = await fetch(res.signedUrl);
      const blob = await fileRes.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `medical-doc-${docId}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    await apiRequest(`/documents/${docId}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleCancelBooking = async (bookingId: string) => {
    setActionError('');
    try {
      await apiRequest(`/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by patient from dashboard' }),
      });
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      await apiRequest(`/bookings/${reviewBookingId}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setReviewBookingId(null);
      setReviewComment('');
      setActionMessage('Thank you. Your verified review has been published.');
      await loadAll();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    await apiRequest('/patient/profile', {
      method: 'PUT',
      body: JSON.stringify(profileForm),
    });
    setActionMessage('Patient profile & medical history saved.');
    await loadAll();
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/patient/addresses', {
      method: 'POST',
      body: JSON.stringify(newAddress),
    });
    setNewAddress({ label: 'Home 2', addressLine: '', locality: '', city: 'Bengaluru', state: 'Karnataka', pinCode: '' });
    await loadAll();
  };

  const filteredRequests = requests.filter((r) => {
    if (requestFilter === 'all') return true;
    if (requestFilter === 'quotations') return r.status === 'QUOTATION_SENT';
    if (requestFilter === 'action') return r.status === 'ADDITIONAL_INFORMATION_REQUIRED';
    return r.status === requestFilter;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Dashboard</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Signed in as {user?.fullName} · {user?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate({ name: 'discover' })}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap self-start cursor-pointer"
        >
          Find Nearby Physiotherapists
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <p className="text-xs text-slate-500">Active Requests</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {requests.filter((r) => !['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'].includes(r.status)).length}
          </p>
        </div>
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <p className="text-xs text-slate-500">Pending Quotations</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-1">
            {requests.filter((r) => r.status === 'QUOTATION_SENT').length}
          </p>
        </div>
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <p className="text-xs text-slate-500">Confirmed Bookings</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'IN_PROGRESS').length}
          </p>
        </div>
        <div className="border border-slate-200 rounded-xl p-4 bg-white">
          <p className="text-xs text-slate-500">Private Medical Docs</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">{documents.length}</p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { id: 'requests', label: 'Visit Requests & Quotations' },
          { id: 'bookings', label: 'Bookings' },
          { id: 'documents', label: 'Medical Documents' },
          { id: 'profile', label: 'Profile & Addresses' },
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

      {actionError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{actionError}</div>}
      {actionMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{actionMessage}</div>
      )}

      {/* TAB: REQUESTS & QUOTATIONS */}
      {tab === 'requests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {[
              { id: 'all', label: 'All' },
              { id: 'REQUESTED', label: 'Pending' },
              { id: 'UNDER_REVIEW', label: 'Under Review' },
              { id: 'action', label: 'Info Requested' },
              { id: 'quotations', label: 'Quotations Received' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setRequestFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                  requestFilter === f.id
                    ? 'border-teal-700 bg-teal-50 text-teal-900 font-medium'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-8 text-center bg-white">
              <p className="text-sm font-semibold text-slate-900 mb-1">No visit requests in this view</p>
              <p className="text-xs text-slate-600 mb-4">
                Search for a verified physiotherapist nearby to request your first home visit.
              </p>
              <button
                type="button"
                onClick={() => navigate({ name: 'discover' })}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
              >
                Find Physiotherapists
              </button>
            </div>
          ) : (
            filteredRequests.map((reqItem) => (
              <div key={reqItem.id} className="border border-slate-200 rounded-xl bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-slate-900">{reqItem.health_condition}</h3>
                      <StatusText status={reqItem.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Clinician: <span className="font-medium text-slate-900">{reqItem.physio_name}</span>
                      {' · '}
                      Preferred: <span className="font-mono">{reqItem.preferred_date} ({reqItem.preferred_time})</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">{reqItem.service_address_text}</p>
                  </div>

                  {['REQUESTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'QUOTATION_SENT'].includes(reqItem.status) && (
                    <button
                      type="button"
                      onClick={() => handleCancelRequest(reqItem.id)}
                      className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg self-start cursor-pointer"
                    >
                      Cancel Request
                    </button>
                  )}
                </div>

                <RequestLifecycleStepper status={reqItem.status} />

                <p className="text-sm text-slate-700">{reqItem.symptoms}</p>

                {reqItem.authorizedDocuments.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Authorized reports: {reqItem.authorizedDocuments.map((d) => d.title).join(', ')}
                  </p>
                )}

                {reqItem.status === 'ADDITIONAL_INFORMATION_REQUIRED' && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-2.5">
                    <p className="text-xs font-semibold text-amber-900">
                      Clinician Question: {reqItem.info_request_note}
                    </p>
                    <div className="flex gap-2">
                      <input
                        value={infoResponseMap[reqItem.id] || ''}
                        onChange={(e) => setInfoResponseMap({ ...infoResponseMap, [reqItem.id]: e.target.value })}
                        placeholder="Provide requested clinical clarification..."
                        className="flex-1 px-3 py-2 text-xs border border-amber-300 rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleRespondInfo(reqItem.id)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
                      >
                        Send Response
                      </button>
                    </div>
                  </div>
                )}

                {reqItem.rejection_reason && (
                  <p className="text-xs text-rose-700">Decline note: {reqItem.rejection_reason}</p>
                )}

                {/* Quotations */}
                {reqItem.quotations.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {reqItem.quotations.map((q) => (
                      <div key={q.id} className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs">
                            <span className="font-semibold text-slate-900">Quotation v{q.version}</span>
                            <span className="mx-2 text-slate-400">·</span>
                            <span className="text-slate-600">
                              {q.estimated_sessions} sessions · {q.session_frequency} · {q.treatment_duration}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <StatusText status={q.status} />
                            <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                              ₹{q.total_estimated_cost}
                            </span>
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-3 gap-2 text-xs text-slate-600 font-mono tabular-nums">
                          <span>Consultation: ₹{q.consultation_fee}</span>
                          <span>Per session: ₹{q.per_session_fee}</span>
                          <span>Travel: ₹{q.travel_charges}</span>
                        </div>

                        {q.recommendations && (
                          <p className="text-xs text-slate-700">Recommendations: {q.recommendations}</p>
                        )}

                        {q.status === 'sent' && (
                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleRejectQuotation(q.id)}
                              className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                            >
                              Decline Quotation
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAcceptQuotation(q.id)}
                              className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                            >
                              Accept Quotation & Confirm Booking
                            </button>
                          </div>
                        )}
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
              No confirmed bookings yet. Accept a quotation from your Visit Requests tab to confirm a visit.
            </div>
          ) : (
            bookings.map((b) => (
              <div key={b.id} className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-base font-semibold text-slate-900">{b.health_condition}</h3>
                      <StatusText status={b.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Physiotherapist: <span className="font-medium text-slate-900">{b.physio_name}</span>
                      {' · '}
                      <span className="font-mono tabular-nums">{b.scheduled_date} ({b.scheduled_time})</span>
                      {' · '}
                      <span className="font-mono tabular-nums font-semibold text-slate-900">₹{b.agreed_total}</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-1">{b.service_address_text}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    {b.status === 'CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() => handleCancelBooking(b.id)}
                        className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                      >
                        Cancel Booking
                      </button>
                    )}
                    {b.status === 'COMPLETED' && !b.review_id && (
                      <button
                        type="button"
                        onClick={() => setReviewBookingId(b.id)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                      >
                        Rate & Review Visit
                      </button>
                    )}
                  </div>
                </div>

                {b.completion_notes && (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    Clinician Visit Notes: {b.completion_notes}
                  </p>
                )}

                {b.review_id && (
                  <p className="text-xs text-slate-700 flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    <span className="font-mono font-semibold">{b.review_rating}/5</span> — {b.review_comment}
                  </p>
                )}
              </div>
            ))
          )}

          {reviewBookingId && (
            <form onSubmit={handleSubmitReview} className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Submit Verified Visit Review</h3>
              <div className="flex items-center gap-3 text-xs">
                <label className="font-medium text-slate-700">Rating:</label>
                <select
                  value={reviewRating}
                  onChange={(e) => setReviewRating(Number(e.target.value))}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} Stars
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share your experience regarding punctuality, clinical guidance, and home session quality..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewBookingId(null)}
                  className="px-3 py-1.5 text-xs bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
                  Publish Review
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB: MEDICAL DOCUMENTS VAULT */}
      {tab === 'documents' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleUploadDocument} className="lg:col-span-5 border border-slate-200 rounded-xl bg-white p-5 space-y-4 self-start">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Upload className="w-4 h-4 text-teal-700" /> Upload Medical Document
            </h2>
            <p className="text-xs text-slate-600">
              Files are stored privately and shared only with physiotherapists you explicitly authorize per request. Accepted: PDF, PNG, JPEG, WEBP (max 10MB).
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Title</label>
              <input
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g., Right Knee MRI Report"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Category</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as typeof docType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="medical_report">Medical Report</option>
                <option value="prescription">Prescription</option>
                <option value="xray">X-Ray Scan</option>
                <option value="mri">MRI Scan</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select File</label>
              <input
                type="file"
                required
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-800 file:font-medium"
              />
            </div>
            <button
              type="submit"
              disabled={uploading || !docFile}
              className="w-full py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {uploading ? 'Encrypting & Uploading...' : 'Upload to Private Vault'}
            </button>
          </form>

          <div className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Your Private Medical Documents</h2>
            {documents.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No medical documents uploaded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {documents.map((doc) => (
                  <div key={doc.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{doc.title}</p>
                        <p className="text-xs text-slate-500">
                          {doc.doc_type.replace('_', ' ')} · <span className="font-mono tabular-nums">{Math.round(doc.file_size / 1024)} KB</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleViewSignedDoc(doc.id)}
                        className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                      >
                        Download
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(doc.id)}
                        className="p-1.5 text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                        aria-label="Delete document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: PROFILE & MULTIPLE ADDRESSES */}
      {tab === 'profile' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveProfile} className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-teal-700" /> Personal & Medical Profile
            </h2>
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Medical History</label>
              <textarea
                rows={2}
                value={profileForm.medicalHistory}
                onChange={(e) => setProfileForm({ ...profileForm, medicalHistory: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Existing Conditions</label>
                <input
                  value={profileForm.existingConditions}
                  onChange={(e) => setProfileForm({ ...profileForm, existingConditions: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Allergies</label>
                <input
                  value={profileForm.allergies}
                  onChange={(e) => setProfileForm({ ...profileForm, allergies: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Emergency Contact Name</label>
                <input
                  value={profileForm.emergencyContactName}
                  onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Emergency Contact Phone</label>
                <input
                  value={profileForm.emergencyContactPhone}
                  onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button type="submit" className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer">
              Save Medical Profile
            </button>
          </form>

          <div className="lg:col-span-5 border border-slate-200 rounded-xl bg-white p-5 space-y-4 self-start">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-teal-700" /> Saved Visit Addresses
            </h2>
            <div className="space-y-2.5">
              {addresses.map((a) => (
                <div key={a.id} className="p-3 border border-slate-200 rounded-lg text-xs">
                  <p className="font-semibold text-slate-900">{a.label}</p>
                  <p className="text-slate-600 mt-0.5">
                    {a.address_line}, {a.locality}, {a.city} — <span className="font-mono">{a.pin_code}</span>
                  </p>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddAddress} className="pt-3 border-t border-slate-200 space-y-2.5">
              <p className="text-xs font-semibold text-slate-900 flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Another Address
              </p>
              <input
                required
                placeholder="Label (e.g., Parents Home)"
                value={newAddress.label}
                onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Address line"
                value={newAddress.addressLine}
                onChange={(e) => setNewAddress({ ...newAddress, addressLine: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Locality"
                  value={newAddress.locality}
                  onChange={(e) => setNewAddress({ ...newAddress, locality: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="City"
                  value={newAddress.city}
                  onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="PIN"
                  value={newAddress.pinCode}
                  onChange={(e) => setNewAddress({ ...newAddress, pinCode: e.target.value })}
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <button type="submit" className="w-full py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                Save Address
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-teal-700" /> Notifications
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
                <div key={n.id} className={`py-3 flex items-start justify-between gap-4 ${n.is_read ? 'opacity-75' : ''}`}>
                  <div>
                    <p className="text-sm font-medium text-slate-900 flex items-center gap-2">
                      <CalendarCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      {n.title}
                    </p>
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
    </div>
  );
}
