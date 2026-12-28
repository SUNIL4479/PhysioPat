import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DbAdapter } from './db/adapter.ts';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getCached, setCached } from './cache.ts';
import { writeAuditLog } from './db.ts';
import { geocodeLocality, getBoundingBox, haversineDistanceKm, listPresetLocalities } from './geo.ts';
import { isGoogleSignInConfigured, verifyGoogleIdToken, type GoogleIdentity } from './googleAuth.ts';
import { enqueueNotification } from './notifications.ts';
import {
  hashPassword,
  hashToken,
  PRIVATE_STORAGE_DIR,
  PUBLIC_UPLOADS_DIR,
  rateLimit,
  requireAuth,
  requireRole,
  resolveSafeStoragePath,
  signDocumentDownloadToken,
  signJwt,
  validateMagicBytes,
  verifyDocumentDownloadToken,
  verifyJwt,
  verifyPassword,
  type AuthenticatedRequest,
} from './security.ts';
import { assertValidTransition, type VisitStatus } from './stateMachine.ts';

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

interface ReferencePayload {
  categories: Array<Record<string, unknown>>;
  conditions: Array<Record<string, unknown>>;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function sanitizeExt(mimeType: string): string {
  switch (mimeType) {
    case 'application/pdf':
      return '.pdf';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    default:
      return '.jpg';
  }
}

export type GoogleTokenVerifier = (idToken: string) => Promise<GoogleIdentity>;

interface AuthUserRow {
  id: string;
  email: string;
  role: 'patient' | 'physiotherapist' | 'admin';
  full_name: string;
  status: string;
  email_verified: number;
  google_sub: string | null;
}

export function createApiRouter(db: DbAdapter, verifyGoogleToken: GoogleTokenVerifier = verifyGoogleIdToken) {
  const router = express.Router();

  // Health & OpenAPI
  router.get('/health', async (_req: Request, res: Response) => {
    const row = await db.prepare('SELECT 1 as ok').get() as { ok: number };
    res.json({ status: row.ok === 1 ? 'ok' : 'degraded', timestamp: new Date().toISOString() });
  });

  router.get('/openapi.json', (_req: Request, res: Response) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'PhysioConnect API',
        version: '1.0.0',
        description: 'Home-care physiotherapy marketplace REST API with location discovery, consent-gated medical records, and quotation-to-booking state machine.',
      },
      paths: {
        '/api/v1/health': { get: { summary: 'Health check' } },
        '/api/v1/auth/register/patient': { post: { summary: 'Register patient account' } },
        '/api/v1/auth/register/physiotherapist': { post: { summary: 'Register physiotherapist account' } },
        '/api/v1/auth/login': { post: { summary: 'Authenticate and obtain JWT access & refresh tokens' } },
        '/api/v1/auth/google': { post: { summary: 'Sign in or register with a verified Google ID token' } },
        '/api/v1/physiotherapists/nearby': { get: { summary: 'Spatial discovery of verified home-visit physiotherapists' } },
        '/api/v1/documents/upload': { post: { summary: 'Upload private medical report/prescription/scan' } },
        '/api/v1/requests': { post: { summary: 'Create home-visit request with authorized documents' }, get: { summary: 'List visit requests' } },
        '/api/v1/requests/{id}/quotations': { post: { summary: 'Propose or revise a customized treatment quotation' } },
        '/api/v1/quotations/{id}/accept': { post: { summary: 'Atomically accept quotation and lock appointment slot' } },
        '/api/v1/bookings/{id}/complete': { post: { summary: 'Complete home visit booking' } },
        '/api/v1/bookings/{id}/review': { post: { summary: 'Submit verified patient review' } },
      },
    });
  });

  router.get('/categories', async (_req: Request, res: Response) => {
    const cached = getCached<ReferencePayload>('reference:categories');
    if (cached) {
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json(cached);
      return;
    }
    const categories = await db.prepare('SELECT id, name, slug, description, active FROM service_categories WHERE active = 1 ORDER BY name').all();
    const conditions = await db.prepare('SELECT id, name, category_id FROM medical_conditions ORDER BY name').all();
    const payload: ReferencePayload = { categories, conditions };
    setCached('reference:categories', payload, 60_000);
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(payload);
  });

  router.get('/geo/lookup', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const cacheKey = `geo:${q.toLowerCase()}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(cached);
      return;
    }
    const match = q ? geocodeLocality(q) : null;
    const payload = { match, presets: listPresetLocalities() };
    setCached(cacheKey, payload, 3_600_000);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(payload);
  });

  // Public avatar serving for uploaded physio photos
  router.get('/public/avatars/:key', (req: Request, res: Response) => {
    try {
      const safePath = resolveSafeStoragePath(PUBLIC_UPLOADS_DIR, req.params.key);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ error: 'Avatar not found' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(safePath);
    } catch {
      res.status(400).json({ error: 'Invalid path' });
    }
  });

  // --- AUTHENTICATION ---
  const patientRegSchema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().min(8).max(20),
    password: z.string().min(8).max(128),
    dob: z.string().trim().optional().default(''),
    gender: z.string().trim().optional().default(''),
    addressLine: z.string().trim().min(4).max(240),
    locality: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pinCode: z.string().trim().min(4).max(12),
    lat: z.number().optional(),
    lng: z.number().optional(),
  });

  router.post('/auth/register/patient', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const parsed = patientRegSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase();
    const exists = await db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const geoMatch =
      geocodeLocality(`${data.locality} ${data.pinCode} ${data.city}`) ||
      geocodeLocality(data.city) ||
      { lat: 12.9716, lng: 77.5946 };

    const lat = typeof data.lat === 'number' ? data.lat : geoMatch.lat;
    const lng = typeof data.lng === 'number' ? data.lng : geoMatch.lng;

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const verifyToken = crypto.randomBytes(16).toString('hex');

    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare(
        `INSERT INTO users (id, email, phone, password_hash, role, full_name, email_verified, email_verification_token, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'patient', ?, 0, ?, 'active', ?, ?)`
      ).run(userId, normalizedEmail, data.phone, await hashPassword(data.password), data.fullName, verifyToken, now, now);

      await db.prepare(
        `INSERT INTO patient_profiles (user_id, dob, gender, updated_at) VALUES (?, ?, ?, ?)`
      ).run(userId, data.dob, data.gender, now);

      await db.prepare(
        `INSERT INTO patient_addresses (id, patient_id, label, address_line, locality, city, state, pin_code, lat, lng, is_default, created_at)
         VALUES (?, ?, 'Home', ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(crypto.randomUUID(), userId, data.addressLine, data.locality, data.city, data.state, data.pinCode, lat, lng, now);

      await db.exec('COMMIT');
    } catch (err) {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to create patient account' });
      return;
    }

    const issue = await issueTokens(db, userId, normalizedEmail, 'patient', data.fullName);
    await enqueueNotification(db, {
      userId,
      type: 'registration_confirmation',
      title: 'Welcome to PhysioConnect',
      message: 'Your patient account is ready. Complete your medical profile or discover verified physiotherapists nearby.',
      recipientEmail: normalizedEmail,
      recipientPhone: data.phone,
    });
    await writeAuditLog(db, {
      actorId: userId,
      actorRole: 'patient',
      action: 'PATIENT_REGISTERED',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      user: { id: userId, email: normalizedEmail, fullName: data.fullName, role: 'patient', emailVerified: false },
      verificationToken: verifyToken,
      ...issue,
    });
  });

  const physioRegSchema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().min(8).max(20),
    password: z.string().min(8).max(128),
    registrationNumber: z.string().trim().min(3).max(80),
    yearsExperience: z.number().int().min(0).max(60),
    degree: z.string().trim().min(2).max(120),
    institution: z.string().trim().min(2).max(160),
    qualificationYear: z.number().int().min(1960).max(2027),
    certificationTitle: z.string().trim().optional().default(''),
    certificationIssuer: z.string().trim().optional().default(''),
    bio: z.string().trim().min(10).max(1500),
    languages: z.string().trim().min(2).max(200),
    locality: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pinCode: z.string().trim().min(4).max(12),
    maxTravelKm: z.number().min(2).max(60).default(15),
    consultationFeeMin: z.number().int().min(100).max(20000).default(800),
    categoryIds: z.array(z.string()).min(1),
    lat: z.number().optional(),
    lng: z.number().optional(),
  });

  router.post('/auth/register/physiotherapist', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const parsed = physioRegSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase();
    const exists = await db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const geoMatch =
      geocodeLocality(`${data.locality} ${data.pinCode} ${data.city}`) ||
      geocodeLocality(data.city) ||
      { lat: 12.9716, lng: 77.5946 };

    const lat = typeof data.lat === 'number' ? data.lat : geoMatch.lat;
    const lng = typeof data.lng === 'number' ? data.lng : geoMatch.lng;

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const verifyToken = crypto.randomBytes(16).toString('hex');

    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare(
        `INSERT INTO users (id, email, phone, password_hash, role, full_name, email_verified, email_verification_token, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'physiotherapist', ?, 0, ?, 'active', ?, ?)`
      ).run(userId, normalizedEmail, data.phone, await hashPassword(data.password), data.fullName, verifyToken, now, now);

      await db.prepare(
        `INSERT INTO physiotherapist_profiles
          (user_id, photo_url, registration_number, years_experience, bio, languages, base_lat, base_lng, locality, city, state, max_travel_km, home_visit_active, verification_status, consultation_fee_min, updated_at)
         VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending', ?, ?)`
      ).run(
        userId,
        data.registrationNumber,
        data.yearsExperience,
        data.bio,
        data.languages,
        lat,
        lng,
        data.locality,
        data.city,
        data.state,
        data.maxTravelKm,
        data.consultationFeeMin,
        now
      );

      await db.prepare(
        'INSERT INTO physiotherapist_qualifications (id, physio_id, degree, institution, year) VALUES (?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), userId, data.degree, data.institution, data.qualificationYear);

      if (data.certificationTitle) {
        await db.prepare(
          'INSERT INTO physiotherapist_certifications (id, physio_id, title, issuer, year) VALUES (?, ?, ?, ?, ?)'
        ).run(crypto.randomUUID(), userId, data.certificationTitle, data.certificationIssuer || 'Board Certified', new Date().getFullYear());
      }

      await db.prepare(
        'INSERT INTO physiotherapist_service_areas (id, physio_id, area_name, city, pin_code, lat, lng, radius_km) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), userId, data.locality, data.city, data.pinCode, lat, lng, data.maxTravelKm);

      const insSpec = db.prepare('INSERT OR IGNORE INTO physiotherapist_specializations (physio_id, category_id) VALUES (?, ?)');
      for (const catId of data.categoryIds) {
        await insSpec.run(userId, catId);
      }

      // Generate initial 7 days of open appointment slots
      const insSlot = db.prepare(
        'INSERT INTO availability_slots (id, physio_id, slot_date, start_time, end_time, status) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (let d = 1; d <= 7; d += 1) {
        const dt = new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
        await insSlot.run(crypto.randomUUID(), userId, dt, '10:00', '11:00', 'available');
        await insSlot.run(crypto.randomUUID(), userId, dt, '17:00', '18:00', 'available');
      }

      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to create physiotherapist account' });
      return;
    }

    const issue = await issueTokens(db, userId, normalizedEmail, 'physiotherapist', data.fullName);
    await enqueueNotification(db, {
      userId,
      type: 'registration_confirmation',
      title: 'Application Submitted for Verification',
      message: 'Your physiotherapist profile is pending administrator credential verification. Upload your registration certificate to expedite approval.',
      recipientEmail: normalizedEmail,
    });
    await writeAuditLog(db, {
      actorId: userId,
      actorRole: 'physiotherapist',
      action: 'PHYSIO_REGISTERED',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      user: {
        id: userId,
        email: normalizedEmail,
        fullName: data.fullName,
        role: 'physiotherapist',
        emailVerified: false,
        verificationStatus: 'pending',
      },
      verificationToken: verifyToken,
      ...issue,
    });
  });

  router.post('/auth/login', rateLimit(25, 60_000), async (req: Request, res: Response) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | {
          id: string;
          email: string;
          password_hash: string;
          role: 'patient' | 'physiotherapist' | 'admin';
          full_name: string;
          email_verified: number;
          status: string;
        }
      | undefined;

    if (!user || !await verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({ error: 'Account has been suspended. Please contact support.' });
      return;
    }

    const tokens = await issueTokens(db, user.id, user.email, user.role, user.full_name);
    await writeAuditLog(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      resourceType: 'session',
      resourceId: user.id,
      ipAddress: req.ip,
    });

    let verificationStatus: string | undefined;
    if (user.role === 'physiotherapist') {
      const p = await db
        .prepare('SELECT verification_status FROM physiotherapist_profiles WHERE user_id = ?')
        .get(user.id) as { verification_status: string } | undefined;
      verificationStatus = p?.verification_status;
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        emailVerified: Boolean(user.email_verified),
        verificationStatus,
      },
      ...tokens,
    });
  });

  router.post('/auth/google', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const parsed = z.object({ idToken: z.string().trim().min(1).max(4096) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Google credential is required' });
      return;
    }
    if (!isGoogleSignInConfigured()) {
      res.status(503).json({ error: 'Google sign-in is not configured' });
      return;
    }

    let identity: GoogleIdentity;
    try {
      identity = await verifyGoogleToken(parsed.data.idToken);
    } catch {
      res.status(401).json({ error: 'Invalid or unverified Google credential' });
      return;
    }

    const bySub = await db.prepare('SELECT * FROM users WHERE google_sub = ?').get(identity.sub) as AuthUserRow | undefined;
    const byEmail = await db.prepare('SELECT * FROM users WHERE email = ?').get(identity.email) as AuthUserRow | undefined;

    if (byEmail?.google_sub && byEmail.google_sub !== identity.sub) {
      res.status(403).json({ error: 'This email is linked to a different Google account' });
      return;
    }
    if (bySub && byEmail && bySub.id !== byEmail.id) {
      res.status(403).json({ error: 'Google identity conflicts with an existing account' });
      return;
    }

    const existing = bySub || byEmail;
    if (existing?.status === 'suspended') {
      res.status(403).json({ error: 'Account has been suspended. Please contact support.' });
      return;
    }

    const now = new Date().toISOString();
    let userId: string;
    let role: AuthUserRow['role'];
    let fullName: string;
    let created = false;

    await db.exec('BEGIN IMMEDIATE');
    try {
      if (existing) {
        userId = existing.id;
        role = existing.role;
        fullName = existing.full_name;
        if (!existing.google_sub) {
          await db.prepare('UPDATE users SET google_sub = ?, email_verified = 1, updated_at = ? WHERE id = ?').run(
            identity.sub,
            now,
            userId
          );
        }
      } else {
        created = true;
        userId = crypto.randomUUID();
        role = 'patient';
        fullName = identity.fullName;
        await db.prepare(
          `INSERT INTO users (id, email, phone, password_hash, role, full_name, email_verified, email_verification_token, google_sub, status, created_at, updated_at)
           VALUES (?, ?, '', ?, ?, ?, 1, NULL, ?, 'active', ?, ?)`
        ).run(
          userId,
          identity.email,
          await hashPassword(crypto.randomBytes(32).toString('hex')),
          role,
          fullName,
          identity.sub,
          now,
          now
        );
        await db.prepare('INSERT INTO patient_profiles (user_id, updated_at) VALUES (?, ?)').run(userId, now);
      }
      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to complete Google sign-in' });
      return;
    }

    const tokens = await issueTokens(db, userId, identity.email, role, fullName);
    await writeAuditLog(db, {
      actorId: userId,
      actorRole: role,
      action: created ? 'GOOGLE_ACCOUNT_CREATED' : 'GOOGLE_LOGIN',
      resourceType: 'session',
      resourceId: userId,
      ipAddress: req.ip,
      metadata: { provider: 'google' },
    });
    await enqueueNotification(db, {
      userId,
      type: 'registration_confirmation',
      title: created ? 'Welcome to PhysioConnect' : 'Google sign-in',
      message: created
        ? 'Your Google account is ready. Add a phone number and address to request home visits.'
        : 'You signed in with Google.',
      recipientEmail: identity.email,
    });

    let verificationStatus: string | undefined;
    if (role === 'physiotherapist') {
      const profile = await db
        .prepare('SELECT verification_status FROM physiotherapist_profiles WHERE user_id = ?')
        .get(userId) as { verification_status: string } | undefined;
      verificationStatus = profile?.verification_status;
    }

    res.json({
      user: {
        id: userId,
        email: identity.email,
        fullName,
        role,
        emailVerified: true,
        verificationStatus,
      },
      ...tokens,
    });
  });

  router.post('/auth/refresh', async (req: Request, res: Response) => {
    const refreshToken = String(req.body?.refreshToken || '');
    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token is required' });
      return;
    }
    const payload = verifyJwt(refreshToken);
    if (!payload || payload.type !== 'refresh') {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }
    const tokenHash = hashToken(refreshToken);
    const stored = await db
      .prepare('SELECT id, revoked, expires_at FROM refresh_tokens WHERE token_hash = ? AND user_id = ?')
      .get(tokenHash, payload.sub) as { id: string; revoked: number; expires_at: string } | undefined;
    if (!stored || stored.revoked === 1 || new Date(stored.expires_at).getTime() < Date.now()) {
      res.status(401).json({ error: 'Refresh token revoked or expired' });
      return;
    }

    await db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?').run(stored.id);
    const tokens = await issueTokens(db, payload.sub, payload.email, payload.role, payload.fullName);
    res.json(tokens);
  });

  router.post('/auth/logout', async (req: Request, res: Response) => {
    const refreshToken = String(req.body?.refreshToken || '');
    if (refreshToken) {
      await db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?').run(hashToken(refreshToken));
    }
    res.json({ success: true });
  });

  router.post('/auth/verify-email', async (req: Request, res: Response) => {
    const token = String(req.body?.token || '').trim();
    if (!token) {
      res.status(400).json({ error: 'Verification token is required' });
      return;
    }
    const user = await db.prepare('SELECT id FROM users WHERE email_verification_token = ?').get(token) as { id: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Invalid verification token' });
      return;
    }
    await db.prepare('UPDATE users SET email_verified = 1, email_verification_token = NULL, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      user.id
    );
    res.json({ verified: true });
  });

  router.post('/auth/forgot-password', rateLimit(10, 60_000), async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = await db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (!user) {
      res.json({ message: 'If an account matches that email, recovery instructions have been generated.' });
      return;
    }
    const rawToken = crypto.randomBytes(16).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
    await db.prepare(
      'INSERT INTO password_resets (id, user_id, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(crypto.randomUUID(), user.id, hashToken(rawToken), expires, now.toISOString());

    await enqueueNotification(db, {
      userId: user.id,
      type: 'password_reset',
      title: 'Password Recovery Token',
      message: `Use recovery code ${rawToken} within 30 minutes to reset your password.`,
      recipientEmail: email,
    });
    res.json({
      message: 'Recovery token dispatched.',
      devPreviewResetToken: process.env.NODE_ENV !== 'production' ? rawToken : undefined,
    });
  });

  router.post('/auth/reset-password', async (req: Request, res: Response) => {
    const schema = z.object({
      token: z.string().trim().min(8),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid reset token and password (min 8 chars) required' });
      return;
    }
    const row = await db
      .prepare('SELECT id, user_id, expires_at, used FROM password_resets WHERE token_hash = ?')
      .get(hashToken(parsed.data.token)) as
      | { id: string; user_id: string; expires_at: string; used: number }
      | undefined;

    if (!row || row.used === 1 || new Date(row.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired recovery token' });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      await hashPassword(parsed.data.newPassword),
      now,
      row.user_id
    );
    await db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(row.id);
    res.json({ reset: true });
  });

  router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = await db
      .prepare('SELECT id, email, phone, role, full_name, email_verified, status, created_at FROM users WHERE id = ?')
      .get(req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    let verificationStatus: string | undefined;
    if (user.role === 'physiotherapist') {
      const p = await db
        .prepare('SELECT verification_status FROM physiotherapist_profiles WHERE user_id = ?')
        .get(req.user!.sub) as { verification_status: string } | undefined;
      verificationStatus = p?.verification_status;
    }
    res.json({
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        role: user.role,
        fullName: user.full_name,
        emailVerified: Boolean(user.email_verified),
        status: user.status,
        verificationStatus,
      },
    });
  });

  // --- LOCATION-BASED DISCOVERY ---
  router.get('/physiotherapists/nearby', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    let lat = req.query.lat !== undefined && req.query.lat !== '' ? Number(req.query.lat) : NaN;
    let lng = req.query.lng !== undefined && req.query.lng !== '' ? Number(req.query.lng) : NaN;
    let resolvedLocationLabel = '';

    if ((Number.isNaN(lat) || Number.isNaN(lng)) && q) {
      const geo = geocodeLocality(q);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        resolvedLocationLabel = geo.label;
      }
    }

    const radiusKm = Math.min(50, Math.max(1, Number(req.query.radius_km || 10)));
    const specialization = String(req.query.specialization || '').trim();
    const minExp = Number(req.query.min_experience || 0);
    const minRating = Number(req.query.min_rating || 0);
    const availableOnly = req.query.available_only === 'true';
    const sort = String(req.query.sort || 'distance');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));

    const hasCenter = !Number.isNaN(lat) && !Number.isNaN(lng);
    const bbox = hasCenter ? getBoundingBox(lat, lng, radiusKm) : null;

    let sql = `
      SELECT
        u.id, u.full_name,
        p.photo_url, p.registration_number, p.years_experience, p.bio, p.languages,
        p.base_lat, p.base_lng, p.locality, p.city, p.state, p.max_travel_km,
        p.home_visit_active, p.verification_status, p.consultation_fee_min,
        p.rating_avg, p.review_count, p.working_hours
      FROM physiotherapist_profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.verification_status = 'verified' AND u.status = 'active'
    `;
    const params: (string | number)[] = [];

    if (bbox) {
      sql += ' AND p.base_lat BETWEEN ? AND ? AND p.base_lng BETWEEN ? AND ?';
      params.push(bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng);
    }
    if (minExp > 0) {
      sql += ' AND p.years_experience >= ?';
      params.push(minExp);
    }
    if (minRating > 0) {
      sql += ' AND p.rating_avg >= ?';
      params.push(minRating);
    }
    if (availableOnly) {
      sql += ' AND p.home_visit_active = 1';
    }

    const rows = await db.prepare(sql).all(...params) as Array<Record<string, string | number | null>>;

    const qualsStmt = db.prepare('SELECT degree, institution, year FROM physiotherapist_qualifications WHERE physio_id = ?');
    const certsStmt = db.prepare('SELECT title, issuer, year FROM physiotherapist_certifications WHERE physio_id = ?');
    const specsStmt = db.prepare(
      `SELECT c.id, c.name, c.slug FROM physiotherapist_specializations ps
       JOIN service_categories c ON c.id = ps.category_id WHERE ps.physio_id = ?`
    );
    const areasStmt = db.prepare('SELECT area_name, city, pin_code, radius_km FROM physiotherapist_service_areas WHERE physio_id = ?');
    const openSlotsStmt = db.prepare(
      `SELECT COUNT(*) as count FROM availability_slots WHERE physio_id = ? AND status = 'available' AND slot_date >= ?`
    );

    const today = new Date().toISOString().slice(0, 10);

    let enriched = (await Promise.all(rows
      .map(async (row) => {
        const physioId = String(row.id);
        const pLat = Number(row.base_lat);
        const pLng = Number(row.base_lng);
        const distanceKm = hasCenter ? haversineDistanceKm(lat, lng, pLat, pLng) : null;
        const maxTravel = Number(row.max_travel_km);

        // Enforce service-radius validation & search radius
        if (hasCenter && distanceKm !== null) {
          if (distanceKm > radiusKm || distanceKm > maxTravel) return null;
        }

        const specs = await specsStmt.all(physioId) as Array<{ id: string; name: string; slug: string }>;
        if (specialization && !specs.some((s) => s.slug === specialization || s.id === specialization)) {
          return null;
        }

        const areas = await areasStmt.all(physioId) as Array<{ area_name: string; city: string; pin_code: string; radius_km: number }>;
        if (q && !resolvedLocationLabel) {
          const ql = q.toLowerCase();
          const textHit =
            String(row.full_name).toLowerCase().includes(ql) ||
            String(row.locality).toLowerCase().includes(ql) ||
            String(row.city).toLowerCase().includes(ql) ||
            areas.some((a) => a.area_name.toLowerCase().includes(ql) || a.pin_code.includes(ql));
          if (!textHit) return null;
        }

        const openSlots = (await openSlotsStmt.get(physioId, today) as { count: number }).count;
        if (availableOnly && openSlots === 0) return null;

        // Note: Never expose precise street address; only approximate lat/lng (rounded to 2 decimals ~1.1km) + locality/city
        return {
          id: physioId,
          fullName: row.full_name,
          photoUrl: row.photo_url,
          registrationNumber: row.registration_number,
          yearsExperience: row.years_experience,
          bio: row.bio,
          languages: row.languages,
          approxLat: Math.round(pLat * 100) / 100,
          approxLng: Math.round(pLng * 100) / 100,
          locality: row.locality,
          city: row.city,
          state: row.state,
          maxTravelKm: maxTravel,
          homeVisitActive: Boolean(row.home_visit_active),
          verificationStatus: row.verification_status,
          consultationFeeMin: row.consultation_fee_min,
          ratingAvg: row.rating_avg,
          reviewCount: row.review_count,
          workingHours: row.working_hours,
          distanceKm,
          openSlotCount: openSlots,
          qualifications: await qualsStmt.all(physioId),
          certifications: await certsStmt.all(physioId),
          specializations: specs,
          serviceAreas: areas,
        };
      })))
      .filter((item): item is NonNullable<typeof item> => item !== null);

    enriched.sort((a, b) => {
      if (sort === 'rating') return Number(b.ratingAvg) - Number(a.ratingAvg);
      if (sort === 'experience') return Number(b.yearsExperience) - Number(a.yearsExperience);
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      return Number(b.ratingAvg) - Number(a.ratingAvg);
    });

    const total = enriched.length;
    const offset = (page - 1) * limit;
    const items = enriched.slice(offset, offset + limit);

    res.json({
      items,
      total,
      page,
      limit,
      center: hasCenter ? { lat, lng, label: resolvedLocationLabel || q || 'Selected Location' } : null,
    });
  });

  router.get('/physiotherapists/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    const row = await db
      .prepare(
        `SELECT u.id, u.full_name, u.status, p.*
         FROM physiotherapist_profiles p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = ?`
      )
      .get(id) as Record<string, string | number | null> | undefined;

    if (!row || row.status !== 'active') {
      res.status(404).json({ error: 'Physiotherapist not found' });
      return;
    }

    if (row.verification_status !== 'verified') {
      res.status(404).json({ error: 'Physiotherapist profile is not publicly listed yet' });
      return;
    }

    const qualifications = await db.prepare('SELECT id, degree, institution, year FROM physiotherapist_qualifications WHERE physio_id = ?').all(id);
    const certifications = await db.prepare('SELECT id, title, issuer, year FROM physiotherapist_certifications WHERE physio_id = ?').all(id);
    const specializations = await db
      .prepare(
        `SELECT c.id, c.name, c.slug FROM physiotherapist_specializations ps
         JOIN service_categories c ON c.id = ps.category_id WHERE ps.physio_id = ?`
      )
      .all(id);
    const serviceAreas = await db.prepare('SELECT id, area_name, city, pin_code, radius_km FROM physiotherapist_service_areas WHERE physio_id = ?').all(id);
    const today = new Date().toISOString().slice(0, 10);
    const availableSlots = await db
      .prepare(
        `SELECT id, slot_date, start_time, end_time FROM availability_slots
         WHERE physio_id = ? AND status = 'available' AND slot_date >= ?
         ORDER BY slot_date, start_time LIMIT 24`
      )
      .all(id, today);
    const reviews = await db
      .prepare(
        `SELECT r.id, r.rating, r.comment, r.created_at, u.full_name as patient_name
         FROM reviews r JOIN users u ON u.id = r.patient_id
         WHERE r.physio_id = ? AND r.moderation_status = 'approved'
         ORDER BY r.created_at DESC LIMIT 20`
      )
      .all(id);

    res.json({
      physiotherapist: {
        id: row.id,
        fullName: row.full_name,
        photoUrl: row.photo_url,
        registrationNumber: row.registration_number,
        yearsExperience: row.years_experience,
        bio: row.bio,
        languages: row.languages,
        approxLat: Math.round(Number(row.base_lat) * 100) / 100,
        approxLng: Math.round(Number(row.base_lng) * 100) / 100,
        locality: row.locality,
        city: row.city,
        state: row.state,
        maxTravelKm: row.max_travel_km,
        homeVisitActive: Boolean(row.home_visit_active),
        verificationStatus: row.verification_status,
        consultationFeeMin: row.consultation_fee_min,
        ratingAvg: row.rating_avg,
        reviewCount: row.review_count,
        workingHours: row.working_hours,
        qualifications,
        certifications,
        specializations,
        serviceAreas,
        availableSlots,
        reviews,
      },
    });
  });

  // --- PATIENT PROFILE & ADDRESSES ---
  router.get('/patient/profile', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const user = await db.prepare('SELECT id, email, phone, full_name, email_verified FROM users WHERE id = ?').get(req.user!.sub);
    const profile = await db.prepare('SELECT * FROM patient_profiles WHERE user_id = ?').get(req.user!.sub);
    const addresses = await db
      .prepare('SELECT * FROM patient_addresses WHERE patient_id = ? ORDER BY is_default DESC, created_at DESC')
      .all(req.user!.sub);
    res.json({ user, profile, addresses });
  });

  router.put('/patient/profile', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      phone: z.string().trim().min(8).max(20),
      dob: z.string().trim().optional().default(''),
      gender: z.string().trim().optional().default(''),
      medicalHistory: z.string().trim().max(2000).optional().default(''),
      existingConditions: z.string().trim().max(1000).optional().default(''),
      allergies: z.string().trim().max(500).optional().default(''),
      emergencyContactName: z.string().trim().max(120).optional().default(''),
      emergencyContactPhone: z.string().trim().max(25).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile data', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?').run(
      d.fullName,
      d.phone,
      now,
      req.user!.sub
    );
    await db.prepare(
      `UPDATE patient_profiles
       SET dob = ?, gender = ?, medical_history = ?, existing_conditions = ?, allergies = ?,
           emergency_contact_name = ?, emergency_contact_phone = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(
      d.dob,
      d.gender,
      d.medicalHistory,
      d.existingConditions,
      d.allergies,
      d.emergencyContactName,
      d.emergencyContactPhone,
      now,
      req.user!.sub
    );
    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'patient',
      action: 'PATIENT_PROFILE_UPDATED',
      resourceType: 'patient_profile',
      resourceId: req.user!.sub,
      ipAddress: req.ip,
    });
    res.json({ updated: true });
  });

  router.post('/patient/addresses', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      label: z.string().trim().min(1).max(40),
      addressLine: z.string().trim().min(4).max(240),
      locality: z.string().trim().min(2).max(100),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().min(2).max(80),
      pinCode: z.string().trim().min(4).max(12),
      lat: z.number().optional(),
      lng: z.number().optional(),
      isDefault: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid address fields', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const geo = geocodeLocality(`${d.locality} ${d.pinCode} ${d.city}`) || geocodeLocality(d.city) || { lat: 12.9716, lng: 77.5946 };
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (d.isDefault) {
      await db.prepare('UPDATE patient_addresses SET is_default = 0 WHERE patient_id = ?').run(req.user!.sub);
    }
    await db.prepare(
      `INSERT INTO patient_addresses (id, patient_id, label, address_line, locality, city, state, pin_code, lat, lng, is_default, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.sub,
      d.label,
      d.addressLine,
      d.locality,
      d.city,
      d.state,
      d.pinCode,
      typeof d.lat === 'number' ? d.lat : geo.lat,
      typeof d.lng === 'number' ? d.lng : geo.lng,
      d.isDefault ? 1 : 0,
      now
    );
    res.status(201).json({ id });
  });

  router.delete('/patient/addresses/:id', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const result = await db.prepare('DELETE FROM patient_addresses WHERE id = ? AND patient_id = ?').run(req.params.id, req.user!.sub);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Address not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // --- PRIVATE MEDICAL DOCUMENTS ---
  router.get('/documents', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const docs = await db
      .prepare('SELECT id, title, doc_type, file_name, mime_type, file_size, uploaded_at FROM medical_documents WHERE patient_id = ? ORDER BY uploaded_at DESC')
      .all(req.user!.sub);
    res.json({ documents: docs });
  });

  router.post(
    '/documents/upload',
    requireAuth,
    requireRole('patient'),
    rateLimit(30, 60_000),
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'File attachment is required' });
        return;
      }
      const mimeType = req.file.mimetype.toLowerCase();
      if (!ALLOWED_DOC_MIMES.has(mimeType) || !validateMagicBytes(req.file.buffer, mimeType)) {
        res.status(400).json({ error: 'Only verified PDF, PNG, JPEG, or WEBP medical files are allowed' });
        return;
      }
      const docType = String(req.body?.docType || 'medical_report');
      if (!['medical_report', 'prescription', 'xray', 'mri', 'other'].includes(docType)) {
        res.status(400).json({ error: 'Invalid document type' });
        return;
      }
      const title = String(req.body?.title || req.file.originalname || 'Medical Document').trim().slice(0, 140);
      const id = crypto.randomUUID();
      const storageKey = `${id}${sanitizeExt(mimeType)}`;
      const safePath = resolveSafeStoragePath(PRIVATE_STORAGE_DIR, storageKey);
      fs.writeFileSync(safePath, req.file.buffer);
      const now = new Date().toISOString();

      await db.prepare(
        `INSERT INTO medical_documents (id, patient_id, title, doc_type, file_name, mime_type, file_size, storage_key, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, req.user!.sub, title, docType, path.basename(req.file.originalname), mimeType, req.file.size, storageKey, now);

      await writeAuditLog(db, {
        actorId: req.user!.sub,
        actorRole: 'patient',
        action: 'MEDICAL_DOCUMENT_UPLOADED',
        resourceType: 'medical_document',
        resourceId: id,
        metadata: { docType, mimeType, fileSize: req.file.size },
        ipAddress: req.ip,
      });

      res.status(201).json({
        document: {
          id,
          title,
          doc_type: docType,
          file_name: path.basename(req.file.originalname),
          mime_type: mimeType,
          file_size: req.file.size,
          uploaded_at: now,
        },
      });
    }
  );

  router.get('/documents/:id/signed-url', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const docId = req.params.id;
    const doc = await db.prepare('SELECT id, patient_id, file_name, mime_type FROM medical_documents WHERE id = ?').get(docId) as
      | { id: string; patient_id: string; file_name: string; mime_type: string }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Medical document not found' });
      return;
    }

    // Strict medical record access control:
    // 1. Owning patient
    // 2. Authorized physiotherapist with explicit consent
    // 3. Admins do NOT have automatic unrestricted access to patient medical documents
    let authorized = false;
    if (req.user!.role === 'patient' && doc.patient_id === req.user!.sub) {
      authorized = true;
    } else if (req.user!.role === 'physiotherapist') {
      const perm = await db
        .prepare(
          `SELECT id FROM request_document_permissions
           WHERE document_id = ? AND physio_id = ? AND consent_given = 1`
        )
        .get(docId, req.user!.sub);
      if (perm) authorized = true;
    }

    if (!authorized) {
      await writeAuditLog(db, {
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'UNAUTHORIZED_DOCUMENT_ACCESS_DENIED',
        resourceType: 'medical_document',
        resourceId: docId,
        ipAddress: req.ip,
      });
      res.status(403).json({ error: 'Access denied. Patient consent is required to view this medical record.' });
      return;
    }

    const token = signDocumentDownloadToken(docId, req.user!.sub, 120);
    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'SIGNED_DOCUMENT_URL_ISSUED',
      resourceType: 'medical_document',
      resourceId: docId,
      ipAddress: req.ip,
    });
    res.json({
      signedUrl: `/api/v1/documents/${docId}/download?token=${encodeURIComponent(token)}&uid=${encodeURIComponent(req.user!.sub)}`,
      expiresInSeconds: 120,
    });
  });

  router.get('/documents/:id/download', async (req: Request, res: Response) => {
    const docId = req.params.id;
    const token = String(req.query.token || '');
    const uid = String(req.query.uid || '');
    if (!token || !uid || !verifyDocumentDownloadToken(docId, uid, token)) {
      res.status(403).json({ error: 'Invalid or expired download signature' });
      return;
    }
    const doc = await db
      .prepare('SELECT storage_key, file_name, mime_type FROM medical_documents WHERE id = ?')
      .get(docId) as { storage_key: string; file_name: string; mime_type: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    try {
      const safePath = resolveSafeStoragePath(PRIVATE_STORAGE_DIR, doc.storage_key);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ error: 'File missing from private storage' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('Content-Disposition', `inline; filename="${doc.file_name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
      res.sendFile(safePath);
    } catch {
      res.status(400).json({ error: 'Invalid storage reference' });
    }
  });

  router.delete('/documents/:id', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const doc = await db
      .prepare('SELECT id, storage_key FROM medical_documents WHERE id = ? AND patient_id = ?')
      .get(req.params.id, req.user!.sub) as { id: string; storage_key: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    await db.prepare('DELETE FROM medical_documents WHERE id = ?').run(doc.id);
    try {
      const safePath = resolveSafeStoragePath(PRIVATE_STORAGE_DIR, doc.storage_key);
      if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
    } catch {
      // ignore fs cleanup edge
    }
    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'patient',
      action: 'MEDICAL_DOCUMENT_DELETED',
      resourceType: 'medical_document',
      resourceId: doc.id,
      ipAddress: req.ip,
    });
    res.json({ deleted: true });
  });

  // --- VISIT REQUESTS ---
  const createRequestSchema = z.object({
    physioId: z.string().min(1),
    addressId: z.string().optional(),
    serviceAddressText: z.string().trim().min(5).max(300),
    serviceLat: z.number().optional(),
    serviceLng: z.number().optional(),
    reason: z.string().trim().min(3).max(200),
    healthCondition: z.string().trim().min(2).max(200),
    symptoms: z.string().trim().min(3).max(1500),
    previousTreatments: z.string().trim().max(1000).optional().default(''),
    preferredDate: z.string().trim().min(8).max(20),
    preferredTime: z.string().trim().min(3).max(40),
    additionalNotes: z.string().trim().max(1000).optional().default(''),
    authorizedDocumentIds: z.array(z.string()).optional().default([]),
    consentToShareMedicalInfo: z.boolean(),
  });

  router.post('/requests', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    if (!d.consentToShareMedicalInfo) {
      res.status(400).json({ error: 'Explicit consent is required to share clinical intake details with the physiotherapist.' });
      return;
    }

    const physio = await db
      .prepare(
        `SELECT u.id, u.full_name, u.email, p.verification_status, p.base_lat, p.base_lng
         FROM users u JOIN physiotherapist_profiles p ON p.user_id = u.id
         WHERE u.id = ? AND u.status = 'active'`
      )
      .get(d.physioId) as
      | { id: string; full_name: string; email: string; verification_status: string; base_lat: number; base_lng: number }
      | undefined;

    if (!physio || physio.verification_status !== 'verified') {
      res.status(404).json({ error: 'Selected physiotherapist is not verified or active' });
      return;
    }

    let lat = d.serviceLat ?? physio.base_lat;
    let lng = d.serviceLng ?? physio.base_lng;
    if (d.addressId) {
      const addr = await db
        .prepare('SELECT lat, lng FROM patient_addresses WHERE id = ? AND patient_id = ?')
        .get(d.addressId, req.user!.sub) as { lat: number; lng: number } | undefined;
      if (addr) {
        lat = addr.lat;
        lng = addr.lng;
      }
    }

    const patientProfile = await db
      .prepare('SELECT medical_history, existing_conditions, allergies FROM patient_profiles WHERE user_id = ?')
      .get(req.user!.sub) as { medical_history: string; existing_conditions: string; allergies: string } | undefined;

    const historySnapshot = patientProfile
      ? [
          patientProfile.medical_history && `History: ${patientProfile.medical_history}`,
          patientProfile.existing_conditions && `Conditions: ${patientProfile.existing_conditions}`,
          patientProfile.allergies && `Allergies: ${patientProfile.allergies}`,
        ]
          .filter(Boolean)
          .join(' | ')
      : '';

    const requestId = crypto.randomUUID();
    const now = new Date().toISOString();

    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare(
        `INSERT INTO visit_requests
          (id, patient_id, physio_id, address_id, reason, health_condition, symptoms, medical_history_snapshot, previous_treatments, preferred_date, preferred_time, additional_notes, service_address_text, service_lat, service_lng, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?, ?)`
      ).run(
        requestId,
        req.user!.sub,
        d.physioId,
        d.addressId ?? null,
        d.reason,
        d.healthCondition,
        d.symptoms,
        historySnapshot,
        d.previousTreatments,
        d.preferredDate,
        d.preferredTime,
        d.additionalNotes,
        d.serviceAddressText,
        lat,
        lng,
        now,
        now
      );

      if (d.authorizedDocumentIds.length > 0) {
        const ownDocCheck = db.prepare('SELECT id FROM medical_documents WHERE id = ? AND patient_id = ?');
        const grantPerm = db.prepare(
          `INSERT INTO request_document_permissions (id, request_id, document_id, physio_id, granted_by_patient_id, consent_given, granted_at)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        );
        for (const docId of d.authorizedDocumentIds) {
          const owned = await ownDocCheck.get(docId, req.user!.sub);
          if (owned) {
            await grantPerm.run(crypto.randomUUID(), requestId, docId, d.physioId, req.user!.sub, now);
          }
        }
      }

      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, NULL, 'REQUESTED', ?, 'Home visit request submitted by patient', ?)`
      ).run(crypto.randomUUID(), requestId, req.user!.sub, now);

      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to submit visit request' });
      return;
    }

    await enqueueNotification(db, {
      userId: d.physioId,
      type: 'new_patient_request',
      title: 'New Home-Visit Request',
      message: `${req.user!.fullName} requested a home visit for ${d.healthCondition} on ${d.preferredDate}.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: requestId,
      recipientEmail: physio.email,
      sendSms: true,
    });

    await enqueueNotification(db, {
      userId: req.user!.sub,
      type: 'request_submitted',
      title: 'Visit Request Submitted',
      message: `Your home-visit request to ${physio.full_name} has been sent for clinical review.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: requestId,
      recipientEmail: req.user!.email,
    });

    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'patient',
      action: 'VISIT_REQUEST_CREATED',
      resourceType: 'visit_request',
      resourceId: requestId,
      metadata: { authorizedDocuments: d.authorizedDocumentIds.length },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: requestId, status: 'REQUESTED' });
  });

  router.get('/requests', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user!.role;
    let rows: Array<Record<string, string | number | null>> = [];
    if (role === 'patient') {
      rows = await db
        .prepare(
          `SELECT vr.*, u.full_name as physio_name, pp.locality as physio_locality, pp.city as physio_city, pp.photo_url as physio_photo
           FROM visit_requests vr
           JOIN users u ON u.id = vr.physio_id
           JOIN physiotherapist_profiles pp ON pp.user_id = vr.physio_id
           WHERE vr.patient_id = ?
           ORDER BY vr.updated_at DESC`
        )
        .all(req.user!.sub) as Array<Record<string, string | number | null>>;
    } else if (role === 'physiotherapist') {
      rows = await db
        .prepare(
          `SELECT vr.*, u.full_name as patient_name, u.phone as patient_phone
           FROM visit_requests vr
           JOIN users u ON u.id = vr.patient_id
           WHERE vr.physio_id = ?
           ORDER BY vr.updated_at DESC`
        )
        .all(req.user!.sub) as Array<Record<string, string | number | null>>;
    } else {
      res.status(403).json({ error: 'Use admin endpoints for platform monitoring' });
      return;
    }

    const quoteStmt = db.prepare('SELECT * FROM quotations WHERE request_id = ? ORDER BY version DESC');
    const itemsStmt = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ?');
    const docsStmt = db.prepare(
      `SELECT d.id, d.title, d.doc_type, d.file_name, d.mime_type, d.uploaded_at
       FROM request_document_permissions rdp
       JOIN medical_documents d ON d.id = rdp.document_id
       WHERE rdp.request_id = ? AND rdp.consent_given = 1`
    );
    const historyStmt = db.prepare(
      `SELECT h.*, u.full_name as changed_by_name
       FROM booking_status_history h JOIN users u ON u.id = h.changed_by
       WHERE h.request_id = ? ORDER BY h.created_at ASC`
    );

    const enriched = await Promise.all(rows.map(async (r) => {
      const reqId = String(r.id);
      const rawQuotes = await quoteStmt.all(reqId) as Array<Record<string, string | number | null>>;
      const quotes = await Promise.all(rawQuotes.map(async (q) => ({
        ...q,
        items: await itemsStmt.all(String(q.id)),
      })));
      return {
        ...r,
        authorizedDocuments: await docsStmt.all(reqId),
        quotations: quotes,
        statusHistory: await historyStmt.all(reqId),
      };
    }));

    res.json({ requests: enriched });
  });

  router.post('/requests/:id/review', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'UNDER_REVIEW');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare("UPDATE visit_requests SET status = 'UNDER_REVIEW', updated_at = ? WHERE id = ?").run(now, reqRow.id);
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'UNDER_REVIEW', ?, 'Physiotherapist accepted request for clinical assessment', ?)`
    ).run(crypto.randomUUID(), reqRow.id, reqRow.status, req.user!.sub, now);

    await enqueueNotification(db, {
      userId: String(reqRow.patient_id),
      type: 'request_under_review',
      title: 'Request Under Review',
      message: `${req.user!.fullName} is reviewing your home-visit request.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(reqRow.id),
    });
    res.json({ status: 'UNDER_REVIEW' });
  });

  router.post('/requests/:id/request-info', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const note = String(req.body?.note || '').trim();
    if (note.length < 4) {
      res.status(400).json({ error: 'Please specify what additional information is needed' });
      return;
    }
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'ADDITIONAL_INFORMATION_REQUIRED');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare(
      "UPDATE visit_requests SET status = 'ADDITIONAL_INFORMATION_REQUIRED', info_request_note = ?, updated_at = ? WHERE id = ?"
    ).run(note, now, reqRow.id);
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'ADDITIONAL_INFORMATION_REQUIRED', ?, ?, ?)`
    ).run(crypto.randomUUID(), reqRow.id, reqRow.status, req.user!.sub, note, now);

    await enqueueNotification(db, {
      userId: String(reqRow.patient_id),
      type: 'additional_info_requested',
      title: 'Additional Information Requested',
      message: `${req.user!.fullName} asked: "${note}"`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(reqRow.id),
    });
    res.json({ status: 'ADDITIONAL_INFORMATION_REQUIRED' });
  });

  router.post('/requests/:id/respond-info', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const responseNote = String(req.body?.note || '').trim();
    const docIds: string[] = Array.isArray(req.body?.authorizedDocumentIds) ? req.body.authorizedDocumentIds : [];
    if (responseNote.length < 2 && docIds.length === 0) {
      res.status(400).json({ error: 'Provide a response note or authorize additional documents' });
      return;
    }
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND patient_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'UNDER_REVIEW');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare(
      "UPDATE visit_requests SET status = 'UNDER_REVIEW', info_response_note = ?, updated_at = ? WHERE id = ?"
    ).run(responseNote, now, reqRow.id);

    for (const docId of docIds) {
      const owned = await db.prepare('SELECT id FROM medical_documents WHERE id = ? AND patient_id = ?').get(docId, req.user!.sub);
      if (owned) {
        await db.prepare(
          `INSERT OR IGNORE INTO request_document_permissions (id, request_id, document_id, physio_id, granted_by_patient_id, consent_given, granted_at)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        ).run(crypto.randomUUID(), reqRow.id, docId, reqRow.physio_id, req.user!.sub, now);
      }
    }

    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'UNDER_REVIEW', ?, ?, ?)`
    ).run(crypto.randomUUID(), reqRow.id, reqRow.status, req.user!.sub, `Patient responded: ${responseNote || 'Shared additional documents'}`, now);

    await enqueueNotification(db, {
      userId: String(reqRow.physio_id),
      type: 'additional_info_response',
      title: 'Patient Provided Requested Info',
      message: `${req.user!.fullName} updated the request with additional details.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(reqRow.id),
    });
    res.json({ status: 'UNDER_REVIEW' });
  });

  router.post('/requests/:id/reject', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 4) {
      res.status(400).json({ error: 'A rejection reason is required' });
      return;
    }
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'REJECTED');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare("UPDATE visit_requests SET status = 'REJECTED', rejection_reason = ?, updated_at = ? WHERE id = ?").run(
      reason,
      now,
      reqRow.id
    );
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'REJECTED', ?, ?, ?)`
    ).run(crypto.randomUUID(), reqRow.id, reqRow.status, req.user!.sub, reason, now);

    await enqueueNotification(db, {
      userId: String(reqRow.patient_id),
      type: 'request_rejected',
      title: 'Visit Request Declined',
      message: `${req.user!.fullName} could not accept your request: ${reason}`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(reqRow.id),
    });
    res.json({ status: 'REJECTED' });
  });

  router.post('/requests/:id/cancel', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND patient_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'CANCELLED');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare("UPDATE visit_requests SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, reqRow.id);
    await db.prepare("UPDATE quotations SET status = 'rejected' WHERE request_id = ? AND status = 'sent'").run(reqRow.id);
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'CANCELLED', ?, 'Cancelled by patient before confirmation', ?)`
    ).run(crypto.randomUUID(), reqRow.id, reqRow.status, req.user!.sub, now);

    await enqueueNotification(db, {
      userId: String(reqRow.physio_id),
      type: 'request_cancelled',
      title: 'Request Cancelled by Patient',
      message: `${req.user!.fullName} cancelled their visit request.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(reqRow.id),
    });
    res.json({ status: 'CANCELLED' });
  });

  // --- CUSTOMIZED QUOTATIONS ---
  const quotationSchema = z.object({
    consultationFee: z.number().int().min(0).max(50000),
    perSessionFee: z.number().int().min(100).max(50000),
    estimatedSessions: z.number().int().min(1).max(100),
    treatmentDuration: z.string().trim().min(2).max(80),
    sessionFrequency: z.string().trim().min(2).max(80),
    travelCharges: z.number().int().min(0).max(10000).default(0),
    proposedSlotId: z.string().min(1),
    recommendations: z.string().trim().max(1500).optional().default(''),
    extraItems: z
      .array(z.object({ label: z.string().trim().min(1), amount: z.number().int().min(0), notes: z.string().optional().default('') }))
      .optional()
      .default([]),
  });

  router.post('/requests/:id/quotations', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const parsed = quotationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quotation data', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const reqRow = await db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!reqRow) {
      res.status(404).json({ error: 'Visit request not found' });
      return;
    }
    try {
      assertValidTransition(reqRow.status as VisitStatus, 'QUOTATION_SENT');
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }

    const slot = await db
      .prepare("SELECT * FROM availability_slots WHERE id = ? AND physio_id = ? AND status = 'available'")
      .get(d.proposedSlotId, req.user!.sub) as { id: string; slot_date: string; start_time: string; end_time: string } | undefined;
    if (!slot) {
      res.status(409).json({ error: 'Selected appointment slot is no longer available' });
      return;
    }

    const extraTotal = d.extraItems.reduce((sum, item) => sum + item.amount, 0);
    const totalEstimatedCost = d.consultationFee + d.perSessionFee * d.estimatedSessions + d.travelCharges + extraTotal;

    const latestVersionRow = await db
      .prepare('SELECT COALESCE(MAX(version), 0) as max_v FROM quotations WHERE request_id = ?')
      .get(reqRow.id) as { max_v: number };
    const nextVersion = latestVersionRow.max_v + 1;
    const quoteId = crypto.randomUUID();
    const now = new Date();
    const validUntil = new Date(now.getTime() + 72 * 3600 * 1000).toISOString();

    await db.exec('BEGIN IMMEDIATE');
    try {
      // Preserve previous quotation versions by marking active ones superseded
      await db.prepare("UPDATE quotations SET status = 'superseded' WHERE request_id = ? AND status = 'sent'").run(reqRow.id);

      await db.prepare(
        `INSERT INTO quotations
          (id, request_id, physio_id, patient_id, version, consultation_fee, per_session_fee, estimated_sessions, treatment_duration, session_frequency, travel_charges, total_estimated_cost, proposed_slot_id, recommendations, status, valid_until, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)`
      ).run(
        quoteId,
        reqRow.id,
        req.user!.sub,
        reqRow.patient_id,
        nextVersion,
        d.consultationFee,
        d.perSessionFee,
        d.estimatedSessions,
        d.treatmentDuration,
        d.sessionFrequency,
        d.travelCharges,
        totalEstimatedCost,
        slot.id,
        d.recommendations,
        validUntil,
        now.toISOString()
      );

      const insItem = db.prepare('INSERT INTO quotation_items (id, quotation_id, label, amount, notes) VALUES (?, ?, ?, ?, ?)');
      await insItem.run(crypto.randomUUID(), quoteId, 'Initial Home Consultation & Assessment', d.consultationFee, '');
      await insItem.run(
        crypto.randomUUID(),
        quoteId,
        `Therapy Sessions (${d.estimatedSessions} × ₹${d.perSessionFee})`,
        d.perSessionFee * d.estimatedSessions,
        `${d.sessionFrequency} · ${d.treatmentDuration}`
      );
      if (d.travelCharges > 0) {
        await insItem.run(crypto.randomUUID(), quoteId, 'Home Visit Travel Charges', d.travelCharges, '');
      }
      for (const extra of d.extraItems) {
        await insItem.run(crypto.randomUUID(), quoteId, extra.label, extra.amount, extra.notes);
      }

      await db.prepare("UPDATE visit_requests SET status = 'QUOTATION_SENT', updated_at = ? WHERE id = ?").run(
        now.toISOString(),
        reqRow.id
      );
      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, 'QUOTATION_SENT', ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        reqRow.id,
        reqRow.status,
        req.user!.sub,
        `Quotation v${nextVersion} sent (Total ₹${totalEstimatedCost})`,
        now.toISOString()
      );

      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to create quotation' });
      return;
    }

    await enqueueNotification(db, {
      userId: String(reqRow.patient_id),
      type: 'quotation_received',
      title: `Quotation v${nextVersion} Received`,
      message: `${req.user!.fullName} sent a treatment quotation totaling ₹${totalEstimatedCost} for ${slot.slot_date} at ${slot.start_time}.`,
      relatedEntityType: 'quotation',
      relatedEntityId: quoteId,
      sendSms: true,
    });

    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'physiotherapist',
      action: 'QUOTATION_SENT',
      resourceType: 'quotation',
      resourceId: quoteId,
      metadata: { version: nextVersion, totalEstimatedCost },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: quoteId, version: nextVersion, totalEstimatedCost, status: 'sent' });
  });

  // ATOMIC QUOTATION ACCEPTANCE + SLOT LOCKING + DOUBLE-BOOKING PREVENTION
  router.post('/quotations/:id/accept', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const quoteId = req.params.id;
    const now = new Date().toISOString();

    await db.exec('BEGIN IMMEDIATE');
    let bookingId = '';
    let physioId = '';
    let scheduledDate = '';
    let scheduledTime = '';
    try {
      const quote = await db
        .prepare('SELECT * FROM quotations WHERE id = ? AND patient_id = ?')
        .get(quoteId, req.user!.sub) as Record<string, string | number | null> | undefined;

      if (!quote) {
        await db.exec('ROLLBACK');
        res.status(404).json({ error: 'Quotation not found' });
        return;
      }
      if (quote.status !== 'sent') {
        await db.exec('ROLLBACK');
        res.status(409).json({ error: `Quotation cannot be accepted (current status: ${quote.status})` });
        return;
      }
      if (new Date(String(quote.valid_until)).getTime() < Date.now()) {
        await db.prepare("UPDATE quotations SET status = 'expired' WHERE id = ?").run(quoteId);
        await db.prepare("UPDATE visit_requests SET status = 'EXPIRED', updated_at = ? WHERE id = ?").run(now, quote.request_id);
        await db.exec('COMMIT');
        res.status(410).json({ error: 'Quotation has expired. Request a fresh quotation.' });
        return;
      }

      const reqRow = await db.prepare('SELECT * FROM visit_requests WHERE id = ?').get(quote.request_id) as Record<string, string | number | null>;
      assertValidTransition(reqRow.status as VisitStatus, 'QUOTATION_ACCEPTED');

      const slotId = String(quote.proposed_slot_id || '');
      const slot = await db
        .prepare('SELECT * FROM availability_slots WHERE id = ?')
        .get(slotId) as { id: string; status: string; slot_date: string; start_time: string; end_time: string } | undefined;

      if (!slot || slot.status !== 'available') {
        await db.exec('ROLLBACK');
        res.status(409).json({
          error: 'This appointment slot was already booked. Ask your physiotherapist to revise the quotation with a new open slot.',
        });
        return;
      }

      bookingId = crypto.randomUUID();
      physioId = String(quote.physio_id);
      scheduledDate = slot.slot_date;
      scheduledTime = `${slot.start_time} - ${slot.end_time}`;

      const slotLock = await db
        .prepare("UPDATE availability_slots SET status = 'booked', booking_id = ? WHERE id = ? AND status = 'available'")
        .run(bookingId, slot.id);
      if (slotLock.changes !== 1) {
        await db.exec('ROLLBACK');
        res.status(409).json({ error: 'Slot conflict detected. Please retry with another slot.' });
        return;
      }

      await db.prepare("UPDATE quotations SET status = 'accepted' WHERE id = ?").run(quoteId);
      await db.prepare("UPDATE visit_requests SET status = 'CONFIRMED', updated_at = ? WHERE id = ?").run(now, reqRow.id);

      await db.prepare(
        `INSERT INTO bookings
          (id, request_id, quotation_id, patient_id, physio_id, slot_id, scheduled_date, scheduled_time, agreed_total, service_address_text, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?)`
      ).run(
        bookingId,
        reqRow.id,
        quoteId,
        req.user!.sub,
        physioId,
        slot.id,
        scheduledDate,
        scheduledTime,
        quote.total_estimated_cost,
        reqRow.service_address_text,
        now,
        now
      );

      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, 'QUOTATION_SENT', 'QUOTATION_ACCEPTED', ?, 'Patient accepted quotation', ?)`
      ).run(crypto.randomUUID(), reqRow.id, bookingId, req.user!.sub, now);

      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, 'QUOTATION_ACCEPTED', 'CONFIRMED', ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        reqRow.id,
        bookingId,
        req.user!.sub,
        `Slot locked & booking confirmed for ${scheduledDate} (${scheduledTime})`,
        now
      );

      await db.exec('COMMIT');
    } catch (err) {
      await db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message || 'Unable to confirm booking' });
      return;
    }

    await enqueueNotification(db, {
      userId: physioId,
      type: 'quotation_accepted',
      title: 'Quotation Accepted — Booking Confirmed',
      message: `${req.user!.fullName} accepted your quotation. Home visit confirmed for ${scheduledDate} (${scheduledTime}).`,
      relatedEntityType: 'booking',
      relatedEntityId: bookingId,
      sendSms: true,
    });
    await enqueueNotification(db, {
      userId: req.user!.sub,
      type: 'booking_confirmed',
      title: 'Home Visit Confirmed',
      message: `Your physiotherapy visit is confirmed for ${scheduledDate} (${scheduledTime}).`,
      relatedEntityType: 'booking',
      relatedEntityId: bookingId,
      sendSms: true,
    });

    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'patient',
      action: 'BOOKING_CONFIRMED',
      resourceType: 'booking',
      resourceId: bookingId,
      metadata: { quotationId: quoteId, scheduledDate, scheduledTime },
      ipAddress: req.ip,
    });

    res.status(201).json({ bookingId, status: 'CONFIRMED', scheduledDate, scheduledTime });
  });

  router.post('/quotations/:id/reject', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const quote = await db
      .prepare("SELECT * FROM quotations WHERE id = ? AND patient_id = ? AND status = 'sent'")
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!quote) {
      res.status(404).json({ error: 'Active quotation not found' });
      return;
    }
    const reason = String(req.body?.reason || 'Patient declined quotation').trim();
    const now = new Date().toISOString();
    await db.prepare("UPDATE quotations SET status = 'rejected' WHERE id = ?").run(quote.id);
    await db.prepare("UPDATE visit_requests SET status = 'UNDER_REVIEW', updated_at = ? WHERE id = ?").run(now, quote.request_id);
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, 'QUOTATION_SENT', 'UNDER_REVIEW', ?, ?, ?)`
    ).run(crypto.randomUUID(), quote.request_id, req.user!.sub, `Quotation rejected: ${reason}`, now);

    await enqueueNotification(db, {
      userId: String(quote.physio_id),
      type: 'quotation_rejected',
      title: 'Quotation Declined',
      message: `${req.user!.fullName} declined Quotation v${quote.version}: ${reason}. You can send a revised quotation.`,
      relatedEntityType: 'visit_request',
      relatedEntityId: String(quote.request_id),
    });
    res.json({ rejected: true });
  });

  // --- BOOKINGS, COMPLETION, RESCHEDULING, CANCELLATION & REVIEWS ---
  router.get('/bookings', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user!.role;
    const whereCol = role === 'patient' ? 'b.patient_id' : 'b.physio_id';
    if (role !== 'patient' && role !== 'physiotherapist') {
      res.status(403).json({ error: 'Use admin bookings route' });
      return;
    }
    const rows = await db
      .prepare(
        `SELECT b.*,
                p_user.full_name as patient_name, p_user.phone as patient_phone,
                ph_user.full_name as physio_name, ph_user.phone as physio_phone,
                pp.locality as physio_locality, pp.city as physio_city, pp.photo_url as physio_photo,
                vr.health_condition, vr.reason,
                r.id as review_id, r.rating as review_rating, r.comment as review_comment
         FROM bookings b
         JOIN users p_user ON p_user.id = b.patient_id
         JOIN users ph_user ON ph_user.id = b.physio_id
         JOIN physiotherapist_profiles pp ON pp.user_id = b.physio_id
         JOIN visit_requests vr ON vr.id = b.request_id
         LEFT JOIN reviews r ON r.booking_id = b.id
         WHERE ${whereCol} = ?
         ORDER BY b.scheduled_date DESC, b.created_at DESC`
      )
      .all(req.user!.sub);

    res.json({ bookings: rows });
  });

  router.post('/bookings/:id/start', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const booking = await db
      .prepare('SELECT * FROM bookings WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!booking || booking.status !== 'CONFIRMED') {
      res.status(400).json({ error: 'Only confirmed bookings can be started' });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare("UPDATE bookings SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ?").run(now, booking.id);
    await db.prepare("UPDATE visit_requests SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ?").run(now, booking.request_id);
    await db.prepare(
      `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
       VALUES (?, ?, ?, 'CONFIRMED', 'IN_PROGRESS', ?, 'Physiotherapist checked in for home visit', ?)`
    ).run(crypto.randomUUID(), booking.request_id, booking.id, req.user!.sub, now);
    res.json({ status: 'IN_PROGRESS' });
  });

  router.post('/bookings/:id/complete', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const booking = await db
      .prepare('SELECT * FROM bookings WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!booking || !['CONFIRMED', 'IN_PROGRESS'].includes(String(booking.status))) {
      res.status(400).json({ error: 'Booking cannot be marked completed from current state' });
      return;
    }
    const notes = String(req.body?.completionNotes || 'Session completed successfully').trim();
    const now = new Date().toISOString();
    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare("UPDATE bookings SET status = 'COMPLETED', completion_notes = ?, updated_at = ? WHERE id = ?").run(
        notes,
        now,
        booking.id
      );
      await db.prepare("UPDATE visit_requests SET status = 'COMPLETED', updated_at = ? WHERE id = ?").run(now, booking.request_id);
      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?, ?)`
      ).run(crypto.randomUUID(), booking.request_id, booking.id, booking.status, req.user!.sub, notes, now);
      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to complete booking' });
      return;
    }

    await enqueueNotification(db, {
      userId: String(booking.patient_id),
      type: 'booking_completed',
      title: 'Visit Completed — Share Your Feedback',
      message: `${req.user!.fullName} completed your session. You can now rate and review the visit.`,
      relatedEntityType: 'booking',
      relatedEntityId: String(booking.id),
    });
    res.json({ status: 'COMPLETED' });
  });

  router.post('/bookings/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, string | number | null> | undefined;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (booking.patient_id !== req.user!.sub && booking.physio_id !== req.user!.sub) {
      res.status(403).json({ error: 'Unauthorized to cancel this booking' });
      return;
    }
    if (!['CONFIRMED', 'IN_PROGRESS'].includes(String(booking.status))) {
      res.status(400).json({ error: 'Booking cannot be cancelled in its current status' });
      return;
    }
    const reason = String(req.body?.reason || 'Cancelled by participant').trim();
    const now = new Date().toISOString();

    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare(
        "UPDATE bookings SET status = 'CANCELLED', cancellation_reason = ?, cancelled_by = ?, updated_at = ? WHERE id = ?"
      ).run(reason, req.user!.sub, now, booking.id);
      await db.prepare("UPDATE visit_requests SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, booking.request_id);
      if (booking.slot_id) {
        await db.prepare("UPDATE availability_slots SET status = 'available', booking_id = NULL WHERE id = ?").run(booking.slot_id);
      }
      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, ?, 'CANCELLED', ?, ?, ?)`
      ).run(crypto.randomUUID(), booking.request_id, booking.id, booking.status, req.user!.sub, reason, now);
      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to cancel booking' });
      return;
    }

    const otherUserId = req.user!.sub === booking.patient_id ? String(booking.physio_id) : String(booking.patient_id);
    await enqueueNotification(db, {
      userId: otherUserId,
      type: 'booking_cancelled',
      title: 'Booking Cancelled',
      message: `${req.user!.fullName} cancelled the booking for ${booking.scheduled_date}: ${reason}`,
      relatedEntityType: 'booking',
      relatedEntityId: String(booking.id),
      sendSms: true,
    });
    res.json({ status: 'CANCELLED' });
  });

  // Mutual-approval Rescheduling
  router.post('/bookings/:id/reschedule', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const slotId = String(req.body?.slotId || '');
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, string | number | null> | undefined;
    if (!booking || booking.status !== 'CONFIRMED') {
      res.status(400).json({ error: 'Only confirmed bookings can be rescheduled' });
      return;
    }
    if (booking.patient_id !== req.user!.sub && booking.physio_id !== req.user!.sub) {
      res.status(403).json({ error: 'Unauthorized' });
      return;
    }
    const slot = await db
      .prepare("SELECT * FROM availability_slots WHERE id = ? AND physio_id = ? AND status = 'available'")
      .get(slotId, booking.physio_id) as { id: string; slot_date: string; start_time: string; end_time: string } | undefined;
    if (!slot) {
      res.status(409).json({ error: 'Proposed reschedule slot is not available' });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare(
      `UPDATE bookings
       SET reschedule_requested_by = ?, reschedule_proposed_slot_id = ?, reschedule_proposed_date = ?, reschedule_proposed_time = ?, reschedule_status = 'pending', updated_at = ?
       WHERE id = ?`
    ).run(req.user!.sub, slot.id, slot.slot_date, `${slot.start_time} - ${slot.end_time}`, now, booking.id);

    const otherId = req.user!.sub === booking.patient_id ? String(booking.physio_id) : String(booking.patient_id);
    await enqueueNotification(db, {
      userId: otherId,
      type: 'reschedule_requested',
      title: 'Reschedule Proposal',
      message: `${req.user!.fullName} proposed moving the visit to ${slot.slot_date} (${slot.start_time} - ${slot.end_time}). Mutual approval required.`,
      relatedEntityType: 'booking',
      relatedEntityId: String(booking.id),
    });
    res.json({ rescheduleStatus: 'pending' });
  });

  router.post('/bookings/:id/reschedule/respond', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const approve = Boolean(req.body?.approve);
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, string | number | null> | undefined;
    if (!booking || booking.reschedule_status !== 'pending') {
      res.status(400).json({ error: 'No pending reschedule request' });
      return;
    }
    if (booking.patient_id !== req.user!.sub && booking.physio_id !== req.user!.sub) {
      res.status(403).json({ error: 'Unauthorized' });
      return;
    }
    if (booking.reschedule_requested_by === req.user!.sub) {
      res.status(400).json({ error: 'The other party must approve the reschedule request' });
      return;
    }
    const now = new Date().toISOString();
    if (!approve) {
      await db.prepare("UPDATE bookings SET reschedule_status = 'declined', updated_at = ? WHERE id = ?").run(now, booking.id);
      res.json({ rescheduleStatus: 'declined' });
      return;
    }

    await db.exec('BEGIN IMMEDIATE');
    try {
      const newSlot = await db
        .prepare("SELECT * FROM availability_slots WHERE id = ? AND status = 'available'")
        .get(booking.reschedule_proposed_slot_id) as { id: string; slot_date: string; start_time: string; end_time: string } | undefined;
      if (!newSlot) {
        await db.exec('ROLLBACK');
        res.status(409).json({ error: 'Proposed slot is no longer available' });
        return;
      }
      if (booking.slot_id) {
        await db.prepare("UPDATE availability_slots SET status = 'available', booking_id = NULL WHERE id = ?").run(booking.slot_id);
      }
      await db.prepare("UPDATE availability_slots SET status = 'booked', booking_id = ? WHERE id = ?").run(booking.id, newSlot.id);
      await db.prepare(
        `UPDATE bookings
         SET slot_id = ?, scheduled_date = ?, scheduled_time = ?, reschedule_status = 'approved', updated_at = ?
         WHERE id = ?`
      ).run(newSlot.id, newSlot.slot_date, `${newSlot.start_time} - ${newSlot.end_time}`, now, booking.id);
      await db.prepare(
        `INSERT INTO booking_status_history (id, request_id, booking_id, from_status, to_status, changed_by, note, created_at)
         VALUES (?, ?, ?, 'CONFIRMED', 'CONFIRMED', ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        booking.request_id,
        booking.id,
        req.user!.sub,
        `Rescheduled by mutual approval to ${newSlot.slot_date} (${newSlot.start_time} - ${newSlot.end_time})`,
        now
      );
      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Reschedule failed' });
      return;
    }
    res.json({ rescheduleStatus: 'approved' });
  });

  router.post('/bookings/:id/review', requireAuth, requireRole('patient'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().min(5).max(1000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Rating (1-5) and comment (min 5 chars) required' });
      return;
    }
    const booking = await db
      .prepare('SELECT * FROM bookings WHERE id = ? AND patient_id = ?')
      .get(req.params.id, req.user!.sub) as Record<string, string | number | null> | undefined;
    if (!booking || booking.status !== 'COMPLETED') {
      res.status(400).json({ error: 'Reviews can only be submitted after visit completion' });
      return;
    }
    const existing = await db.prepare('SELECT id FROM reviews WHERE booking_id = ?').get(booking.id);
    if (existing) {
      res.status(409).json({ error: 'You have already reviewed this booking' });
      return;
    }
    const now = new Date().toISOString();
    const reviewId = crypto.randomUUID();
    await db.exec('BEGIN IMMEDIATE');
    try {
      await db.prepare(
        `INSERT INTO reviews (id, booking_id, patient_id, physio_id, rating, comment, moderation_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'approved', ?)`
      ).run(reviewId, booking.id, req.user!.sub, booking.physio_id, parsed.data.rating, parsed.data.comment, now);

      const agg = await db
        .prepare("SELECT COUNT(*) as cnt, AVG(rating) as avg_rating FROM reviews WHERE physio_id = ? AND moderation_status = 'approved'")
        .get(booking.physio_id) as { cnt: number; avg_rating: number };

      await db.prepare('UPDATE physiotherapist_profiles SET rating_avg = ?, review_count = ?, updated_at = ? WHERE user_id = ?').run(
        Math.round((agg.avg_rating || 0) * 100) / 100,
        agg.cnt,
        now,
        booking.physio_id
      );
      await db.exec('COMMIT');
    } catch {
      await db.exec('ROLLBACK');
      res.status(500).json({ error: 'Failed to save review' });
      return;
    }

    await enqueueNotification(db, {
      userId: String(booking.physio_id),
      type: 'review_received',
      title: 'New Patient Review',
      message: `${req.user!.fullName} rated their visit ${parsed.data.rating}/5 stars.`,
      relatedEntityType: 'review',
      relatedEntityId: reviewId,
    });
    res.status(201).json({ id: reviewId });
  });

  // --- COMPLAINTS ---
  router.post('/complaints', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      bookingId: z.string().optional(),
      targetUserId: z.string().optional(),
      subject: z.string().trim().min(3).max(160),
      description: z.string().trim().min(10).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Subject and detailed description required' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.prepare(
      `INSERT INTO complaints (id, reporter_id, target_user_id, booking_id, subject, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(id, req.user!.sub, parsed.data.targetUserId ?? null, parsed.data.bookingId ?? null, parsed.data.subject, parsed.data.description, now, now);
    res.status(201).json({ id, status: 'open' });
  });

  // --- PHYSIOTHERAPIST PROFILE, LOCATION, VERIFICATION DOCS & SLOTS ---
  router.get('/physio/profile', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const user = await db.prepare('SELECT id, email, phone, full_name, email_verified FROM users WHERE id = ?').get(req.user!.sub);
    const profile = await db.prepare('SELECT * FROM physiotherapist_profiles WHERE user_id = ?').get(req.user!.sub);
    const qualifications = await db.prepare('SELECT * FROM physiotherapist_qualifications WHERE physio_id = ?').all(req.user!.sub);
    const certifications = await db.prepare('SELECT * FROM physiotherapist_certifications WHERE physio_id = ?').all(req.user!.sub);
    const serviceAreas = await db.prepare('SELECT * FROM physiotherapist_service_areas WHERE physio_id = ?').all(req.user!.sub);
    const specializations = await db
      .prepare('SELECT category_id FROM physiotherapist_specializations WHERE physio_id = ?')
      .all(req.user!.sub) as Array<{ category_id: string }>;
    const verificationDocs = await db.prepare('SELECT * FROM verification_documents WHERE physio_id = ? ORDER BY uploaded_at DESC').all(req.user!.sub);
    res.json({
      user,
      profile,
      qualifications,
      certifications,
      serviceAreas,
      specializationIds: specializations.map((s) => s.category_id),
      verificationDocs,
    });
  });

  router.put('/physio/profile', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      phone: z.string().trim().min(8).max(20),
      bio: z.string().trim().min(10).max(1500),
      languages: z.string().trim().min(2).max(200),
      yearsExperience: z.number().int().min(0).max(60),
      locality: z.string().trim().min(2).max(100),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().min(2).max(80),
      baseLat: z.number(),
      baseLng: z.number(),
      maxTravelKm: z.number().min(2).max(60),
      homeVisitActive: z.boolean(),
      consultationFeeMin: z.number().int().min(100).max(20000),
      workingHours: z.string().trim().min(3).max(60),
      categoryIds: z.array(z.string()).min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?').run(
      d.fullName,
      d.phone,
      now,
      req.user!.sub
    );
    await db.prepare(
      `UPDATE physiotherapist_profiles
       SET bio = ?, languages = ?, years_experience = ?, locality = ?, city = ?, state = ?,
           base_lat = ?, base_lng = ?, max_travel_km = ?, home_visit_active = ?,
           consultation_fee_min = ?, working_hours = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(
      d.bio,
      d.languages,
      d.yearsExperience,
      d.locality,
      d.city,
      d.state,
      d.baseLat,
      d.baseLng,
      d.maxTravelKm,
      d.homeVisitActive ? 1 : 0,
      d.consultationFeeMin,
      d.workingHours,
      now,
      req.user!.sub
    );

    if (d.categoryIds) {
      await db.prepare('DELETE FROM physiotherapist_specializations WHERE physio_id = ?').run(req.user!.sub);
      const ins = db.prepare('INSERT INTO physiotherapist_specializations (physio_id, category_id) VALUES (?, ?)');
      for (const cid of d.categoryIds) await ins.run(req.user!.sub, cid);
    }

    res.json({ updated: true });
  });

  router.post('/physio/service-areas', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      areaName: z.string().trim().min(2).max(100),
      city: z.string().trim().min(2).max(80),
      pinCode: z.string().trim().min(4).max(12),
      radiusKm: z.number().min(2).max(50).default(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid service area' });
      return;
    }
    const d = parsed.data;
    const geo = geocodeLocality(`${d.areaName} ${d.pinCode} ${d.city}`) || geocodeLocality(d.city) || { lat: 12.9716, lng: 77.5946 };
    const id = crypto.randomUUID();
    await db.prepare(
      'INSERT INTO physiotherapist_service_areas (id, physio_id, area_name, city, pin_code, lat, lng, radius_km) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, req.user!.sub, d.areaName, d.city, d.pinCode, geo.lat, geo.lng, d.radiusKm);
    res.status(201).json({ id });
  });

  router.delete('/physio/service-areas/:id', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const resDel = await db.prepare('DELETE FROM physiotherapist_service_areas WHERE id = ? AND physio_id = ?').run(req.params.id, req.user!.sub);
    if (resDel.changes === 0) {
      res.status(404).json({ error: 'Service area not found' });
      return;
    }
    res.json({ deleted: true });
  });

  router.post(
    '/physio/verification-docs',
    requireAuth,
    requireRole('physiotherapist'),
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Credential file is required' });
        return;
      }
      const mimeType = req.file.mimetype.toLowerCase();
      if (!ALLOWED_DOC_MIMES.has(mimeType) || !validateMagicBytes(req.file.buffer, mimeType)) {
        res.status(400).json({ error: 'Only PDF, PNG, JPEG, or WEBP verification files allowed' });
        return;
      }
      const id = crypto.randomUUID();
      const storageKey = `verif-${id}${sanitizeExt(mimeType)}`;
      const safePath = resolveSafeStoragePath(PRIVATE_STORAGE_DIR, storageKey);
      fs.writeFileSync(safePath, req.file.buffer);
      const now = new Date().toISOString();
      const title = String(req.body?.title || 'Registration Certificate').trim().slice(0, 120);
      const docType = String(req.body?.docType || 'license').trim().slice(0, 40);

      await db.prepare(
        `INSERT INTO verification_documents (id, physio_id, doc_type, title, file_name, mime_type, storage_key, status, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(id, req.user!.sub, docType, title, path.basename(req.file.originalname), mimeType, storageKey, now);

      res.status(201).json({ id, title, status: 'pending' });
    }
  );

  router.get('/physio/slots', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const slots = await db
      .prepare('SELECT * FROM availability_slots WHERE physio_id = ? ORDER BY slot_date ASC, start_time ASC')
      .all(req.user!.sub);
    res.json({ slots });
  });

  router.post('/physio/slots', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date and HH:MM times required' });
      return;
    }
    const id = crypto.randomUUID();
    try {
      await db.prepare(
        "INSERT INTO availability_slots (id, physio_id, slot_date, start_time, end_time, status) VALUES (?, ?, ?, ?, ?, 'available')"
      ).run(id, req.user!.sub, parsed.data.slotDate, parsed.data.startTime, parsed.data.endTime);
    } catch {
      res.status(409).json({ error: 'A slot already exists at that date and start time' });
      return;
    }
    res.status(201).json({ id });
  });

  router.delete('/physio/slots/:id', requireAuth, requireRole('physiotherapist'), async (req: AuthenticatedRequest, res: Response) => {
    const slot = await db
      .prepare('SELECT status FROM availability_slots WHERE id = ? AND physio_id = ?')
      .get(req.params.id, req.user!.sub) as { status: string } | undefined;
    if (!slot) {
      res.status(404).json({ error: 'Slot not found' });
      return;
    }
    if (slot.status === 'booked') {
      res.status(409).json({ error: 'Cannot delete a booked appointment slot' });
      return;
    }
    await db.prepare('DELETE FROM availability_slots WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  });

  // --- NOTIFICATIONS ---
  router.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const items = await db
      .prepare(
        `SELECT * FROM notifications WHERE user_id = ? AND channel = 'in_app'
         ORDER BY created_at DESC LIMIT 50`
      )
      .all(req.user!.sub);
    const unread = (
      await db
        .prepare("SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND channel = 'in_app' AND is_read = 0")
        .get(req.user!.sub) as { cnt: number }
    ).cnt;
    res.json({ notifications: items, unreadCount: unread });
  });

  router.post('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.sub);
    res.json({ read: true });
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.sub);
    res.json({ readAll: true });
  });

  return router;
}

export async function issueTokens(
  db: DbAdapter,
  userId: string,
  email: string,
  role: 'patient' | 'physiotherapist' | 'admin',
  fullName: string
) {
  const accessToken = signJwt({ sub: userId, email, role, fullName, type: 'access', jti: crypto.randomUUID() }, 3600);
  const refreshToken = signJwt({ sub: userId, email, role, fullName, type: 'refresh', jti: crypto.randomUUID() }, 7 * 24 * 3600);
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked, created_at) VALUES (?, ?, ?, ?, 0, ?)'
  ).run(crypto.randomUUID(), userId, hashToken(refreshToken), expiresAt, new Date().toISOString());

  return { accessToken, refreshToken };
}
