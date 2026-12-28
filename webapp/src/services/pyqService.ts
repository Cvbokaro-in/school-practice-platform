import "server-only";
import { randomUUID } from "node:crypto";
import { SUBJECTS_BY_CLASS } from "../lib/subjects";
import {
  backendSupabaseConfigured,
  getSupabaseAdmin,
  HttpError,
  verifyStudentToken,
} from "../config/supabaseAdmin";
import { serverCache } from "../lib/serverCache";
import { safePdfPath } from "./revisionService";

export const PYQ_BUCKET_NAME = "PYQS";

export type Paper = {
  id: string;
  title: string;
  classLevel: 10 | 12;
  subject: string;
  subjectSlug: string;
  year: number;
  storagePath: string;
  sourceLabel?: string;
  createdAt?: string;
};

export type UploadPaperInput = {
  title?: string;
  classLevel: 10 | 12;
  subjectSlug?: string;
  subjectId?: string;
  subjectName?: string;
  year: number;
  fileName?: string;
  fileBuffer?: Buffer;
  fileBase64?: string;
  storagePath?: string;
  sourceLabel?: string;
  /** When true, register an existing object already in the PYQS bucket without uploading a new PDF. */
  adoptExistingPath?: boolean;
};

const SUBJECT_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    [...SUBJECTS_BY_CLASS[10], ...SUBJECTS_BY_CLASS[12]].map((s) => [s.slug, s.name])
  ),
  maths: "Mathematics",
  mathematics: "Mathematics",
  science: "Science",
  "social-science": "Social Science",
  hindi: "Hindi",
  ai: "Artificial Intelligence",
};

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function resolvePyqSubject(
  classLevel: 10 | 12,
  rawSubject: string
): { slug: string; name: string } {
  const cls: 10 | 12 = Number(classLevel) === 12 ? 12 : 10;
  const cleaned = (rawSubject || "")
    .trim()
    .toLowerCase()
    .replace(/-(?:10|12)$/, "")
    .replace(/[_\s]+/g, "-");

  const classList = SUBJECTS_BY_CLASS[cls];
  const exact = classList.find(
    (s) => s.slug === cleaned || slugify(s.name) === cleaned
  );
  if (exact) return { slug: exact.slug, name: exact.name };

  if (cleaned === "math" || cleaned === "maths" || cleaned === "mathematics") {
    return cls === 12
      ? { slug: "mathematics", name: "Mathematics" }
      : { slug: "maths", name: "Mathematics" };
  }
  if (cleaned === "sst" || cleaned === "socialscience" || cleaned === "social-science") {
    return { slug: "social-science", name: "Social Science" };
  }
  if (cleaned === "ai" || cleaned === "artificial-intelligence") {
    return { slug: "ai", name: "Artificial Intelligence" };
  }

  const fallbackSlug =
    cleaned.replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") ||
    (cls === 12 ? "mathematics" : "maths");
  return {
    slug: fallbackSlug,
    name: SUBJECT_LABELS[fallbackSlug] || rawSubject.trim() || "Mathematics",
  };
}

let pyqBucketEnsured = false;

async function ensurePyqBucketExists(db: ReturnType<typeof getSupabaseAdmin>) {
  if (pyqBucketEnsured) return;
  try {
    const { data: buckets } = await db.storage.listBuckets();
    if (!buckets?.some((b) => b.name === PYQ_BUCKET_NAME)) {
      await db.storage.createBucket(PYQ_BUCKET_NAME, {
        public: false,
        fileSizeLimit: 52428800,
        allowedMimeTypes: ["application/pdf"],
      });
    }
    pyqBucketEnsured = true;
  } catch {
    // Non-fatal: bucket may already exist or creation may require dashboard privileges
  }
}

function validatePdfBuffer(pdfBuffer: Buffer): void {
  if (pdfBuffer.byteLength === 0) {
    throw new HttpError(400, "The uploaded PDF file is empty.");
  }
  if (pdfBuffer.byteLength > 50 * 1024 * 1024) {
    throw new HttpError(400, "PDF file size must be under 50 MB.");
  }
  const header = pdfBuffer.subarray(0, 5).toString("utf8");
  if (!header.startsWith("%PDF")) {
    throw new HttpError(400, "Only valid PDF files (.pdf) are allowed for PYQ papers.");
  }
}

/**
 * Every paper, for the Previous-year papers screen. Titles and years only; the PDF itself needs a signed link.
 * Cached on the server (3 min fresh + 10 min SWR) so the database is not queried on every page visit.
 */
