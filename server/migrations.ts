import type { DbAdapter } from './db/adapter.ts';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('patient','physiotherapist','admin')),
  full_name TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0,
  email_verification_token TEXT,
  google_sub TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  dob TEXT,
  gender TEXT,
  medical_history TEXT DEFAULT '',
  existing_conditions TEXT DEFAULT '',
  allergies TEXT DEFAULT '',
  emergency_contact_name TEXT DEFAULT '',
  emergency_contact_phone TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patient_addresses (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  address_line TEXT NOT NULL,
  locality TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS physiotherapist_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  photo_url TEXT DEFAULT '',
  registration_number TEXT NOT NULL,
  years_experience INTEGER NOT NULL DEFAULT 0,
  bio TEXT DEFAULT '',
  languages TEXT DEFAULT 'English, Hindi',
  base_lat REAL NOT NULL,
  base_lng REAL NOT NULL,
  locality TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  max_travel_km REAL NOT NULL DEFAULT 15,
  home_visit_active INTEGER NOT NULL DEFAULT 1,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','verified','rejected')),
  verification_notes TEXT DEFAULT '',
  consultation_fee_min INTEGER NOT NULL DEFAULT 700,
  rating_avg REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  working_hours TEXT DEFAULT '08:00 - 20:00',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS physiotherapist_qualifications (
  id TEXT PRIMARY KEY,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  degree TEXT NOT NULL,
  institution TEXT NOT NULL,
  year INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS physiotherapist_certifications (
  id TEXT PRIMARY KEY,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  issuer TEXT NOT NULL,
  year INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS physiotherapist_service_areas (
  id TEXT PRIMARY KEY,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area_name TEXT NOT NULL,
  city TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  radius_km REAL NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS service_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS physiotherapist_specializations (
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  PRIMARY KEY (physio_id, category_id)
);

CREATE TABLE IF NOT EXISTS medical_conditions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  category_id TEXT REFERENCES service_categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS medical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL CHECK(doc_type IN ('medical_report','prescription','xray','mri','other')),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS availability_slots (
  id TEXT PRIMARY KEY,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','reserved','booked','blocked')),
  booking_id TEXT,
  UNIQUE (physio_id, slot_date, start_time)
);

CREATE TABLE IF NOT EXISTS visit_requests (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address_id TEXT REFERENCES patient_addresses(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  health_condition TEXT NOT NULL,
  symptoms TEXT NOT NULL,
  medical_history_snapshot TEXT DEFAULT '',
  previous_treatments TEXT DEFAULT '',
  preferred_date TEXT NOT NULL,
  preferred_time TEXT NOT NULL,
  additional_notes TEXT DEFAULT '',
  service_address_text TEXT NOT NULL,
  service_lat REAL NOT NULL,
  service_lng REAL NOT NULL,
  status TEXT NOT NULL CHECK(status IN (
    'REQUESTED','UNDER_REVIEW','ADDITIONAL_INFORMATION_REQUIRED',
    'QUOTATION_SENT','QUOTATION_ACCEPTED','CONFIRMED',
    'IN_PROGRESS','COMPLETED','REJECTED','CANCELLED','EXPIRED'
  )),
  rejection_reason TEXT DEFAULT '',
  info_request_note TEXT DEFAULT '',
  info_response_note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS request_document_permissions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES visit_requests(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES medical_documents(id) ON DELETE CASCADE,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  granted_by_patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_given INTEGER NOT NULL DEFAULT 1,
  granted_at TEXT NOT NULL,
  UNIQUE (request_id, document_id)
);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES visit_requests(id) ON DELETE CASCADE,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1,
  consultation_fee INTEGER NOT NULL,
  per_session_fee INTEGER NOT NULL,
  estimated_sessions INTEGER NOT NULL,
  treatment_duration TEXT NOT NULL,
  session_frequency TEXT NOT NULL,
  travel_charges INTEGER NOT NULL DEFAULT 0,
  total_estimated_cost INTEGER NOT NULL,
  proposed_slot_id TEXT REFERENCES availability_slots(id) ON DELETE SET NULL,
  recommendations TEXT DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('sent','revised','accepted','rejected','expired','superseded')),
  valid_until TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id TEXT PRIMARY KEY,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE REFERENCES visit_requests(id) ON DELETE CASCADE,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_id TEXT REFERENCES availability_slots(id) ON DELETE SET NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  agreed_total INTEGER NOT NULL,
  service_address_text TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED')),
  cancellation_reason TEXT DEFAULT '',
  cancelled_by TEXT,
  completion_notes TEXT DEFAULT '',
  reschedule_requested_by TEXT,
  reschedule_proposed_slot_id TEXT,
  reschedule_proposed_date TEXT,
  reschedule_proposed_time TEXT,
  reschedule_status TEXT DEFAULT 'none' CHECK(reschedule_status IN ('none','pending','approved','declined')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS booking_status_history (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES visit_requests(id) ON DELETE CASCADE,
  booking_id TEXT REFERENCES bookings(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK(channel IN ('in_app','email','sms')),
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  related_entity_type TEXT,
  related_entity_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK(moderation_status IN ('approved','flagged','hidden')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','resolved','dismissed')),
  admin_notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_documents (
  id TEXT PRIMARY KEY,
  physio_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata_json TEXT DEFAULT '{}',
  ip_address TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_physio_spatial ON physiotherapist_profiles(base_lat, base_lng, verification_status, home_visit_active);
CREATE INDEX IF NOT EXISTS idx_slots_physio_date ON availability_slots(physio_id, slot_date, status);
CREATE INDEX IF NOT EXISTS idx_requests_patient_physio ON visit_requests(patient_id, physio_id, status);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'initial_schema', sql: INITIAL_SCHEMA_SQL },
  {
    version: 2,
    name: 'query_performance_indexes',
    sql: `
      CREATE INDEX IF NOT EXISTS idx_requests_status_updated ON visit_requests(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_bookings_patient_status ON bookings(patient_id, status, scheduled_date);
      CREATE INDEX IF NOT EXISTS idx_bookings_physio_status ON bookings(physio_id, status, scheduled_date);
      CREATE INDEX IF NOT EXISTS idx_quotations_request_version ON quotations(request_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_categories_active_name ON service_categories(active, name);
      CREATE INDEX IF NOT EXISTS idx_documents_patient_uploaded ON medical_documents(patient_id, uploaded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id, revoked, expires_at);
    `,
  },
];

export async function runMigrations(db: DbAdapter): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const appliedRows = await db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  const applied = new Set(appliedRows.map((row) => Number(row.version)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    await db.exec(migration.sql);
    await db
      .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(migration.version, migration.name, new Date().toISOString());
  }
}
