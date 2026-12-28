import { ArrowRight, CheckCircle2, MapPin, ShieldAlert, ShieldCheck, Star } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { AppRoute } from '../components/Navbar';
import { SafeAvatar } from '../components/StatusText';
import { apiRequest } from '../lib/api';
import type { PhysiotherapistSummary } from '../types';

export function LandingPage({
  navigate,
  onSearchLocality,
  onSelectSpecialty,
}: {
  navigate: (route: AppRoute) => void;
  onSearchLocality: (query: string) => void;
  onSelectSpecialty?: (slug: string) => void;
}) {
  const [searchText, setSearchText] = useState('');
  const [featured, setFeatured] = useState<PhysiotherapistSummary[]>([]);

  useEffect(() => {
    apiRequest<{ items: PhysiotherapistSummary[] }>('/physiotherapists/nearby?limit=4&sort=rating')
      .then((res) => setFeatured(res.items || []))
      .catch(() => {});
  }, []);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchLocality(searchText.trim());
    navigate({ name: 'discover' });
  };

  const openSpecialty = (slug: string) => {
    onSelectSpecialty?.(slug);
    navigate({ name: 'discover' });
  };

  return (
    <div className="bg-white">
      {/* Editorial Hero Split */}
      <section className="relative overflow-hidden border-b border-slate-100">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-gradient-to-b from-slate-50 via-teal-50/25 to-white"
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-12 lg:pt-16 lg:pb-16">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <p className="text-xs font-semibold tracking-wide text-teal-800 mb-3">
                Verified Home-Visit Physiotherapy · Bengaluru, Mumbai & Delhi NCR
              </p>
              <h1
                className="font-bold tracking-tight text-slate-900 leading-[1.06] mb-5"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
              >
                Qualified physiotherapy care delivered at home.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-7">
                Discover credential-verified physiotherapists within your locality, share medical reports privately under your consent, and approve a transparent treatment quotation before confirming any booking.
              </p>

              <form onSubmit={handleQuickSearch} className="flex flex-col sm:flex-row gap-2.5 max-w-xl mb-5">
                <div className="relative flex-1">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Enter locality, city, or PIN (e.g., Indiranagar, 400050)"
                    className="w-full pl-10 pr-4 py-3 text-sm border border-slate-300 rounded-lg bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Find Physiotherapists</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span>Popular areas:</span>
                {['Indiranagar', 'Koramangala', 'Bandra West', 'Saket'].map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      onSearchLocality(loc);
                      navigate({ name: 'discover' });
                    }}
                    className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
                  >
                    {loc}
                  </button>
                ))}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6"
            >
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 shadow-sm">
                <img
                  src="/src/assets/images/hero_home_physio_1795715751001.jpg"
                  alt="Physiotherapist guiding a patient through shoulder mobility rehabilitation exercises at home"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent text-white">
                  <p className="text-xs font-medium text-teal-200">
                    Home Rehabilitation · Clinical Mobility Assessment
                  </p>
                  <p className="text-sm font-medium text-white/95 mt-1 max-w-md">
                    One-on-one recovery sessions tailored to your home environment with itemized pre-visit quotations.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* 4-Column Safeguard & Architecture Strip */}
          <div className="mt-12 pt-8 border-t border-slate-200 grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Credential Review</p>
              <p className="text-base font-semibold text-slate-900">100% Admin-Verified</p>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Degrees and council registration numbers checked prior to public listing.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Spatial Matching</p>
              <p className="text-base font-semibold text-slate-900 font-mono tabular-nums">10 / 25 / 50 km</p>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Clinician travel radius and approximate distance validated per query.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Pricing Transparency</p>
              <p className="text-base font-semibold text-slate-900">Quotation Before Booking</p>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Inspect consultation, per-session, and travel fees before locking a slot.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Medical Privacy</p>
              <p className="text-base font-semibold text-slate-900">Consent-Gated Vault</p>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Reports stay private unless explicitly authorized per visit request.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Asymmetric Clinical Specialties Bento */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-2">
              Specialized home-care programs
            </h2>
            <p className="text-sm text-slate-600">
              Select a clinical focus area to filter verified physiotherapists available near your home.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openSpecialty('')}
            className="text-sm font-semibold text-teal-800 hover:text-teal-900 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <span>Explore all specialties</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          {/* Marquee 2-column capability card */}
          <button
            type="button"
            onClick={() => openSpecialty('orthopedic')}
            className="md:col-span-2 text-left border border-slate-200 rounded-2xl bg-slate-50/70 hover:bg-slate-50 hover:border-slate-300 p-7 transition-colors flex flex-col justify-between cursor-pointer group"
          >
            <div>
              <p className="text-xs font-mono text-teal-800 mb-2">01. Orthopedic & Post-Surgical Recovery</p>
              <h3 className="text-xl font-bold text-slate-900 mb-2">
                Joint replacement, spine stabilization & fracture rehabilitation
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                Structured home mobilization following total knee arthroplasty, hip surgery, rotator cuff repair, and chronic lumbar or cervical disc pain—bringing clinic-grade manual therapy directly to your bedside.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-700 font-medium">
              <span>Knee Arthroplasty · Sciatica · Frozen Shoulder · Post-Op Care</span>
              <span className="text-teal-800 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Filter specialists <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openSpecialty('sports')}
            className="text-left border border-slate-200 rounded-2xl bg-white hover:border-slate-300 p-7 transition-colors flex flex-col justify-between cursor-pointer group"
          >
            <div>
              <p className="text-xs font-mono text-sky-800 mb-2">02. Sports Physiotherapy</p>
              <h3 className="text-lg font-bold text-slate-900 mb-2">ACL, muscle strain & return-to-sport</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Progressive strength testing, kinesio taping, and functional agility drills for runners and active adults.
              </p>
            </div>
            <span className="mt-6 text-xs font-medium text-sky-800 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              Find sports physios <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => openSpecialty('neurological')}
            className="text-left border border-slate-200 rounded-2xl bg-white hover:border-slate-300 p-7 transition-colors flex flex-col justify-between cursor-pointer group"
          >
            <div>
              <p className="text-xs font-mono text-teal-800 mb-2">03. Neurological Rehab</p>
              <h3 className="text-lg font-bold text-slate-900 mb-2">Stroke & Parkinson’s motor recovery</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Gait re-education, spasticity management, and task-oriented neuroplasticity training at home.
              </p>
            </div>
            <span className="mt-6 text-xs font-medium text-teal-800 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              Find neuro physios <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => openSpecialty('geriatric')}
            className="md:col-span-2 text-left border border-slate-200 rounded-2xl bg-white hover:border-slate-300 p-7 transition-colors flex flex-col justify-between cursor-pointer group"
          >
            <div>
              <p className="text-xs font-mono text-slate-700 mb-2">04. Geriatric & Cardiopulmonary Care</p>
              <h3 className="text-lg font-bold text-slate-900 mb-2">
                Senior balance training, fall prevention & post-cardiac breathing rehab
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                Compassionate home visits designed for older adults to safely build lower-limb stability, transfer confidence, and post-CABG cardiopulmonary endurance without tiring clinic commutes.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-700 font-medium">
              <span>Fall Prevention · Balance Training · Post-CABG Chest Physio</span>
              <span className="text-teal-800 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Filter specialists <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Editorial 01-04 Workflow */}
      <section className="border-t border-slate-200 bg-slate-50/70 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-2">
              Structured care from discovery to recovery
            </h2>
            <p className="text-sm text-slate-600">
              Every home visit follows a documented clinical intake, quotation approval, and slot-locking workflow.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                num: '01. Locate Nearby',
                title: 'Search verified specialists',
                desc: 'Filter by specialization, experience, and rating within your chosen 10–50 km travel radius.',
              },
              {
                num: '02. Clinical Intake',
                title: 'Share symptoms & reports',
                desc: 'Submit your condition and grant temporary consent to selected X-rays, MRIs, or prescriptions.',
              },
              {
                num: '03. Itemized Quote',
                title: 'Approve tailored treatment plan',
                desc: 'Receive per-session fees, estimated sessions, frequency, and open time slots for review.',
              },
              {
                num: '04. Confirmed Visit',
                title: 'Lock slot & complete care',
                desc: 'Accepting a quotation reserves the appointment slot atomically and notifies both parties.',
              },
            ].map((step) => (
              <div key={step.num} className="bg-white border border-slate-200 rounded-xl p-6">
                <p className="text-xs font-mono font-medium text-teal-800 mb-2">{step.num}</p>
                <h3 className="text-base font-semibold text-slate-900 mb-2">{step.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Verified Physiotherapists */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-1">
              Verified home-visit specialists
            </h2>
            <p className="text-sm text-slate-600">
              Active clinicians approved by PhysioConnect credential verification.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate({ name: 'discover' })}
            className="text-sm font-semibold text-teal-800 hover:text-teal-900 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <span>Browse all nearby</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
          {featured.map((p) => (
            <div
              key={p.id}
              onClick={() => navigate({ name: 'physio-profile', physioId: p.id })}
              className="border border-slate-200 rounded-xl bg-white p-5 flex flex-col justify-between hover:border-slate-300 hover:-translate-y-0.5 transition-all duration-150 cursor-pointer"
            >
              <div>
                <div className="flex items-start gap-3.5 mb-4">
                  <SafeAvatar src={p.photoUrl} alt={p.fullName} className="w-14 h-14 rounded-xl object-cover" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{p.fullName}</h3>
                    <p className="text-xs text-slate-600 truncate">
                      {p.qualifications[0]?.degree || 'Physiotherapist'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 inline-flex items-center gap-1 font-mono tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span>{p.ratingAvg.toFixed(1)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.reviewCount} reviews</span>
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 mb-4">{p.bio}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="text-xs text-slate-500 flex items-center justify-between gap-2">
                  <span className="truncate">
                    {p.locality}, {p.city}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold whitespace-nowrap">
                    From ₹{p.consultationFeeMin}
                  </span>
                </div>
                <div className="w-full py-2 px-3 text-center text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors">
                  View Profile & Slots
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Clinical Safety & Join CTA */}
      <section className="border-t border-slate-200 bg-slate-50 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-8 items-start">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <span>Medical Safety & DPDP Compliance</span>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-3">
              PhysioConnect is a discovery and home-visit coordination platform—not an automated diagnostic tool. Treating physiotherapists independently evaluate clinical suitability before proposing treatment.
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              For medical emergencies (chest pain, acute trauma, sudden loss of consciousness), seek immediate emergency hospital care or dial 108 / 112 rather than scheduling a home visit.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                <span>Are you a licensed physiotherapist?</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed mb-5">
                Define your home-visit service radius, review patient-authorized medical reports, propose customized quotations, and manage confirmed bookings in one workspace.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate({ name: 'register-physio' })}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Register as Physiotherapist
              </button>
              <button
                type="button"
                onClick={() => navigate({ name: 'register-patient' })}
                className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Create Patient Account
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-800">PhysioConnect</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" /> DPDP Act Consent Architecture
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => navigate({ name: 'discover' })} className="hover:text-slate-800 cursor-pointer">
              Find Physios
            </button>
            <button type="button" onClick={() => navigate({ name: 'how-it-works' })} className="hover:text-slate-800 cursor-pointer">
              How It Works
            </button>
            <button type="button" onClick={() => navigate({ name: 'about' })} className="hover:text-slate-800 cursor-pointer">
              About
            </button>
            <button type="button" onClick={() => navigate({ name: 'register-physio' })} className="hover:text-slate-800 cursor-pointer">
              Join as Clinician
            </button>
            <button type="button" onClick={() => navigate({ name: 'admin' })} className="hover:text-slate-800 cursor-pointer">
              Admin
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
