import { LIMITS, REQUEST_STATUSES } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { jsonOptions, localizedExtras } from './common.js';

const isInteger = { validator: Number.isInteger, message: 'Must be an integer' };

const requestItemSchema = new Schema(
  {
    teaItemId: { type: Schema.Types.ObjectId, ref: 'TeaItem', required: true },
    /** Snapshot of the item name at request time. */
    name: { type: String, required: true, trim: true, maxlength: LIMITS.teaItemNameMax },
    /** Snapshot of the item's Sinhala / Tamil names. */
    nameI18n: { type: localizedExtras(LIMITS.teaItemNameMax), default: undefined },
    quantity: { type: Number, required: true, min: 1, max: LIMITS.quantityPerItemMax, validate: isInteger },
  },
  { _id: false },
);

const requesterSnapshotSchema = new Schema(
  {
    fullName: { type: String, required: true, maxlength: LIMITS.fullNameMax },
    employeeId: { type: String, required: true, maxlength: LIMITS.employeeIdMax },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    departmentName: { type: String, required: true, maxlength: LIMITS.departmentNameMax },
  },
  { _id: false },
);

const statusChangeSchema = new Schema(
  {
    /** null for the creation entry. */
    from: { type: String, enum: [...REQUEST_STATUSES, null], default: null },
    to: { type: String, enum: REQUEST_STATUSES, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
    reason: { type: String, trim: true, maxlength: LIMITS.reasonMax },
  },
  { _id: false },
);

const teaRequestSchema = new Schema(
  {
    requestNo: { type: Number, required: true, min: 1, validate: isInteger },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requester: { type: requesterSnapshotSchema, required: true },
    items: {
      type: [requestItemSchema],
      validate: [
        {
          validator: (v: unknown[]) => v.length >= 1 && v.length <= LIMITS.requestItemsMax,
          message: `A request needs 1-${LIMITS.requestItemsMax} items`,
        },
        {
          validator: (v: { teaItemId: unknown }[]) => new Set(v.map((i) => String(i.teaItemId))).size === v.length,
          message: 'Duplicate tea item',
        },
      ],
    },
    instructions: { type: String, trim: true, maxlength: LIMITS.instructionsMax },
    status: { type: String, enum: REQUEST_STATUSES, default: 'PENDING', required: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, trim: true, maxlength: LIMITS.reasonMax },
    statusHistory: {
      type: [statusChangeSchema],
      default: [],
      validate: {
        validator: (v: unknown[]) => v.length <= LIMITS.statusHistoryMax,
        message: 'Status history is too long',
      },
    },
    completedAt: { type: Date },
    /** Preferred delivery time; missing/null = as soon as possible (docs/scheduled-orders.md). */
    scheduledFor: { type: Date, default: null },
    /** When the tea shop was reminded that this timed order is due (at most once). */
    dueReminderSentAt: { type: Date, default: null },
    /** When a tea maker first saw the order, and who (docs/order-seen.md). Missing/null = unseen. */
    seenAt: { type: Date, default: null },
    seenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    collection: 'teaRequests',
    timestamps: true,
    optimisticConcurrency: true,
    toJSON: jsonOptions(),
  },
);

// Document-level rule (atomic status updates in services enforce the same rule via Zod + the status machine).
teaRequestSchema.pre('validate', function () {
  if (this.get('status') === 'REJECTED' && !this.get('reason')) {
    this.invalidate('reason', 'A reason is required when rejecting');
  }
});

teaRequestSchema.index({ requestNo: 1 }, { unique: true });
teaRequestSchema.index({ requestedBy: 1, createdAt: -1 });
teaRequestSchema.index({ status: 1, createdAt: 1 });
teaRequestSchema.index({ assignedTo: 1, status: 1 });
teaRequestSchema.index({ 'requester.departmentId': 1, createdAt: -1 });
teaRequestSchema.index({ createdAt: -1 });
// The reminder check: unfinished timed orders not yet reminded, by time.
teaRequestSchema.index(
  { scheduledFor: 1 },
  { name: 'due_reminders', partialFilterExpression: { scheduledFor: { $type: 'date' }, dueReminderSentAt: null } },
);

export type TeaRequestDoc = InferSchemaType<typeof teaRequestSchema>;
export const TeaRequest = model('TeaRequest', teaRequestSchema);
