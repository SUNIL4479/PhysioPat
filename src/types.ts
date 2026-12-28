export type UserRole = 'patient' | 'physiotherapist' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  phone?: string;
  fullName: string;
  role: UserRole;
  emailVerified: boolean;
  verificationStatus?: 'pending' | 'verified' | 'rejected';
}

export interface ServiceCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  active: number;
}

export interface MedicalCondition {
  id: string;
  name: string;
  category_id: string | null;
}

export interface PhysiotherapistSummary {
  id: string;
  fullName: string;
  photoUrl: string;
  registrationNumber: string;
  yearsExperience: number;
  bio: string;
  languages: string;
  approxLat: number;
  approxLng: number;
  locality: string;
  city: string;
  state: string;
  maxTravelKm: number;
  homeVisitActive: boolean;
  verificationStatus: string;
  consultationFeeMin: number;
  ratingAvg: number;
  reviewCount: number;
  workingHours: string;
  distanceKm: number | null;
  openSlotCount: number;
  qualifications: Array<{ degree: string; institution: string; year: number }>;
  certifications: Array<{ title: string; issuer: string; year: number }>;
  specializations: Array<{ id: string; name: string; slug: string }>;
  serviceAreas: Array<{ area_name: string; city: string; pin_code: string; radius_km: number }>;
}

export interface AvailabilitySlot {
  id: string;
  physio_id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  status: 'available' | 'reserved' | 'booked' | 'blocked';
  booking_id?: string | null;
}

export interface MedicalDocument {
  id: string;
  title: string;
  doc_type: 'medical_report' | 'prescription' | 'xray' | 'mri' | 'other';
  file_name: string;
  mime_type: string;
  file_size: number;
  uploaded_at: string;
}

export interface QuotationItem {
  id: string;
  label: string;
  amount: number;
  notes: string;
}

export interface Quotation {
  id: string;
  request_id: string;
  version: number;
  consultation_fee: number;
  per_session_fee: number;
  estimated_sessions: number;
  treatment_duration: string;
  session_frequency: string;
  travel_charges: number;
  total_estimated_cost: number;
  proposed_slot_id: string | null;
  recommendations: string;
  status: 'sent' | 'revised' | 'accepted' | 'rejected' | 'expired' | 'superseded';
  valid_until: string;
  created_at: string;
  items: QuotationItem[];
}

export interface VisitRequest {
  id: string;
  patient_id: string;
  physio_id: string;
  physio_name?: string;
  physio_locality?: string;
  physio_city?: string;
  physio_photo?: string;
  patient_name?: string;
  patient_phone?: string;
  reason: string;
  health_condition: string;
  symptoms: string;
  medical_history_snapshot: string;
  previous_treatments: string;
  preferred_date: string;
  preferred_time: string;
  additional_notes: string;
  service_address_text: string;
  status: string;
  rejection_reason: string;
  info_request_note: string;
  info_response_note: string;
  created_at: string;
  updated_at: string;
  authorizedDocuments: MedicalDocument[];
  quotations: Quotation[];
  statusHistory: Array<{
    id: string;
    from_status: string | null;
    to_status: string;
    changed_by_name: string;
    note: string;
    created_at: string;
  }>;
}

export interface Booking {
  id: string;
  request_id: string;
  quotation_id: string;
  patient_id: string;
  physio_id: string;
  patient_name: string;
  patient_phone: string;
  physio_name: string;
  physio_phone: string;
  physio_locality: string;
  physio_city: string;
  physio_photo: string;
  health_condition: string;
  reason: string;
  scheduled_date: string;
  scheduled_time: string;
  agreed_total: number;
  service_address_text: string;
  status: 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  cancellation_reason: string;
  completion_notes: string;
  reschedule_requested_by: string | null;
  reschedule_proposed_date: string | null;
  reschedule_proposed_time: string | null;
  reschedule_status: 'none' | 'pending' | 'approved' | 'declined';
  review_id: string | null;
  review_rating: number | null;
  review_comment: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}