export async function listPapers(): Promise<Paper[]> {
  return serverCache.getOrFetch<Paper[]>(
    "pyqs:list",
    async () => {
      const db = getSupabaseAdmin();
      const { data, error } = await db
        .from("papers")
        .select("id, title, class_level, subject_id, year, storage_path, source_label, created_at")
        .order("year", { ascending: false })
        .order("title", { ascending: true });
      if (error) throw error;
      const { data: subjects, error: subjectsError } = await db
        .from("subjects")
        .select("id, class_level, name");
      if (subjectsError) throw subjectsError;
      const subjectNames = new Map(
        (subjects ?? []).map((subject) => [
          `${Number(subject.class_level)}:${String(subject.id).toLowerCase().replace(/-(?:10|12)$/, "")}`,
          String(subject.name),
        ])
      );
      return (data ?? [])
        .filter((row) => String(row.source_label ?? "") !== "revision-sheet")
        .map((row) => {
          const slug = String(row.subject_id || "").toLowerCase();
          const classLevel = (Number(row.class_level) === 12 ? 12 : 10) as 10 | 12;
          return {
            id: row.id,
            title: row.title,
            classLevel,
            subject: subjectNames.get(`${classLevel}:${slug}`) || SUBJECT_LABELS[slug] || row.subject_id,
            subjectSlug: slug,
            year: Number(row.year),
            storagePath: row.storage_path,
            sourceLabel: row.source_label ?? "verified-pyq",
            createdAt: row.created_at ?? undefined,
          };
        });
    },
    {
      ttlMs: 3 * 60 * 1000,
      staleWhileRevalidateMs: 10 * 60 * 1000,
      tags: ["pyqs", "storage"],
    }
  );
}

export class PyqService {
  /**
   * Uploads a new PYQ PDF into the private `PYQS` bucket and records it in `public.papers`.
   * Also supports registering an existing bucket file when `adoptExistingPath` is true.
   */
  static async uploadPaper(input: UploadPaperInput): Promise<Paper> {
    if (!backendSupabaseConfigured) {
      throw new HttpError(503, "Backend database is not configured.");
    }

    const classLevel: 10 | 12 = Number(input.classLevel) === 12 ? 12 : 10;
    const rawSubject = input.subjectSlug || input.subjectId || input.subjectName || "";
    const resolvedSubject = resolvePyqSubject(classLevel, rawSubject);
    const subjectName = input.subjectName?.trim() || resolvedSubject.name;

    const currentYear = new Date().getFullYear();
    const year = Math.trunc(Number(input.year));
    if (!Number.isFinite(year) || year < 2000 || year > currentYear + 2) {
      throw new HttpError(400, `Please enter a valid exam year between 2000 and ${currentYear + 2}.`);
    }

    const title =
      (input.title || "").trim() ||
      `CBSE Class ${classLevel} ${subjectName} (${year})`;
    if (title.length < 2) {
      throw new HttpError(400, "Please enter a title for the PYQ paper.");
    }
    if (title.length > 180) {
      throw new HttpError(400, "PYQ title must be 180 characters or fewer.");
    }

    let pdfBuffer: Buffer | null = null;
    if (input.fileBuffer) {
      pdfBuffer = input.fileBuffer;
    } else if (input.fileBase64) {
      const cleaned = input.fileBase64.replace(/^data:application\/pdf;base64,/i, "").trim();
      if (cleaned) {
        pdfBuffer = Buffer.from(cleaned, "base64");
      }
    }

    if (!input.adoptExistingPath && !pdfBuffer) {
      throw new HttpError(400, "Please attach a PDF file for the PYQ paper.");
    }

    if (pdfBuffer) {
      validatePdfBuffer(pdfBuffer);
    }

    const paperId = randomUUID();
    const createdAt = new Date().toISOString();
    const uniqueSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const safeTitleSlug = slugify(title).slice(0, 60) || "paper";

    let storagePath: string;
    if (input.storagePath && input.storagePath.trim() !== "") {
      const safeRequested = safePdfPath(input.storagePath);
      if (!safeRequested) {
        throw new HttpError(400, "Invalid storage path for the PYQ paper.");
      }
      storagePath = safeRequested;
    } else {
      const generated = `${classLevel}/${resolvedSubject.slug}/${year}-${safeTitleSlug}-${uniqueSuffix}.pdf`;
      storagePath = safePdfPath(generated) ?? `${classLevel}/pyq-${uniqueSuffix}.pdf`;
    }

    const db = getSupabaseAdmin();
    await ensurePyqBucketExists(db);

    if (pdfBuffer) {
      const { error: uploadErr } = await db.storage
        .from(PYQ_BUCKET_NAME)
        .upload(storagePath, pdfBuffer, {
          contentType: "application/pdf",
          upsert: true,
        });
      if (uploadErr) {
        throw new HttpError(
          500,
          `Failed to upload PDF to Supabase bucket ${PYQ_BUCKET_NAME}: ${uploadErr.message}`
        );
      }
    }

    const sourceLabel = (input.sourceLabel || "verified-pyq").trim().slice(0, 64) || "verified-pyq";
    const { data: inserted, error: dbErr } = await db
      .from("papers")
      .upsert(
        {
          id: paperId,
          title,
          class_level: classLevel,
          subject_id: resolvedSubject.slug,
          year,
          storage_path: storagePath,
          source_label: sourceLabel,
          created_at: createdAt,
        },
        { onConflict: "storage_path" }
      )
      .select("id, title, class_level, subject_id, year, storage_path, source_label, created_at")
      .single();

    if (dbErr || !inserted) {
      if (pdfBuffer) {
        await db.storage.from(PYQ_BUCKET_NAME).remove([storagePath]).catch(() => undefined);
      }
      throw new HttpError(
        503,
        dbErr ? `The PYQ paper could not be saved: ${dbErr.message}` : "The PYQ paper could not be saved."
      );
    }

    serverCache.invalidateByTags("pyqs", "storage");

    return {
      id: inserted.id,
      title: inserted.title,
      classLevel: (Number(inserted.class_level) === 12 ? 12 : 10) as 10 | 12,
      subject: subjectName,
      subjectSlug: String(inserted.subject_id).toLowerCase(),
      year: Number(inserted.year),
      storagePath: inserted.storage_path,
      sourceLabel: inserted.source_label ?? sourceLabel,
      createdAt: inserted.created_at ?? createdAt,
    };
  }

