import crypto from 'node:crypto';
import type { DbAdapter } from './db/adapter.ts';

export interface NotificationJob {
  userId: string;
  type: string;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  sendEmail?: boolean;
  sendSms?: boolean;
  recipientEmail?: string;
  recipientPhone?: string;
}

const pendingQueue: NotificationJob[] = [];
let workerScheduled = false;

export async function enqueueNotification(db: DbAdapter, job: NotificationJob): Promise<void> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await db.prepare(
    `INSERT INTO notifications
      (id, user_id, type, title, message, channel, delivery_status, related_entity_type, related_entity_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 'in_app', 'delivered', ?, ?, 0, ?)`
  ).run(
    id,
    job.userId,
    job.type,
    job.title,
    job.message,
    job.relatedEntityType ?? null,
    job.relatedEntityId ?? null,
    now
  );

  if (job.sendEmail !== false) {
    pendingQueue.push({ ...job, sendSms: Boolean(job.sendSms) });
    scheduleWorker(db);
  }
}

function scheduleWorker(db: DbAdapter): void {
  if (workerScheduled) return;
  workerScheduled = true;
  setImmediate(async () => {
    try {
      while (pendingQueue.length > 0) {
        const job = pendingQueue.shift();
        if (!job) continue;
        await processExternalChannels(db, job);
      }
    } finally {
      workerScheduled = false;
    }
  });
}

async function processExternalChannels(db: DbAdapter, job: NotificationJob): Promise<void> {
  const now = new Date().toISOString();

  // Configurable Email Notification Log / Outbox (uses SMTP_HOST when configured, local outbox delivery log otherwise)
  const emailChannelStatus = process.env.SMTP_HOST ? 'queued_smtp' : 'recorded_local_outbox';
  await db.prepare(
    `INSERT INTO notifications
      (id, user_id, type, title, message, channel, delivery_status, related_entity_type, related_entity_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 'email', ?, ?, ?, 1, ?)`
  ).run(
    crypto.randomUUID(),
    job.userId,
    job.type,
    job.title,
    job.message,
    emailChannelStatus,
    job.relatedEntityType ?? null,
    job.relatedEntityId ?? null,
    now
  );

  if (job.sendSms) {
    let smsStatus = 'recorded_local_outbox';
    const smsWebhook = process.env.SMS_WEBHOOK_URL;
    if (smsWebhook && job.recipientPhone) {
      try {
        const parsed = new URL(smsWebhook);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          await fetch(parsed.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: job.recipientPhone,
              message: `${job.title}: ${job.message}`,
            }),
          });
          smsStatus = 'dispatched_webhook';
        }
      } catch {
        smsStatus = 'failed_webhook';
      }
    }
    await db.prepare(
      `INSERT INTO notifications
        (id, user_id, type, title, message, channel, delivery_status, related_entity_type, related_entity_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 'sms', ?, ?, ?, 1, ?)`
    ).run(
      crypto.randomUUID(),
      job.userId,
      job.type,
      job.title,
      job.message,
      smsStatus,
      job.relatedEntityType ?? null,
      job.relatedEntityId ?? null,
      now
    );
  }
}
