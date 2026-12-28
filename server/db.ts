import crypto from 'node:crypto';
import fs from 'node:fs';
import { createDatabase, type DbAdapter } from './db/adapter.ts';
import { runMigrations } from './migrations.ts';
import { PRIVATE_STORAGE_DIR, PUBLIC_UPLOADS_DIR } from './security.ts';

let dbInstance: DbAdapter | null = null;

export async function getDb(customPath?: string): Promise<DbAdapter> {
  if (dbInstance && !customPath) return dbInstance;

  fs.mkdirSync(PRIVATE_STORAGE_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });

  const db = await createDatabase({ path: customPath, driver: customPath ? 'sqlite' : undefined });
  await runMigrations(db);
  await seedDatabase(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function resetDbForTests(db: DbAdapter): void {
  dbInstance = db;
}

export async function writeAuditLog(
  db: DbAdapter,
  params: {
    actorId?: string | null;
    actorRole?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_role, action, resource_type, resource_id, metadata_json, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      crypto.randomUUID(),
      params.actorId ?? null,
      params.actorRole ?? null,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      JSON.stringify(params.metadata ?? {}),
      params.ipAddress ?? '',
      new Date().toISOString()
    );
}

async function seedDatabase(db: DbAdapter): Promise<void> {
  const existing = (await db.prepare('SELECT COUNT(*) as count FROM service_categories').get()) as { count: number };
  if (existing.count > 0) return;

  const categories = [
    { id: 'cat-ortho', name: 'Orthopedic Rehabilitation', slug: 'orthopedic', description: 'Post-fracture recovery, joint replacement, arthritis, and spinal pain management.' },
    { id: 'cat-sports', name: 'Sports Physiotherapy', slug: 'sports', description: 'ACL/PCL recovery, muscle strain therapy, taping, and return-to-sport conditioning.' },
    { id: 'cat-neuro', name: 'Neurological Physiotherapy', slug: 'neurological', description: 'Stroke rehabilitation, Parkinson’s gait training, and balance restoration.' },
    { id: 'cat-geriatric', name: 'Geriatric Care & Mobility', slug: 'geriatric', description: 'Fall prevention, strength preservation, and assisted home mobility.' },
    { id: 'cat-cardio', name: 'Cardiopulmonary Rehab', slug: 'cardiopulmonary', description: 'Post-cardiac surgery breathing exercises and endurance conditioning.' },
    { id: 'cat-postop', name: 'Post-Operative Home Rehab', slug: 'post-operative', description: 'Structured early mobilization after knee, hip, or spine surgery.' },
  ];

  const insertCat = db.prepare(
    'INSERT INTO service_categories (id, name, slug, description, active) VALUES (?, ?, ?, ?, 1)'
  );
  for (const c of categories) {
    await insertCat.run(c.id, c.name, c.slug, c.description);
  }

  const conditions = [
    { id: 'cond-1', name: 'Lower Back & Sciatica Pain', cat: 'cat-ortho' },
    { id: 'cond-2', name: 'Total Knee Replacement Recovery', cat: 'cat-postop' },
    { id: 'cond-3', name: 'Frozen Shoulder & Rotator Cuff', cat: 'cat-ortho' },
    { id: 'cond-4', name: 'ACL Ligament Tear Rehab', cat: 'cat-sports' },
    { id: 'cond-5', name: 'Post-Stroke Motor Recovery', cat: 'cat-neuro' },
    { id: 'cond-6', name: 'Senior Balance & Fall Prevention', cat: 'cat-geriatric' },
    { id: 'cond-7', name: 'Cervical Spondylosis', cat: 'cat-ortho' },
    { id: 'cond-8', name: 'Post-CABG Chest Physiotherapy', cat: 'cat-cardio' },
  ];
  const insertCond = db.prepare('INSERT INTO medical_conditions (id, name, category_id) VALUES (?, ?, ?)');
  for (const cond of conditions) {
    await insertCond.run(cond.id, cond.name, cond.cat);
  }
}
