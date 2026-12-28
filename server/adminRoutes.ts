import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DbAdapter } from './db/adapter.ts';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { invalidateCache } from './cache.ts';
import { writeAuditLog } from './db.ts';
import { getMetricsSnapshot } from './observability.ts';
import { enqueueNotification } from './notifications.ts';
import { issueTokens } from './routes.ts';
import {
  hashPassword,
  PRIVATE_STORAGE_DIR,
  rateLimit,
  requireAuth,
  requireRole,
  resolveSafeStoragePath,
  signDocumentDownloadToken,
  verifyDocumentDownloadToken,
  type AuthenticatedRequest,
} from './security.ts';

export function createAdminRouter(db: DbAdapter) {
  const router = express.Router();

  router.get('/bootstrap-status', async (_req: Request, res: Response) => {
    const existingAdmin = await db.prepare("SELECT id, email FROM users WHERE role = 'admin' LIMIT 1").get() as
      | { id: string; email: string }
      | undefined;
    const passcodeConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE && process.env.ADMIN_BOOTSTRAP_PASSCODE.trim().length > 0);
    res.json({
      claimed: Boolean(existingAdmin),
      passcodeConfigured,
    });
  });

  router.get('/metrics', requireAuth, requireRole('admin'), (_req: Request, res: Response) => {
    res.json(getMetricsSnapshot());
  });

  // First-run admin claim / bootstrap endpoint (per securecoder-persona)
  router.post('/bootstrap', rateLimit(10, 60_000), async (req: Request, res: Response) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      password: z.string().min(8).max(128),
      passcode: z.string().optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid name, email, and password (min 8 chars) required' });
      return;
    }

    const configuredPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    if (configuredPasscode && parsed.data.passcode !== configuredPasscode) {
      res.status(403).json({ error: 'Invalid administrator bootstrap passcode' });
      return;
    }

    const existingAdmin = await db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
    if (existingAdmin) {
      res.status(409).json({ error: 'Administrator account has already been claimed. Please sign in.' });
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const emailConflict = await db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (emailConflict) {
      res.status(409).json({ error: 'Email already registered under another role' });
      return;
    }

    const adminId = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.prepare(
      `INSERT INTO users (id, email, phone, password_hash, role, full_name, email_verified, status, created_at, updated_at)
       VALUES (?, ?, '+91-00000-00000', ?, 'admin', ?, 1, 'active', ?, ?)`
    ).run(adminId, normalizedEmail, await hashPassword(parsed.data.password), parsed.data.fullName, now, now);

    const tokens = await issueTokens(db, adminId, normalizedEmail, 'admin', parsed.data.fullName);
    await writeAuditLog(db, {
      actorId: adminId,
      actorRole: 'admin',
      action: 'ADMIN_ACCOUNT_CLAIMED',
      resourceType: 'user',
      resourceId: adminId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      user: {
        id: adminId,
        email: normalizedEmail,
        fullName: parsed.data.fullName,
        role: 'admin',
        emailVerified: true,
      },
      ...tokens,
    });
  });

  // Protected Admin Routes
  router.get('/stats', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const patients = (await db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'patient'").get() as { c: number }).c;
    const verifiedPhysios = (
      await db.prepare("SELECT COUNT(*) as c FROM physiotherapist_profiles WHERE verification_status = 'verified'").get() as { c: number }
    ).c;
    const pendingPhysios = (
      await db.prepare("SELECT COUNT(*) as c FROM physiotherapist_profiles WHERE verification_status = 'pending'").get() as { c: number }
    ).c;
    const activeRequests = (
      await db.prepare("SELECT COUNT(*) as c FROM visit_requests WHERE status NOT IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED')").get() as { c: number }
    ).c;
    const totalBookings = (await db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
    const openComplaints = (await db.prepare("SELECT COUNT(*) as c FROM complaints WHERE status IN ('open','investigating')").get() as { c: number }).c;
    res.json({
      stats: {
        patients,
        verifiedPhysios,
        pendingPhysios,
        activeRequests,
        totalBookings,
        openComplaints,
      },
    });
  });

  router.get('/users', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const users = await db
      .prepare(
        `SELECT u.id, u.email, u.phone, u.role, u.full_name, u.email_verified, u.status, u.created_at,
                pp.verification_status, pp.registration_number, pp.city
         FROM users u
         LEFT JOIN physiotherapist_profiles pp ON pp.user_id = u.id
         ORDER BY u.created_at DESC`
      )
      .all();
    res.json({ users });
  });

  router.post('/users/:id/status', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
    const target = await db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id) as { id: string; role: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.role === 'admin') {
      res.status(400).json({ error: 'Cannot suspend an administrator account' });
      return;
    }
    await db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), target.id);
    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'admin',
      action: status === 'suspended' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
      resourceType: 'user',
      resourceId: target.id,
      ipAddress: req.ip,
    });
    res.json({ status });
  });

  router.get('/physios/pending', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const rows = await db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.created_at, pp.*
         FROM physiotherapist_profiles pp
         JOIN users u ON u.id = pp.user_id
         ORDER BY CASE pp.verification_status WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, u.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const qualsStmt = db.prepare('SELECT * FROM physiotherapist_qualifications WHERE physio_id = ?');
    const docsStmt = db.prepare('SELECT id, doc_type, title, file_name, mime_type, status, uploaded_at FROM verification_documents WHERE physio_id = ?');
    const enriched = await Promise.all(rows.map(async (r) => ({
      ...r,
      qualifications: await qualsStmt.all(String(r.user_id)),
      verificationDocs: await docsStmt.all(String(r.user_id)),
    })));
    res.json({ physiotherapists: enriched });
  });

  router.post('/physios/:id/verify', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const decision = req.body?.decision === 'verified' ? 'verified' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: "Decision must be 'verified' or 'rejected'" });
      return;
    }
    const notes = String(req.body?.notes || '').trim();
    const physio = await db
      .prepare('SELECT u.id, u.email, u.full_name FROM users u JOIN physiotherapist_profiles pp ON pp.user_id = u.id WHERE u.id = ?')
      .get(req.params.id) as { id: string; email: string; full_name: string } | undefined;
    if (!physio) {
      res.status(404).json({ error: 'Physiotherapist not found' });
      return;
    }
    const now = new Date().toISOString();
    await db.prepare('UPDATE physiotherapist_profiles SET verification_status = ?, verification_notes = ?, updated_at = ? WHERE user_id = ?').run(
      decision,
      notes,
      now,
      physio.id
    );
    await db.prepare('UPDATE verification_documents SET status = ? WHERE physio_id = ?').run(
      decision === 'verified' ? 'approved' : 'rejected',
      physio.id
    );

    await enqueueNotification(db, {
      userId: physio.id,
      type: 'verification_decision',
      title: decision === 'verified' ? 'Credentials Verified — Profile Live' : 'Verification Update',
      message:
        decision === 'verified'
          ? 'Your physiotherapist credentials have been approved. You are now visible in nearby patient searches.'
          : `Your verification was not approved: ${notes || 'Please upload clear registration documents.'}`,
      recipientEmail: physio.email,
    });

    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'admin',
      action: decision === 'verified' ? 'PHYSIO_VERIFIED' : 'PHYSIO_REJECTED',
      resourceType: 'physiotherapist_profile',
      resourceId: physio.id,
      metadata: { notes },
      ipAddress: req.ip,
    });

    res.json({ verificationStatus: decision });
  });

  router.get('/physios/:physioId/verification-docs/:docId/signed-url', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const doc = await db
      .prepare('SELECT id FROM verification_documents WHERE id = ? AND physio_id = ?')
      .get(req.params.docId, req.params.physioId) as { id: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Verification document not found' });
      return;
    }
    const token = signDocumentDownloadToken(doc.id, req.user!.sub, 120);
    res.json({
      signedUrl: `/api/v1/admin/verification-docs/${doc.id}/download?token=${encodeURIComponent(token)}&uid=${encodeURIComponent(req.user!.sub)}`,
    });
  });

  router.get('/verification-docs/:docId/download', async (req: Request, res: Response) => {
    const docId = req.params.docId;
    const token = String(req.query.token || '');
    const uid = String(req.query.uid || '');
    if (!token || !uid || !verifyDocumentDownloadToken(docId, uid, token)) {
      res.status(403).json({ error: 'Invalid or expired signature' });
      return;
    }
    const doc = await db
      .prepare('SELECT storage_key, file_name, mime_type FROM verification_documents WHERE id = ?')
      .get(docId) as { storage_key: string; file_name: string; mime_type: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const safePath = resolveSafeStoragePath(PRIVATE_STORAGE_DIR, doc.storage_key);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'File missing' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', doc.mime_type);
    res.sendFile(safePath);
  });

  router.post('/categories', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (name.length < 3) {
      res.status(400).json({ error: 'Category name required' });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const id = `cat-${slug}-${crypto.randomBytes(2).toString('hex')}`;
    await db.prepare('INSERT INTO service_categories (id, name, slug, description, active) VALUES (?, ?, ?, ?, 1)').run(
      id,
      name,
      slug,
      description
    );
    invalidateCache('reference:categories');
    res.status(201).json({ id, name, slug });
  });

  router.get('/bookings', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const bookings = await db
      .prepare(
        `SELECT b.*, pu.full_name as patient_name, phu.full_name as physio_name
         FROM bookings b
         JOIN users pu ON pu.id = b.patient_id
         JOIN users phu ON phu.id = b.physio_id
         ORDER BY b.created_at DESC LIMIT 100`
      )
      .all();
    res.json({ bookings });
  });

  router.get('/complaints', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const complaints = await db
      .prepare(
        `SELECT c.*, u.full_name as reporter_name, u.email as reporter_email
         FROM complaints c JOIN users u ON u.id = c.reporter_id
         ORDER BY c.created_at DESC`
      )
      .all();
    res.json({ complaints });
  });

  router.patch('/complaints/:id', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const status = String(req.body?.status || 'investigating');
    if (!['open', 'investigating', 'resolved', 'dismissed'].includes(status)) {
      res.status(400).json({ error: 'Invalid complaint status' });
      return;
    }
    const adminNotes = String(req.body?.adminNotes || '').trim();
    await db.prepare('UPDATE complaints SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?').run(
      status,
      adminNotes,
      new Date().toISOString(),
      req.params.id
    );
    await writeAuditLog(db, {
      actorId: req.user!.sub,
      actorRole: 'admin',
      action: 'COMPLAINT_UPDATED',
      resourceType: 'complaint',
      resourceId: req.params.id,
      metadata: { status },
      ipAddress: req.ip,
    });
    res.json({ status });
  });

  router.get('/reviews', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const reviews = await db
      .prepare(
        `SELECT r.*, pu.full_name as patient_name, phu.full_name as physio_name
         FROM reviews r
         JOIN users pu ON pu.id = r.patient_id
         JOIN users phu ON phu.id = r.physio_id
         ORDER BY r.created_at DESC`
      )
      .all();
    res.json({ reviews });
  });

  router.patch('/reviews/:id', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
    const status = String(req.body?.moderationStatus || '');
    if (!['approved', 'flagged', 'hidden'].includes(status)) {
      res.status(400).json({ error: 'Invalid moderation status' });
      return;
    }
    const rev = await db.prepare('SELECT physio_id FROM reviews WHERE id = ?').get(req.params.id) as { physio_id: string } | undefined;
    if (!rev) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }
    await db.prepare('UPDATE reviews SET moderation_status = ? WHERE id = ?').run(status, req.params.id);
    const agg = await db
      .prepare("SELECT COUNT(*) as cnt, AVG(rating) as avg_rating FROM reviews WHERE physio_id = ? AND moderation_status = 'approved'")
      .get(rev.physio_id) as { cnt: number; avg_rating: number };
    await db.prepare('UPDATE physiotherapist_profiles SET rating_avg = ?, review_count = ? WHERE user_id = ?').run(
      Math.round((agg.avg_rating || 0) * 100) / 100,
      agg.cnt,
      rev.physio_id
    );
    res.json({ moderationStatus: status });
  });

  router.get('/audit-logs', requireAuth, requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
    const logs = await db
      .prepare(
        `SELECT a.*, u.email as actor_email, u.full_name as actor_name
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC LIMIT 150`
      )
      .all();
    res.json({ logs });
  });

  return router;
}
