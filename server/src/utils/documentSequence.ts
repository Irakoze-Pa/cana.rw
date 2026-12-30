import mongoose, { type ClientSession, type Model } from "mongoose";

type SequenceCounterDocument = {
  _id: string;
  value: number;
};

const sequenceCounterSchema = new mongoose.Schema<SequenceCounterDocument>(
  {
    _id: { type: String, required: true },
    value: { type: Number, required: true, min: 0, default: 0 },
  },
  { collection: "document_sequences", versionKey: false },
);

const DocumentSequence = (mongoose.models.DocumentSequence as
  | Model<SequenceCounterDocument>
  | undefined) || mongoose.model<SequenceCounterDocument>("DocumentSequence", sequenceCounterSchema);

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const valuesAtPath = (value: unknown, path: string[]): unknown[] => {
  if (Array.isArray(value)) return value.flatMap((item) => valuesAtPath(item, path));
  if (!value || typeof value !== "object" || path.length === 0) return [];
  const [head, ...tail] = path;
  const next = (value as Record<string, unknown>)[head];
  return tail.length ? valuesAtPath(next, tail) : Array.isArray(next) ? next : [next];
};

/** CANA operates in Rwanda; document-year rollover follows Kigali local time. */
export function currentBusinessYear(date = new Date()) {
  return Number(
    new Intl.DateTimeFormat("en", {
      timeZone: "Africa/Kigali",
      year: "numeric",
    }).format(date),
  );
}

export function currentBusinessDateStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kigali",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}${value.month}${value.day}`;
}

type AllocateOptions = {
  /** Pass null for a sequence whose printed format has no year. */
  year?: number | null;
  width?: number;
  count?: number;
  session?: ClientSession;
};

/**
 * Allocate one or more unique, monotonically increasing document numbers.
 * The counter is atomically advanced and reconciled against records already
 * stored, so deleted records never make a previously issued number reusable.
 */
export async function allocateDocumentNumbers(
  prefix: string,
  model: Model<any>,
  field: string,
  options: AllocateOptions = {},
): Promise<string[]> {
  const { width = 5, count = 1, session } = options;
  if (!prefix.trim()) throw new Error("A document-number prefix is required.");
  if (!Number.isInteger(width) || width < 1 || width > 12)
    throw new Error("Document-number width must be between 1 and 12.");
  if (!Number.isInteger(count) || count < 1 || count > 1000)
    throw new Error("Document-number allocation count must be between 1 and 1000.");

  const year = options.year === null ? null : options.year ?? currentBusinessYear();
  const numberPrefix = year === null ? `${prefix}-` : `${prefix}-${year}-`;
  const pattern = new RegExp(`^${escapeRegExp(numberPrefix)}\\d+$`);
  let highestStored = 0;
  if (field.includes(".")) {
    const existing = await model
      .find({ [field]: pattern })
      .select(field)
      .session(session || null)
      .lean();
    const values = existing
      .flatMap((record) => valuesAtPath(record, field.split(".")))
      .map((value) => Number(String(value || "").slice(numberPrefix.length)))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    highestStored = values.length ? Math.max(...values) : 0;
  } else {
    const latest = await model
      .findOne({ [field]: pattern })
      .sort({ [field]: -1 })
      .select(field)
      .session(session || null)
      .lean();
    const latestValue = Number(String((latest as any)?.[field] || "").slice(numberPrefix.length));
    highestStored = Number.isSafeInteger(latestValue) && latestValue > 0 ? latestValue : 0;
  }
  const counterId = `${model.collection.collectionName}:${numberPrefix}`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const counter = await DocumentSequence.findOneAndUpdate(
        { _id: counterId },
        [
          {
            $set: {
              value: {
                $add: [
                  { $max: [{ $ifNull: ["$value", 0] }, highestStored] },
                  count,
                ],
              },
            },
          },
        ],
        {
          upsert: true,
          new: true,
          updatePipeline: true,
          ...(session ? { session } : {}),
        },
      ).lean();

      const last = Number(counter?.value);
      if (!Number.isSafeInteger(last) || last < count)
        throw new Error("Could not allocate a document number.");
      const first = last - count + 1;
      return Array.from(
        { length: count },
        (_, index) => `${numberPrefix}${String(first + index).padStart(width, "0")}`,
      );
    } catch (error) {
      if ((error as { code?: number }).code !== 11000 || attempt === 4) throw error;
    }
  }

  throw new Error("Could not allocate a document number. Please try again.");
}

export async function allocateDocumentNumber(
  prefix: string,
  model: Model<any>,
  field: string,
  options: Omit<AllocateOptions, "count"> = {},
) {
  const [number] = await allocateDocumentNumbers(prefix, model, field, options);
  return number;
}
