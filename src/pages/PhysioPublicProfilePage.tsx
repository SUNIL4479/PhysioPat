import { ArrowLeft, Award, Calendar, CheckCircle2, MapPin, ShieldCheck, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppRoute } from '../components/Navbar';
import { RequestVisitModal } from '../components/RequestVisitModal';
import { SafeAvatar } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AvailabilitySlot, PhysiotherapistSummary } from '../types';

interface DetailedPhysio extends PhysiotherapistSummary {
  availableSlots: AvailabilitySlot[];
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    created_at: string;
    patient_name: string;
  }>;
}

export function PhysioPublicProfilePage({
  physioId,
  navigate,
}: {
  physioId: string;
  navigate: (route: AppRoute) => void;
}) {
  const { user } = useAuth();
  const [physio, setPhysio] = useState<DetailedPhysio | null>(null);
  const [loading, setLoading] = useState(true);
  const [showRequestModal, setShowRequestModal] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiRequest<{ physiotherapist: DetailedPhysio }>(`/physiotherapists/${physioId}`)
      .then((res) => setPhysio(res.physiotherapist))
      .catch(() => setPhysio(null))
      .finally(() => setLoading(false));
  }, [physioId]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (!physio) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900 mb-2">Physiotherapist Profile Unavailable</h1>
        <p className="text-sm text-slate-600 mb-6">This profile may be pending verification or inactive.</p>
        <button
          type="button"
          onClick={() => navigate({ name: 'discover' })}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Back to Discovery
        </button>
      </div>
    );
  }

  const handleRequestClick = () => {
    if (!user) {
      navigate({ name: 'login' });
      return;
    }
    if (user.role !== 'patient') {
      return;
    }
    setShowRequestModal(true);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <button
        type="button"
        onClick={() => navigate({ name: 'discover' })}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to nearby search
      </button>

      {/* Profile Header */}
      <section className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex items-start gap-5">
            <SafeAvatar src={physio.photoUrl} alt={physio.fullName} className="w-24 h-24 rounded-xl object-cover" />
            <div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-teal-800 font-medium mb-1">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Admin-Verified Clinician
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500">Reg: {physio.registrationNumber}</span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900">{physio.fullName}</h1>
              <p className="text-sm text-slate-600 mt-1">
                {physio.specializations.map((s) => s.name).join(' · ')}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-slate-900">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                  {physio.ratingAvg.toFixed(1)} ({physio.reviewCount} reviews)
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{physio.yearsExperience} years experience</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {physio.locality}, {physio.city} (up to {physio.maxTravelKm} km)
                </span>
              </div>
            </div>
          </div>

          <div className="md:text-right shrink-0 flex flex-col md:items-end gap-2">
            <div>
              <p className="text-xs text-slate-500">Initial Home Visit From</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">₹{physio.consultationFeeMin}</p>
            </div>
            {user?.role === 'physiotherapist' || user?.role === 'admin' ? (
              <p className="text-xs text-slate-500">Sign in as a patient to request a home visit.</p>
            ) : (
              <button
                type="button"
                onClick={handleRequestClick}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
              >
                {user ? 'Request Home Visit' : 'Sign In to Request Visit'}
              </button>
            )}
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-slate-100 grid md:grid-cols-3 gap-6">
          <div className="md:col-span-2">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">Clinical Biography</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{physio.bio}</p>
            <p className="text-xs text-slate-500 mt-3">
              Languages: <span className="text-slate-800 font-medium">{physio.languages}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              Working hours: <span className="font-mono text-slate-800">{physio.workingHours}</span>
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 mb-2">Home-Visit Service Zones</h2>
            <ul className="space-y-1.5 text-xs text-slate-600">
              {physio.serviceAreas.map((area, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span>
                    {area.area_name}, {area.city}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">{area.radius_km} km</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Qualifications & Upcoming Open Slots */}
      <div className="grid md:grid-cols-2 gap-6">
        <section className="border border-slate-200 rounded-xl bg-white p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700" /> Academic Qualifications
            </h2>
            <ul className="space-y-3">
              {physio.qualifications.map((q, i) => (
                <li key={i} className="text-sm border-b border-slate-100 last:border-0 pb-2.5 last:pb-0">
                  <p className="font-medium text-slate-900">{q.degree}</p>
                  <p className="text-xs text-slate-500">
                    {q.institution} · <span className="font-mono">{q.year}</span>
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {physio.certifications.length > 0 && (
            <div className="pt-4 border-t border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
                <Award className="w-4 h-4 text-sky-700" /> Clinical Certifications
              </h2>
              <ul className="space-y-2.5">
                {physio.certifications.map((c, i) => (
                  <li key={i} className="text-sm">
                    <p className="font-medium text-slate-900">{c.title}</p>
                    <p className="text-xs text-slate-500">
                      {c.issuer} · <span className="font-mono">{c.year}</span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="border border-slate-200 rounded-xl bg-white p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-1 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-700" /> Available Appointment Slots
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Slots are reserved atomically once you accept a customized quotation.
          </p>
          {physio.availableSlots.length === 0 ? (
            <p className="text-xs text-slate-500">No upcoming open slots listed yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {physio.availableSlots.slice(0, 12).map((slot) => (
                <div
                  key={slot.id}
                  className="border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-slate-50 font-mono tabular-nums"
                >
                  <p className="font-semibold text-slate-900">{slot.slot_date}</p>
                  <p className="text-slate-600">
                    {slot.start_time} - {slot.end_time}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Patient Reviews */}
      <section className="border border-slate-200 rounded-xl bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-4">
          Verified Patient Reviews ({physio.reviews.length})
        </h2>
        {physio.reviews.length === 0 ? (
          <p className="text-sm text-slate-500">No written reviews published yet.</p>
        ) : (
          <div className="space-y-4">
            {physio.reviews.map((rev) => (
              <div key={rev.id} className="pb-4 border-b border-slate-100 last:border-0 last:pb-0">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                  <span className="font-semibold text-slate-900">{rev.patient_name}</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-900">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" /> {rev.rating}/5
                  </span>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed">{rev.comment}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {showRequestModal && (
        <RequestVisitModal
          physio={physio}
          onClose={() => setShowRequestModal(false)}
          onSubmitted={() => {
            setShowRequestModal(false);
            navigate({ name: 'patient-dashboard', tab: 'requests' });
          }}
        />
      )}
    </div>
  );
}