  /**
   * Replaces the stored PDF file for an existing PYQ paper (also repairs broken storage links).
   */
  static async replacePaperPdf(id: string, fileBuffer: Buffer): Promise<{ ok: true; storagePath: string }> {
    if (!backendSupabaseConfigured) {
      throw new HttpError(503, "Backend database is not configured.");
    }
    const trimmedId = (id || "").trim();
    if (!trimmedId) throw new HttpError(400, "Paper ID is required.");
    validatePdfBuffer(fileBuffer);

    const db = getSupabaseAdmin();
    const { data: existing, error: fetchErr } = await db
      .from("papers")
      .select("id, title, class_level, subject_id, year, storage_path")
      .eq("id", trimmedId)
      .maybeSingle();

    if (fetchErr || !existing) {
      throw new HttpError(404, "PYQ paper not found.");
    }

    await ensurePyqBucketExists(db);

    let targetPath = safePdfPath(existing.storage_path);
    if (!targetPath) {
      const cls = Number(existing.class_level) === 12 ? 12 : 10;
      const slug = slugify(String(existing.subject_id || "maths")) || "maths";
      const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      targetPath = `${cls}/${slug}/${existing.year || new Date().getFullYear()}-${suffix}.pdf`;
    }

    const { error: uploadErr } = await db.storage
      .from(PYQ_BUCKET_NAME)
      .upload(targetPath, fileBuffer, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadErr) {
      throw new HttpError(500, `Failed to replace PYQ PDF in storage: ${uploadErr.message}`);
    }

    if (targetPath !== existing.storage_path) {
      const { error: updateErr } = await db
        .from("papers")
        .update({ storage_path: targetPath })
        .eq("id", trimmedId);
      if (updateErr) {
        throw new HttpError(500, `PDF uploaded, but failed to update storage path: ${updateErr.message}`);
      }
    }

    serverCache.invalidateByTags("pyqs", "storage");
    return { ok: true, storagePath: targetPath };
  }

  /**
   * Deletes a PYQ paper row and its corresponding PDF object from the `PYQS` bucket.
   */
  static async deletePaper(id: string): Promise<{ ok: true }> {
    if (!backendSupabaseConfigured) {
      throw new HttpError(503, "Backend database is not configured.");
    }
    const trimmed = (id || "").trim();
    if (!trimmed) throw new HttpError(400, "Paper ID is required.");

    const db = getSupabaseAdmin();
    const { data: row } = await db
      .from("papers")
      .select("storage_path")
      .eq("id", trimmed)
      .maybeSingle();

    const { error } = await db.from("papers").delete().eq("id", trimmed);
    if (error) {
      throw new HttpError(500, `Failed to delete PYQ paper: ${error.message}`);
    }

    if (row?.storage_path) {
      const safePath = safePdfPath(String(row.storage_path));
      if (safePath) {
        await db.storage.from(PYQ_BUCKET_NAME).remove([safePath]).catch(() => undefined);
      }
    }

    serverCache.invalidateByTags("pyqs", "storage");
    return { ok: true };
  }

  /**
   * A temporary 10 minute link to a paper in the private PYQS bucket, after checking the student's sign-in.
   * Signed URLs are cached on the server for 5 minutes (well within their 10-minute validity) to offload Supabase Storage.
   */
  static async getSignedPaperUrl(userJwtToken: string, paperId: string) {
    await verifyStudentToken(userJwtToken);

    return serverCache.getOrFetch<{ title: string; signedUrl: string }>(
      `pyqs:signed:${paperId}`,
      async () => {
        const db = getSupabaseAdmin();
        const { data: paper, error: dbErr } = await db
          .from("papers")
          .select("title, storage_path")
          .eq("id", paperId)
          .single();
        if (dbErr || !paper) throw new HttpError(404, "Question paper not found.");

        const { data: signed, error: signErr } = await db.storage
          .from(PYQ_BUCKET_NAME)
          .createSignedUrl(paper.storage_path, 600);
        if (signErr || !signed?.signedUrl) {
          throw new HttpError(500, "Could not open the paper. Please try again.");
        }

        return { title: paper.title, signedUrl: signed.signedUrl };
      },
      {
        ttlMs: 5 * 60 * 1000,
        staleWhileRevalidateMs: 2 * 60 * 1000,
        tags: ["pyqs", "storage"],
      }
    );
  }
}
