import { AlertTriangle, FileText, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { MedicalDocument, PhysiotherapistSummary } from '../types';

interface AddressItem {
  id: string;
  label: string;
  address_line: string;
  locality: string;
  city: string;
  state: string;
  pin_code: string;
  lat: number;
  lng: number;
}

export function RequestVisitModal({
  physio,
  onClose,
  onSubmitted,
}: {
  physio: PhysiotherapistSummary;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [documents, setDocuments] = useState<MedicalDocument[]>([]);
  const [addressId, setAddressId] = useState('');
  const [serviceAddressText, setServiceAddressText] = useState('');
  const [reason, setReason] = useState('');
  const [healthCondition, setHealthCondition] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [previousTreatments, setPreviousTreatments] = useState('');
  const [preferredDate, setPreferredDate] = useState(() => {
    const dt = new Date(Date.now() + 86400000);
    return dt.toISOString().slice(0, 10);
  });
  const [preferredTime, setPreferredTime] = useState('09:00');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [consentChecked, setConsentChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest<{ addresses: AddressItem[] }>('/patient/profile'),
      apiRequest<{ documents: MedicalDocument[] }>('/documents'),
    ])
      .then(([prof, docs]) => {
        setAddresses(prof.addresses || []);
        if (prof.addresses?.length) {
          const def = prof.addresses[0];
          setAddressId(def.id);
          setServiceAddressText(`${def.address_line}, ${def.locality}, ${def.city} ${def.pin_code}`);
        }
        setDocuments(docs.documents || []);
      })
      .catch(() => {
        // ignore prefill failure
      });
  }, []);

  const toggleDoc = (docId: string) => {
    setSelectedDocs((prev) => (prev.includes(docId) ? prev.filter((d) => d !== docId) : [...prev, docId]));
  };

  const handleAddressSelect = (id: string) => {
    setAddressId(id);
    const found = addresses.find((a) => a.id === id);
    if (found) {
      setServiceAddressText(`${found.address_line}, ${found.locality}, ${found.city} ${found.pin_code}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!consentChecked) {
      setError('Please confirm explicit consent before sharing medical details.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/requests', {
        method: 'POST',
        body: JSON.stringify({
          physioId: physio.id,
          addressId: addressId || undefined,
          serviceAddressText,
          reason,
          healthCondition,
          symptoms,
          previousTreatments,
          preferredDate,
          preferredTime,
          additionalNotes,
          authorizedDocumentIds: selectedDocs,
          consentToShareMedicalInfo: consentChecked,
        }),
      });
      onSubmitted();
    } catch (err) {
      setError((err as Error).message || 'Unable to submit request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-8 overflow-hidden shadow-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Request Home Visit</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              With {physio.fullName} · {physio.locality}, {physio.city}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <p>
              PhysioConnect does not provide emergency triage or automated diagnosis. For acute chest pain, severe trauma, or neurological emergencies, call 108 / 112 immediately.
            </p>
          </div>

          {error && <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">{error}</div>}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Physiotherapy</label>
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Post-surgery knee mobility"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Primary Health Condition</label>
              <input
                required
                value={healthCondition}
                onChange={(e) => setHealthCondition(e.target.value)}
                placeholder="e.g., Total Knee Replacement"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Current Symptoms & Mobility Limitations</label>
            <textarea
              required
              rows={3}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="Describe pain location, stiffness, walking difficulty, or surgical dates..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Previous Treatments / Medications (Optional)</label>
            <input
              value={previousTreatments}
              onChange={(e) => setPreviousTreatments(e.target.value)}
              placeholder="e.g., Prior clinic sessions, pain medication"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Preferred Visit Date</label>
              <input
                type="date"
                required
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Preferred Time Window</label>
              <select
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                <option value="09:00">Morning (09:00 - 11:00)</option>
                <option value="11:00">Late Morning (11:00 - 13:00)</option>
                <option value="16:00">Afternoon (16:00 - 18:00)</option>
                <option value="18:00">Evening (18:00 - 20:00)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Home Visit Address</label>
            {addresses.length > 0 && (
              <select
                value={addressId}
                onChange={(e) => handleAddressSelect(e.target.value)}
                className="w-full mb-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} — {a.locality}, {a.city} ({a.pin_code})
                  </option>
                ))}
              </select>
            )}
            <input
              required
              value={serviceAddressText}
              onChange={(e) => setServiceAddressText(e.target.value)}
              placeholder="House/Flat No, Street, Locality, City, PIN"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Authorize Medical Documents for This Request (Private Vault)
            </label>
            {documents.length === 0 ? (
              <p className="text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg p-3">
                No documents uploaded in your vault yet. You can upload reports or X-rays from the Medical Documents tab at any time.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5">
                {documents.map((doc) => (
                  <label key={doc.id} className="flex items-center gap-2.5 text-xs text-slate-700 py-1 px-2 hover:bg-slate-50 rounded cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedDocs.includes(doc.id)}
                      onChange={() => toggleDoc(doc.id)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="font-medium truncate">{doc.title}</span>
                    <span className="text-slate-400 ml-auto shrink-0">{doc.doc_type.replace('_', ' ')}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Additional Notes (Access, Lift, Parking)</label>
            <input
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="e.g., 2nd floor with elevator; prefer female clinician"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
            />
            <span>
              <strong className="font-semibold text-slate-900 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700" /> Explicit DPDP Act Consent:
              </strong>{' '}
              I authorize {physio.fullName} to review my intake symptoms and the medical documents selected above solely to evaluate clinical suitability and prepare a home-visit quotation.
            </span>
          </label>

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {submitting ? 'Submitting Request...' : 'Submit Home-Visit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
