import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.ts';
import { resetDbForTests } from '../server/db.ts';
import type { GoogleIdentity } from '../server/googleAuth.ts';

let server: http.Server;
let baseUrl = '';
let originalGoogleClientId: string | undefined;

async function fakeVerifyGoogleToken(idToken: string): Promise<GoogleIdentity> {
  if (idToken === 'invalid-google-token') {
    throw new Error('Invalid token');
  }
  if (idToken === 'existing-patient') {
    return { sub: 'google-existing-1', email: 'riya.kapoor@example.com', fullName: 'Riya Kapoor' };
  }
  return { sub: 'google-new-1', email: 'meera.iyer@example.com', fullName: 'Meera Iyer' };
}

async function reqJson(path: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${baseUrl}/api/v1${path}`, { ...options, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  return { status: res.status, data };
}

describe('PhysioConnect End-to-End Marketplace Workflow & Security', () => {
  before(async () => {
    originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = 'test-client-id';
    const { app, db } = await createApp(':memory:', fakeVerifyGoogleToken);
    resetDbForTests(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (originalGoogleClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('completes the full patient-to-physio-to-admin-to-booking-to-review lifecycle and enforces RBAC', async () => {
    // 1. Health check
    const health = await reqJson('/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    // 2. Patient registers
    const patReg = await reqJson('/auth/register/patient', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Riya Kapoor',
        email: 'riya.kapoor@example.com',
        phone: '+91-98111-22334',
        password: 'StrongPassword123',
        addressLine: '18, 12th Main Road',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
      }),
    });
    assert.equal(patReg.status, 201);
    const patientToken = patReg.data.accessToken as string;
    assert.ok(patientToken);

    // Second patient for cross-user authorization check
    const pat2Reg = await reqJson('/auth/register/patient', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Vikram Seth',
        email: 'vikram.seth@example.com',
        phone: '+91-98111-99999',
        password: 'StrongPassword123',
        addressLine: '99, MG Road',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
      }),
    });
    assert.equal(pat2Reg.status, 201);
    const patient2Token = pat2Reg.data.accessToken as string;

    // 3. Physiotherapist registers (starts as pending)
    const physioReg = await reqJson('/auth/register/physiotherapist', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Dr. Siddharth Verma',
        email: 'siddharth.verma@physio.in',
        phone: '+91-98455-77665',
        password: 'PhysioStrong123',
        registrationNumber: 'IAP-KA-2024-9901',
        yearsExperience: 7,
        degree: 'MPT Orthopedics',
        institution: 'Manipal Academy',
        qualificationYear: 2019,
        bio: 'Dedicated orthopedic home physiotherapist serving Indiranagar and nearby areas.',
        languages: 'English, Hindi, Kannada',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
        maxTravelKm: 15,
        consultationFeeMin: 800,
        categoryIds: ['cat-ortho'],
      }),
    });
    assert.equal(physioReg.status, 201);
    const physioId = physioReg.data.user.id as string;
    const physioToken = physioReg.data.accessToken as string;

    // Verify unverified physio does NOT appear in public nearby search
    const preVerifySearch = await reqJson('/physiotherapists/nearby?q=Indiranagar&radius_km=10');
    assert.equal(preVerifySearch.status, 200);
    assert.equal(
      preVerifySearch.data.items.some((p: { id: string }) => p.id === physioId),
      false
    );

    // 4. Administrator claims first-run workspace & verifies physiotherapist
    const adminClaim = await reqJson('/admin/bootstrap', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Lead Admin',
        email: 'admin@physioconnect.in',
        password: 'AdminPassword123',
      }),
    });
    assert.equal(adminClaim.status, 201);
    const adminToken = adminClaim.data.accessToken as string;

    // Second admin claim must be rejected
    const secondClaim = await reqJson('/admin/bootstrap', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Rogue Admin',
        email: 'rogue@physioconnect.in',
        password: 'AdminPassword123',
      }),
    });
    assert.equal(secondClaim.status, 409);

    const verifyRes = await reqJson(
      `/admin/physios/${physioId}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({ decision: 'verified', notes: 'License checked' }),
      },
      adminToken
    );
    assert.equal(verifyRes.status, 200);

    // 5. Patient searches nearby professionals and sees the newly verified physiotherapist
    const postVerifySearch = await reqJson('/physiotherapists/nearby?q=Indiranagar&radius_km=10');
    assert.equal(postVerifySearch.status, 200);
    const foundPhysio = postVerifySearch.data.items.find((p: { id: string }) => p.id === physioId);
    assert.ok(foundPhysio, 'Verified physio must appear in nearby search');
    assert.equal(foundPhysio.addressLine, undefined, 'Must never expose street address');

    // 6. Patient uploads a private PDF medical report
    const pdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const fd = new FormData();
    fd.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), 'knee_mri.pdf');
    fd.append('title', 'Knee MRI Scan');
    fd.append('docType', 'mri');

    const uploadRes = await reqJson('/documents/upload', { method: 'POST', body: fd }, patientToken);
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.data.document.id as string;

    // Security check: Cross-user patient access denied (403)
    const crossUserDoc = await reqJson(`/documents/${docId}/signed-url`, {}, patient2Token);
    assert.equal(crossUserDoc.status, 403);

    // Security check: Admin unrestricted medical document access denied (403)
    const adminDoc = await reqJson(`/documents/${docId}/signed-url`, {}, adminToken);
    assert.equal(adminDoc.status, 403);

    // Security check: Physio access BEFORE consent denied (403)
    const physioDocBefore = await reqJson(`/documents/${docId}/signed-url`, {}, physioToken);
    assert.equal(physioDocBefore.status, 403);

    // 7. Patient submits a home-visit request authorizing the medical report
    const reqCreate = await reqJson(
      '/requests',
      {
        method: 'POST',
        body: JSON.stringify({
          physioId,
          serviceAddressText: '18, 12th Main Road, Indiranagar, Bengaluru 560038',
          reason: 'Knee rehabilitation',
          healthCondition: 'Meniscus tear recovery',
          symptoms: 'Pain when bending knee beyond 90 degrees',
          preferredDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          preferredTime: '10:00',
          authorizedDocumentIds: [docId],
          consentToShareMedicalInfo: true,
        }),
      },
      patientToken
    );
    assert.equal(reqCreate.status, 201);
    const requestId = reqCreate.data.id as string;

    // 8. Physiotherapist accesses authorized report via signed URL and downloads it
    const physioDocAfter = await reqJson(`/documents/${docId}/signed-url`, {}, physioToken);
    assert.equal(physioDocAfter.status, 200);
    const dlRes = await fetch(`${baseUrl}${physioDocAfter.data.signedUrl}`);
    assert.equal(dlRes.status, 200);

    // Physiotherapist reviews request -> UNDER_REVIEW
    const reviewReq = await reqJson(`/requests/${requestId}/review`, { method: 'POST', body: '{}' }, physioToken);
    assert.equal(reviewReq.status, 200);

    // Get open slot
    const slotsRes = await reqJson('/physio/slots', {}, physioToken);
    assert.equal(slotsRes.status, 200);
    const openSlotId = slotsRes.data.slots[0].id as string;

    // Physiotherapist sends Quotation v1, then revises to v2
    const q1 = await reqJson(
      `/requests/${requestId}/quotations`,
      {
        method: 'POST',
        body: JSON.stringify({
          consultationFee: 800,
          perSessionFee: 750,
          estimatedSessions: 5,
          treatmentDuration: '2 weeks',
          sessionFrequency: '3/week',
          travelCharges: 100,
          proposedSlotId: openSlotId,
          recommendations: 'Initial assessment + ROM exercises',
        }),
      },
      physioToken
    );
    assert.equal(q1.status, 201);
    assert.equal(q1.data.version, 1);

    const q2 = await reqJson(
      `/requests/${requestId}/quotations`,
      {
        method: 'POST',
        body: JSON.stringify({
          consultationFee: 800,
          perSessionFee: 700,
          estimatedSessions: 6,
          treatmentDuration: '2 weeks',
          sessionFrequency: '3/week',
          travelCharges: 100,
          proposedSlotId: openSlotId,
          recommendations: 'Revised 6-session package',
        }),
      },
      physioToken
    );
    assert.equal(q2.status, 201);
    assert.equal(q2.data.version, 2);
    assert.equal(q2.data.totalEstimatedCost, 5100);

    // Create a second patient request targeting the SAME slot to test double-booking prevention
    const req2Create = await reqJson(
      '/requests',
      {
        method: 'POST',
        body: JSON.stringify({
          physioId,
          serviceAddressText: '99, MG Road, Indiranagar, Bengaluru 560038',
          reason: 'Shoulder stiffness',
          healthCondition: 'Frozen shoulder',
          symptoms: 'Limited abduction',
          preferredDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          preferredTime: '10:00',
          authorizedDocumentIds: [],
          consentToShareMedicalInfo: true,
        }),
      },
      patient2Token
    );
    const qConflict = await reqJson(
      `/requests/${req2Create.data.id}/quotations`,
      {
        method: 'POST',
        body: JSON.stringify({
          consultationFee: 800,
          perSessionFee: 700,
          estimatedSessions: 4,
          treatmentDuration: '2 weeks',
          sessionFrequency: '2/week',
          travelCharges: 100,
          proposedSlotId: openSlotId,
          recommendations: 'Shoulder mobilization',
        }),
      },
      physioToken
    );
    assert.equal(qConflict.status, 201);

    // 9. Patient 1 accepts Quotation v2 -> Booking Confirmed & Slot Locked
    const acceptRes = await reqJson(`/quotations/${q2.data.id}/accept`, { method: 'POST', body: '{}' }, patientToken);
    assert.equal(acceptRes.status, 201);
    assert.equal(acceptRes.data.status, 'CONFIRMED');
    const bookingId = acceptRes.data.bookingId as string;

    // 10. Double-booking prevention: Patient 2 attempting to accept a quotation for the locked slot gets 409 Conflict
    const conflictAccept = await reqJson(
      `/quotations/${qConflict.data.id}/accept`,
      { method: 'POST', body: '{}' },
      patient2Token
    );
    assert.equal(conflictAccept.status, 409);

    // Verify notifications delivered to both parties
    const patNotifs = await reqJson('/notifications', {}, patientToken);
    const physioNotifs = await reqJson('/notifications', {}, physioToken);
    assert.ok(patNotifs.data.notifications.length >= 2);
    assert.ok(physioNotifs.data.notifications.length >= 2);

    // 11. Physiotherapist starts and completes visit
    const startRes = await reqJson(`/bookings/${bookingId}/start`, { method: 'POST', body: '{}' }, physioToken);
    assert.equal(startRes.status, 200);
    const completeRes = await reqJson(
      `/bookings/${bookingId}/complete`,
      { method: 'POST', body: JSON.stringify({ completionNotes: 'Completed baseline mobility session.' }) },
      physioToken
    );
    assert.equal(completeRes.status, 200);

    // 12. Patient submits verified review
    const revRes = await reqJson(
      `/bookings/${bookingId}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ rating: 5, comment: 'Clear assessment and punctual home visit.' }),
      },
      patientToken
    );
    assert.equal(revRes.status, 201);

    // Check public profile reflects review & rating
    const pubProf = await reqJson(`/physiotherapists/${physioId}`);
    assert.equal(pubProf.status, 200);
    assert.equal(pubProf.data.physiotherapist.ratingAvg, 5);
    assert.equal(pubProf.data.physiotherapist.reviewCount, 1);
  });

  it('creates a patient from a verified Google identity and issues usable tokens', async () => {
    const res = await reqJson('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'google-new-token' }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.email, 'meera.iyer@example.com');
    assert.equal(res.data.user.fullName, 'Meera Iyer');
    assert.equal(res.data.user.role, 'patient');
    assert.equal(res.data.user.emailVerified, true);
    assert.ok(res.data.accessToken);
    assert.ok(res.data.refreshToken);

    const me = await reqJson('/auth/me', {}, res.data.accessToken);
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'meera.iyer@example.com');

    const profile = await reqJson('/patient/profile', {}, res.data.accessToken);
    assert.equal(profile.status, 200);
    assert.equal(profile.data.user.id, res.data.user.id);
  });

  it('links a Google identity to an existing account and rejects invalid credentials', async () => {
    const linked = await reqJson('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'existing-patient' }),
    });
    assert.equal(linked.status, 200);
    assert.equal(linked.data.user.email, 'riya.kapoor@example.com');
    assert.equal(linked.data.user.role, 'patient');

    const again = await reqJson('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'existing-patient' }),
    });
    assert.equal(again.status, 200);
    assert.equal(again.data.user.id, linked.data.user.id);

    const invalid = await reqJson('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'invalid-google-token' }),
    });
    assert.equal(invalid.status, 401);

    const missing = await reqJson('/auth/google', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(missing.status, 400);
  });

  it('applies request hardening and structured API errors', async () => {
    const health = await fetch(`${baseUrl}/api/v1/health`);
    assert.ok(health.headers.get('x-request-id'));
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal(
      health.headers.get('cross-origin-opener-policy'),
      'same-origin-allow-popups',
      'Google Sign-In popup needs opener access',
    );

    const missing = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.json() as { error: string; requestId: string };
    assert.equal(missingBody.error, 'API endpoint not found');
    assert.ok(missingBody.requestId);

    const metrics = await fetch(`${baseUrl}/api/v1/admin/metrics`);
    assert.equal(metrics.status, 401);
  });
});
