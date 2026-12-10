import { Schema, model, Types, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const EMAIL_STATUSES = ['scheduled', 'sending', 'sent', 'failed', 'cancelled'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/**
 * One document per recipient. MongoDB is the source of truth for what the user
 * asked for and what happened; Redis/BullMQ only holds the "when to run" timers.
 */
const emailSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    batchId: { type: String, required: true, index: true },
    to: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },

    status: { type: String, enum: EMAIL_STATUSES, default: 'scheduled', index: true },
    scheduledAt: { type: Date, required: true },
    // Set when the per-user hourly limit pushes the send into a later hour.
    deferredUntil: { type: Date, default: null },

    sentAt: { type: Date, default: null },
    messageId: { type: String, default: null },
    previewUrl: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: null },
  },
  { timestamps: true },
);

emailSchema.index({ userId: 1, status: 1, scheduledAt: 1 });

export type EmailAttrs = InferSchemaType<typeof emailSchema>;
export type EmailDoc = HydratedDocument<EmailAttrs>;

export const Email = model('Email', emailSchema);

/** Deterministic BullMQ job id: the same email can never be queued twice. */
export const jobIdFor = (emailId: string | Types.ObjectId) => `email-${String(emailId)}`;

/** When the job should actually run (a rate-limit deferral overrides the original time). */
export const dueAt = (e: Pick<EmailAttrs, 'scheduledAt' | 'deferredUntil'>) =>
  e.deferredUntil && e.deferredUntil > e.scheduledAt ? e.deferredUntil : e.scheduledAt;
