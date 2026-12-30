import "server-only";
import { randomUUID } from "node:crypto";
import {
  getSupabaseAdmin,
  HttpError,
  backendSupabaseConfigured,
} from "../config/supabaseAdmin";
import { requireAdminAccess } from "./adminUsers";
import {
  RevisionService,
  REVISION_BUCKET_NAME,
  safePdfPath,
  signStreamQuery,
} from "../services/revisionService";
import { listPapers, PyqService, PYQ_BUCKET_NAME, resolvePyqSubject } from "../services/pyqService";
import {
  listMocks,
  deleteMockTest,
} from "../services/mockService";
import { subjectById } from "../data/content";
import { serverCache } from "../lib/serverCache";
import { fetchAll } from "../lib/fetchAll";
import {
  asObject,
  fail,
  ok,
  toResponse,
  type BackendRequest,
  type BackendResponse,
} from "./http";

export { PYQ_BUCKET_NAME };

async function removeStorageFiles(bucket: string, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await getSupabaseAdmin().storage.from(bucket).remove(paths);
  if (error) {
    throw new HttpError(500, `Failed to delete storage files from ${bucket}: ${error.message}`);
  }
}

export type StorageRevisionItem = {
  id: string;
  title: string;
  class_level: 10 | 12;
  classLevel: 10 | 12;
  subject_id: string;
  subjectId: string;
  subject: string;
  subjectName: string;
  chapter_slug: string;
  chapterSlug: string;
  chapter_name: string;
  chapterName: string;
  storage_bucket: string;
  storageBucket: string;
  storage_path: string;
  storagePath: string;
  pdfUrl: string;
  is_published: boolean;
  isPublished: boolean;
  has_broken_link: boolean;
  hasBrokenLink: boolean;
  created_at: string;
  createdAt: string;
};

export type StoragePyqItem = {
  id: string;
  title: string;
  class_level: 10 | 12;
  classLevel: 10 | 12;
  subject_id: string;
  subjectId: string;
  subject: string;
  year: number;
  source_label: string;
  sourceLabel: string;
  storage_bucket: string;
  storageBucket: string;
  storage_path: string;
  storagePath: string;
  pdfUrl: string;
  has_broken_link: boolean;
  hasBrokenLink: boolean;
  created_at: string;
  createdAt: string;
};

export type StorageMockItem = {
  id: string;
  title: string;
  class_level: 10 | 12;
  classLevel: 10 | 12;
  subject_id: string;
  subjectId: string;
  subject: string;
  subjectName: string;
  type: "mock" | "revision";
  duration_minutes: number;
  durationMinutes: number;
  question_count: number;
  questionCount: number;
  total_marks: number;
  totalMarks: number;
  is_published: boolean;
  isPublished: boolean;
  created_at: string;
  createdAt: string;
};

export type OrphanedStorageFile = {
  id: string;
  bucket: string;
  path: string;
  name: string;
  size: number;
  class_level: 10 | 12 | null;
  classLevel: 10 | 12 | null;
  updated_at: string;
  updatedAt: string;
  previewUrl: string;
};

export type BrokenDbLink = {
  id: string;
  itemType: "revision" | "pyq";
  title: string;
  classLevel: 10 | 12;
  subject: string;
  bucket: string;
  storagePath: string;
};

const fallbackPyqs: StoragePyqItem[] = [];

const memoryUnpublishedIds = new Set<string>();

/**
 * Recursively lists files in a Supabase Storage bucket up to depth 3.
 */
async function listBucketFilesRecursive(
  bucket: string,
  prefix = "",
  depth = 0
): Promise<
  Array<{
    bucket: string;
    path: string;
    name: string;
    size: number;
    updatedAt: string;
  }>
> {
  if (!backendSupabaseConfigured || depth > 3) return [];
  const db = getSupabaseAdmin();
  try {
    const data = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await db.storage.from(bucket).list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (page.error || !Array.isArray(page.data)) return [];
      data.push(...page.data);
      if (page.data.length < 1000) break;
    }

    const results: Array<{
      bucket: string;
      path: string;
      name: string;
      size: number;
      updatedAt: string;
    }> = [];

    for (const item of data) {
      if (!item.name || item.name === ".emptyFolderPlaceholder") continue;
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      const isFolder = item.id === null || (!item.metadata && !item.name.includes("."));
      if (isFolder) {
        const nested = await listBucketFilesRecursive(bucket, fullPath, depth + 1);
        results.push(...nested);
      } else {
        results.push({
          bucket,
          path: fullPath,
          name: item.name,
          size: Number((item.metadata as any)?.size ?? 0),
          updatedAt: String(item.updated_at || item.created_at || new Date().toISOString()),
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

function inferClassFromPath(p: string): 10 | 12 | null {
  if (/^(?:12\/|.*\/12\/|12-)/i.test(p)) return 12;
  if (/^(?:10\/|.*\/10\/|10-)/i.test(p)) return 10;
  return null;
}

export function resolveSubjectForClass(
  classLevel: 10 | 12,
  rawSubject: string
): { subjectId: string; subjectName: string; subjectSlug: string } {
  const cls: 10 | 12 = Number(classLevel) === 12 ? 12 : 10;
  const cleaned = (rawSubject || "")
    .trim()
    .toLowerCase()
    .replace(/-(?:10|12)$/, "")
    .replace(/[_\s]+/g, "-");

  switch (cleaned) {
    case "mathematics":
    case "maths":
    case "math":
      return {
        subjectId: `maths-${cls}`,
        subjectName: "Mathematics",
        subjectSlug: cls === 12 ? "mathematics" : "maths",
      };
    case "science":
      return {
        subjectId: `science-${cls}`,
        subjectName: "Science",
        subjectSlug: "science",
      };
    case "social-science":
    case "socialscience":
    case "sst":
      return {
        subjectId: `social-science-${cls}`,
        subjectName: "Social Science",
        subjectSlug: "social-science",
      };
    case "english":
    case "english-core":
      return {
        subjectId: `english-${cls}`,
        subjectName: cls === 12 ? "English Core" : "English",
        subjectSlug: "english",
      };
    case "hindi":
      return {
        subjectId: `hindi-${cls}`,
        subjectName: "Hindi",
        subjectSlug: "hindi",
      };
    case "artificial-intelligence":
    case "artificialintelligence":
    case "ai":
      return {
        subjectId: `ai-${cls}`,
        subjectName: "Artificial Intelligence",
        subjectSlug: "ai",
      };
    case "physics":
      return {
        subjectId: `physics-${cls}`,
        subjectName: "Physics",
        subjectSlug: "physics",
      };
    case "chemistry":
      return {
        subjectId: `chemistry-${cls}`,
        subjectName: "Chemistry",
        subjectSlug: "chemistry",
      };
    default: {
      const pyqMatch = resolvePyqSubject(cls, rawSubject);
      const matched =
        subjectById(`${pyqMatch.slug}-${cls}`) ?? subjectById(rawSubject.trim());
      if (matched) {
        const slug = matched.id.replace(/-(?:10|12)$/, "");
        return {
          subjectId: matched.id,
          subjectName: matched.name === "Maths" ? "Mathematics" : matched.name,
          subjectSlug: slug,
        };
      }
      return {
        subjectId: `${pyqMatch.slug}-${cls}`,
        subjectName: pyqMatch.name,
        subjectSlug: pyqMatch.slug,
      };
    }
  }
}

export async function getStorageAuditData(filters?: {
  classLevel?: 10 | 12;
}): Promise<{
  summary: {
    totalPdfs: number;
    totalRevisionSheets: number;
    totalPyqs: number;
    totalMockTests: number;
    publishedMockTests: number;
    orphanedFilesCount: number;
    brokenLinksCount: number;
  };
  revisionSheets: StorageRevisionItem[];
  pyqs: StoragePyqItem[];
  mockTests: StorageMockItem[];
  orphanedFiles: OrphanedStorageFile[];
  brokenLinks: BrokenDbLink[];
}> {
  const cacheKey = `storage:audit:${filters?.classLevel ?? "all"}`;
  return serverCache.getOrFetch(
    cacheKey,
    async () => getStorageAuditDataUncached(filters),
    { ttlMs: 180_000, staleWhileRevalidateMs: 300_000, tags: ["storage", "revision", "pyqs", "mocks"] }
  );
}

async function getStorageAuditDataUncached(filters?: {
  classLevel?: 10 | 12;
}) {
  // 1. Load Revision Sheets (including unpublished sheets for admin storage audit)
  const rawRevisions = await RevisionService.listRevisionSheets({ includeUnpublished: true });

  // 2. Load PYQs
  let rawPyqs: StoragePyqItem[] = [];
  if (backendSupabaseConfigured) {
    try {
      const papers = await listPapers();
      rawPyqs = papers.map((p) => {
        const createdAt = p.createdAt || new Date().toISOString();
        const sourceLabel = p.sourceLabel || "verified-pyq";
        return {
          id: p.id,
          title: p.title,
          class_level: p.classLevel,
          classLevel: p.classLevel,
          subject_id: p.subjectSlug,
          subjectId: p.subjectSlug,
          subject: p.subject,
          year: p.year,
          source_label: sourceLabel,
          sourceLabel,
          storage_bucket: PYQ_BUCKET_NAME,
          storageBucket: PYQ_BUCKET_NAME,
          storage_path: p.storagePath,
          storagePath: p.storagePath,
          pdfUrl: `/api/admin/storage?action=preview&bucket=${encodeURIComponent(PYQ_BUCKET_NAME)}&path=${encodeURIComponent(p.storagePath)}`,
          has_broken_link: false,
          hasBrokenLink: false,
          created_at: createdAt,
          createdAt,
        };
      });
    } catch {
      rawPyqs = [...fallbackPyqs];
    }
  } else {
    rawPyqs = [...fallbackPyqs];
  }

  // 3. Load Mock Tests (both published and unpublished when Supabase is configured)
  let rawMocks: StorageMockItem[] = [];
  if (backendSupabaseConfigured) {
    try {
      const db = getSupabaseAdmin();
      const { data: testRows, error } = await db
        .from("tests")
        .select(
          "id, title, class_level, subject_id, type, duration_minutes, is_published, created_at"
        )
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(testRows) && testRows.length > 0) {
        const testIds = testRows.map((t) => String(t.id));
        const tqRows = await fetchAll<{ test_id: string; question_id: string }>((from, to) =>
          db
            .from("test_questions")
            .select("test_id, question_id")
            .in("test_id", testIds)
            .order("test_id")
            .order("question_id")
            .range(from, to)
        );

        const qCountByTest = new Map<string, number>();
        for (const r of tqRows) {
          const tId = String(r.test_id);
          qCountByTest.set(tId, (qCountByTest.get(tId) ?? 0) + 1);
        }

        rawMocks = testRows.map((r) => {
          const id = String(r.id);
          const cls = (Number(r.class_level) === 12 ? 12 : 10) as 10 | 12;
          const subId = String(r.subject_id || "maths-10");
          const subName = subjectById(subId)?.name ?? subId;
          const qCount = qCountByTest.get(id) ?? 0;
          const isPub =
            Boolean(r.is_published) && !memoryUnpublishedIds.has(id);
          const createdAt = String(r.created_at || new Date().toISOString());

          return {
            id,
            title: String(r.title),
            class_level: cls,
            classLevel: cls,
            subject_id: subId,
            subjectId: subId,
            subject: subName,
            subjectName: subName,
            type: r.type === "revision" ? "revision" : "mock",
            duration_minutes: Number(r.duration_minutes ?? 30),
            durationMinutes: Number(r.duration_minutes ?? 30),
            question_count: qCount,
            questionCount: qCount,
            total_marks: qCount * 2,
            totalMarks: qCount * 2,
            is_published: isPub,
            isPublished: isPub,
            created_at: createdAt,
            createdAt,
          };
        });
      }
    } catch {
      // Fallback below
    }
  }

  if (rawMocks.length === 0) {
    const fallbackMocks = await listMocks();
    rawMocks = fallbackMocks.map((m) => {
      const isPub = !memoryUnpublishedIds.has(m.id);
      const qCount = m.questions?.length ?? m.questionIds?.length ?? 0;
      const totalMarks = m.totalMarks ?? qCount;
      const subName = m.subjectName ?? subjectById(m.subjectId)?.name ?? m.subjectId;
      const createdAt = m.createdAt ?? new Date().toISOString();
      return {
        id: m.id,
        title: m.title,
        class_level: m.classLevel,
        classLevel: m.classLevel,
        subject_id: m.subjectId,
        subjectId: m.subjectId,
        subject: subName,
        subjectName: subName,
        type: m.type,
        duration_minutes: m.durationMinutes,
        durationMinutes: m.durationMinutes,
        question_count: qCount,
        questionCount: qCount,
        total_marks: totalMarks,
        totalMarks,
        is_published: isPub,
        isPublished: isPub,
        created_at: createdAt,
        createdAt,
      };
    });
  }

  // 4. List actual storage files in REVISION_SHEETS and PYQS buckets to detect orphans and broken links
  const [revBucketFiles, pyqBucketFiles] = await Promise.all([
    listBucketFilesRecursive(REVISION_BUCKET_NAME),
    listBucketFilesRecursive(PYQ_BUCKET_NAME),
  ]);

  const revBucketPaths = new Set(
    revBucketFiles.map((f) => f.path.replace(/^\/+/, ""))
  );
  const pyqBucketPaths = new Set(
    pyqBucketFiles.map((f) => f.path.replace(/^\/+/, ""))
  );

  const dbReferencedRevPaths = new Set<string>();
  const dbReferencedPyqPaths = new Set<string>();
  const brokenLinks: BrokenDbLink[] = [];

  const revisionSheets: StorageRevisionItem[] = rawRevisions.map((r) => {
    const cleanPath = (r.storagePath || "").replace(/^\/+/, "");
    if (cleanPath) dbReferencedRevPaths.add(cleanPath);
    const hasBrokenLink =
      backendSupabaseConfigured &&
      revBucketFiles.length > 0 &&
      Boolean(cleanPath) &&
      !revBucketPaths.has(cleanPath);

    if (hasBrokenLink) {
      brokenLinks.push({
        id: r.id,
        itemType: "revision",
        title: r.title,
        classLevel: r.classLevel,
        subject: r.subjectName,
        bucket: r.storageBucket || REVISION_BUCKET_NAME,
        storagePath: cleanPath,
      });
    }

    const isPub = (r.isPublished !== false) && !memoryUnpublishedIds.has(r.id);

    return {
      id: r.id,
      title: r.title,
      class_level: r.classLevel,
      classLevel: r.classLevel,
      subject_id: r.subjectId,
      subjectId: r.subjectId,
      subject: r.subjectName,
      subjectName: r.subjectName,
      chapter_slug: r.chapterSlug,
      chapterSlug: r.chapterSlug,
      chapter_name: r.chapterName,
      chapterName: r.chapterName,
      storage_bucket: r.storageBucket || REVISION_BUCKET_NAME,
      storageBucket: r.storageBucket || REVISION_BUCKET_NAME,
      storage_path: cleanPath,
      storagePath: cleanPath,
      pdfUrl: r.pdfUrl,
      is_published: isPub,
      isPublished: isPub,
      has_broken_link: hasBrokenLink,
      hasBrokenLink,
      created_at: r.createdAt,
      createdAt: r.createdAt,
    };
  });

  const pyqs: StoragePyqItem[] = rawPyqs.map((p) => {
    const cleanPath = (p.storagePath || "").replace(/^\/+/, "");
    if (cleanPath) dbReferencedPyqPaths.add(cleanPath);
    const hasBrokenLink =
      backendSupabaseConfigured &&
      pyqBucketFiles.length > 0 &&
      Boolean(cleanPath) &&
      !pyqBucketPaths.has(cleanPath);

    if (hasBrokenLink) {
      brokenLinks.push({
        id: p.id,
        itemType: "pyq",
        title: p.title,
        classLevel: p.classLevel,
        subject: p.subject,
        bucket: PYQ_BUCKET_NAME,
        storagePath: cleanPath,
      });
    }

    return {
      ...p,
      has_broken_link: hasBrokenLink,
      hasBrokenLink,
    };
  });

  const orphanedFiles: OrphanedStorageFile[] = [];
  for (const f of revBucketFiles) {
    const clean = f.path.replace(/^\/+/, "");
    if (!dbReferencedRevPaths.has(clean)) {
      const cls = inferClassFromPath(clean);
      orphanedFiles.push({
        id: `${REVISION_BUCKET_NAME}:${clean}`,
        bucket: REVISION_BUCKET_NAME,
        path: clean,
        name: f.name,
        size: f.size,
        class_level: cls,
        classLevel: cls,
        updated_at: f.updatedAt,
        updatedAt: f.updatedAt,
        previewUrl: `/api/revision/pdf?path=${encodeURIComponent(clean)}&class=${cls ?? 10}`,
      });
    }
  }
  for (const f of pyqBucketFiles) {
    const clean = f.path.replace(/^\/+/, "");
    if (!dbReferencedPyqPaths.has(clean) && !dbReferencedRevPaths.has(clean)) {
      const cls = inferClassFromPath(clean);
      orphanedFiles.push({
        id: `${PYQ_BUCKET_NAME}:${clean}`,
        bucket: PYQ_BUCKET_NAME,
        path: clean,
        name: f.name,
        size: f.size,
        class_level: cls,
        classLevel: cls,
        updated_at: f.updatedAt,
        updatedAt: f.updatedAt,
        previewUrl: `/api/admin/storage?action=preview&bucket=${encodeURIComponent(PYQ_BUCKET_NAME)}&path=${encodeURIComponent(clean)}`,
      });
    }
  }

  const clsFilter = filters?.classLevel;
  const filteredRevisions =
    clsFilter === 10 || clsFilter === 12
      ? revisionSheets.filter((r) => r.classLevel === clsFilter)
      : revisionSheets;
  const filteredPyqs =
    clsFilter === 10 || clsFilter === 12
      ? pyqs.filter((p) => p.classLevel === clsFilter)
      : pyqs;
  const filteredMocks =
    clsFilter === 10 || clsFilter === 12
      ? rawMocks.filter((m) => m.classLevel === clsFilter)
      : rawMocks;
  const filteredOrphans =
    clsFilter === 10 || clsFilter === 12
      ? orphanedFiles.filter(
          (o) => o.classLevel === null || o.classLevel === clsFilter
        )
      : orphanedFiles;

  const summary = {
    totalPdfs: revisionSheets.length + pyqs.length,
    totalRevisionSheets: revisionSheets.length,
    totalPyqs: pyqs.length,
    totalMockTests: rawMocks.length,
    publishedMockTests: rawMocks.filter((m) => m.isPublished).length,
    orphanedFilesCount: orphanedFiles.length,
    brokenLinksCount: brokenLinks.length,
  };

  return {
    summary,
    revisionSheets: filteredRevisions,
    pyqs: filteredPyqs,
    mockTests: filteredMocks,
    orphanedFiles: filteredOrphans,
    brokenLinks,
  };
}

/**
 * Updates metadata (title, class_level, subject, year, chapter, storage_path, source_label,
 * duration_minutes, type) or published status for a storage/content item.
 */
export async function updateStorageContentItem(input: {
  id: string;
  itemType: "revision" | "pyq" | "mock";
  title?: string;
  classLevel?: 10 | 12;
  subject?: string;
  year?: number;
  chapterName?: string;
  chapterSlug?: string;
  storagePath?: string;
  sourceLabel?: string;
  durationMinutes?: number;
  mockType?: "mock" | "revision";
  isPublished?: boolean;
}): Promise<{ ok: true }> {
  const id = (input.id || "").trim();
  if (!id) throw new HttpError(400, "Item ID is required.");

  const rememberPublishState = () => {
    if (input.isPublished === undefined) return;
    if (input.isPublished) {
      memoryUnpublishedIds.delete(id);
    } else {
      memoryUnpublishedIds.add(id);
    }
  };

  const fallbackClass: 10 | 12 = input.classLevel === 12 ? 12 : 10;

  if (input.itemType === "revision") {
    const localPatch: Parameters<typeof RevisionService.updateLocalRevisionSheet>[1] = {};
    if (input.title !== undefined && input.title.trim()) {
      localPatch.title = input.title.trim();
    }
    if (input.classLevel === 10 || input.classLevel === 12) {
      localPatch.classLevel = input.classLevel;
    }
    if (input.subject !== undefined && input.subject.trim()) {
      const resolved = resolveSubjectForClass(fallbackClass, input.subject);
      localPatch.subjectId = resolved.subjectId;
      localPatch.subjectName = resolved.subjectName;
      localPatch.subjectSlug = resolved.subjectSlug;
    }
    if (input.isPublished !== undefined) {
      localPatch.isPublished = Boolean(input.isPublished);
    }
    RevisionService.updateLocalRevisionSheet(id, localPatch);
  }

  if (!backendSupabaseConfigured) {
    rememberPublishState();
    if (input.itemType === "pyq") {
      const target = fallbackPyqs.find((p) => p.id === id);
      if (target) {
        if (input.title) target.title = input.title.trim();
        if (input.classLevel === 10 || input.classLevel === 12) {
          target.classLevel = input.classLevel;
          target.class_level = input.classLevel;
        }
        if (input.subject) {
          const resolved = resolveSubjectForClass(target.classLevel, input.subject);
          target.subject = resolved.subjectName;
          target.subjectId = resolved.subjectSlug;
          target.subject_id = resolved.subjectSlug;
        }
        if (input.year) target.year = input.year;
        if (input.sourceLabel) {
          target.sourceLabel = input.sourceLabel.trim();
          target.source_label = target.sourceLabel;
        }
      }
    }
    return { ok: true };
  }

  const db = getSupabaseAdmin();

  if (input.itemType === "mock") {
    let targetClass: 10 | 12 = fallbackClass;
    if (input.classLevel !== 10 && input.classLevel !== 12 && input.subject !== undefined) {
      const { data: existingTest } = await db
        .from("tests")
        .select("class_level")
        .eq("id", id)
        .maybeSingle();
      if (Number(existingTest?.class_level) === 12) targetClass = 12;
    }

    const patch: Record<string, unknown> = {};
    if (input.title !== undefined && input.title.trim()) {
      patch.title = input.title.trim();
    }
    if (input.classLevel === 10 || input.classLevel === 12) {
      patch.class_level = input.classLevel;
    }
    if (input.subject !== undefined && input.subject.trim()) {
      const resolved = resolveSubjectForClass(targetClass, input.subject);
      patch.subject_id = resolved.subjectId;
      await db
        .from("subjects")
        .upsert(
          { id: resolved.subjectId, class_level: targetClass, name: resolved.subjectName },
          { onConflict: "id" }
        );
    }
    if (input.durationMinutes !== undefined && Number.isFinite(input.durationMinutes)) {
      const dur = Math.trunc(Number(input.durationMinutes));
      if (dur >= 5 && dur <= 300) {
        patch.duration_minutes = dur;
      }
    }
    if (input.mockType === "mock" || input.mockType === "revision") {
      patch.type = input.mockType;
    }
    if (input.isPublished !== undefined) {
      patch.is_published = Boolean(input.isPublished);
    }
    if (Object.keys(patch).length > 0) {
      const { error } = await db.from("tests").update(patch).eq("id", id);
      if (error) throw new HttpError(500, `Failed to update mock test: ${error.message}`);
    }
    rememberPublishState();
    return { ok: true };
  }

  if (input.itemType === "revision") {
    let targetClass: 10 | 12 = fallbackClass;
    if (input.classLevel !== 10 && input.classLevel !== 12 && input.subject !== undefined) {
      try {
        const { data: existingRev } = await db
          .from("revision_sheets")
          .select("class_level")
          .eq("id", id)
          .maybeSingle();
        if (Number(existingRev?.class_level) === 12) targetClass = 12;
        else if (!existingRev) {
          const { data: legacyRev } = await db
            .from("papers")
            .select("class_level")
            .eq("id", id)
            .eq("source_label", "revision-sheet")
            .maybeSingle();
          if (Number(legacyRev?.class_level) === 12) targetClass = 12;
        }
      } catch {
        // The metadata update below reports database failures.
      }
    }

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (input.title !== undefined && input.title.trim()) {
      patch.title = input.title.trim();
    }
    if (input.classLevel === 10 || input.classLevel === 12) {
      patch.class_level = input.classLevel;
    }
    if (input.subject !== undefined && input.subject.trim()) {
      const resolved = resolveSubjectForClass(targetClass, input.subject);
      patch.subject_id = resolved.subjectId;
      patch.subject_name = resolved.subjectName;
      patch.subject_slug = resolved.subjectSlug;
    }
    if (input.chapterName !== undefined && input.chapterName.trim()) {
      patch.chapter_name = input.chapterName.trim();
    }
    if (input.chapterSlug !== undefined && input.chapterSlug.trim()) {
      patch.chapter_slug = input.chapterSlug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    }
    if (input.storagePath !== undefined && input.storagePath.trim()) {
      const validPath = safePdfPath(input.storagePath);
      if (!validPath) throw new HttpError(400, "Storage path must be a valid relative .pdf path.");
      patch.storage_path = validPath;
    }
    if (input.isPublished !== undefined) {
      patch.is_published = Boolean(input.isPublished);
    }
    const { data: updatedRows, error: revisionError } = await db
      .from("revision_sheets")
      .update(patch)
      .eq("id", id)
      .select("id");
    if (revisionError || !updatedRows?.length) {
      if (input.isPublished !== undefined) {
        if (revisionError) {
          throw new HttpError(500, `Failed to update revision sheet: ${revisionError.message}`);
        }
        throw new HttpError(
          400,
          "Publish status can only be changed for revision sheets stored in revision_sheets."
        );
      }

      const legacyPatch: Record<string, unknown> = {};
      if (input.title !== undefined && input.title.trim()) {
        legacyPatch.title = input.title.trim();
      }
      if (input.classLevel === 10 || input.classLevel === 12) {
        legacyPatch.class_level = input.classLevel;
      }
      if (input.subject !== undefined && input.subject.trim()) {
        legacyPatch.subject_id = resolveSubjectForClass(targetClass, input.subject).subjectSlug;
      }
      if (patch.storage_path) {
        legacyPatch.storage_path = patch.storage_path;
      }
      const { data: legacyRows, error: legacyError } = await db
        .from("papers")
        .update(legacyPatch)
        .eq("id", id)
        .eq("source_label", "revision-sheet")
        .select("id");
      if (legacyError) {
        throw new HttpError(500, `Failed to update revision sheet: ${legacyError.message}`);
      }
      if (!legacyRows?.length) {
        if (revisionError) {
          throw new HttpError(500, `Failed to update revision sheet: ${revisionError.message}`);
        }
        throw new HttpError(404, "Revision sheet was not found.");
      }
    }
    rememberPublishState();
    return { ok: true };
  }

  if (input.itemType === "pyq") {
    let targetClass: 10 | 12 = fallbackClass;
    if (input.classLevel !== 10 && input.classLevel !== 12 && input.subject !== undefined) {
      const { data: existingPaper } = await db
        .from("papers")
        .select("class_level")
        .eq("id", id)
        .maybeSingle();
      if (Number(existingPaper?.class_level) === 12) targetClass = 12;
    }

    const patch: Record<string, unknown> = {};
    if (input.title !== undefined && input.title.trim()) {
      patch.title = input.title.trim();
    }
    if (input.classLevel === 10 || input.classLevel === 12) {
      patch.class_level = input.classLevel;
    }
    let resolvedSubject: ReturnType<typeof resolveSubjectForClass> | null = null;
    if (input.subject !== undefined && input.subject.trim()) {
      resolvedSubject = resolveSubjectForClass(targetClass, input.subject);
      patch.subject_id = resolvedSubject.subjectSlug;
    }
    if (input.year !== undefined && Number.isFinite(input.year)) {
      patch.year = Math.trunc(Number(input.year));
    }
    if (input.sourceLabel !== undefined && input.sourceLabel.trim()) {
      patch.source_label = input.sourceLabel.trim().slice(0, 64);
    }
    if (input.storagePath !== undefined && input.storagePath.trim()) {
      const validPath = safePdfPath(input.storagePath);
      if (!validPath) throw new HttpError(400, "Storage path must be a valid relative .pdf path.");
      patch.storage_path = validPath;
    }
    if (Object.keys(patch).length > 0) {
      let { error } = await db.from("papers").update(patch).eq("id", id);
      if (error && resolvedSubject) {
        patch.subject_id = resolvedSubject.subjectId;
        const retry = await db.from("papers").update(patch).eq("id", id);
        error = retry.error;
      }
      if (error) throw new HttpError(500, `Failed to update PYQ paper: ${error.message}`);
    }
    return { ok: true };
  }

  return { ok: true };
}

/**
 * Replaces the stored PDF file for an existing PYQ or Revision Sheet in place (also fixes broken links).
 */
export async function replaceStoragePdf(input: {
  id: string;
  itemType: "pyq" | "revision";
  fileBuffer: Buffer;
  fileName?: string;
}): Promise<{ ok: true; message: string }> {
  const id = (input.id || "").trim();
  if (!id) throw new HttpError(400, "Item ID is required.");
  if (!input.fileBuffer || input.fileBuffer.byteLength === 0) {
    throw new HttpError(400, "The uploaded PDF file is empty.");
  }
  if (input.fileBuffer.byteLength > 50 * 1024 * 1024) {
    throw new HttpError(400, "PDF file size must be under 50 MB.");
  }
  if (!input.fileBuffer.subarray(0, 5).toString("utf8").startsWith("%PDF")) {
    throw new HttpError(400, "Only valid PDF files (.pdf) are allowed.");
  }

  if (input.itemType === "pyq") {
    await PyqService.replacePaperPdf(id, input.fileBuffer);
    return { ok: true, message: "Replaced PYQ PDF file in storage." };
  }

  if (!backendSupabaseConfigured) {
    throw new HttpError(503, "Backend database is not configured.");
  }
  const db = getSupabaseAdmin();
  const { data: row } = await db
    .from("revision_sheets")
    .select("id, storage_path, class_level, subject_slug, chapter_slug")
    .eq("id", id)
    .maybeSingle();

  if (!row) {
    throw new HttpError(404, "Revision sheet not found.");
  }

  let targetPath = safePdfPath(row.storage_path);
  if (!targetPath) {
    const cls = Number(row.class_level) === 12 ? 12 : 10;
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    targetPath = `${cls}/${row.subject_slug || "general"}/${row.chapter_slug || "sheet"}-${suffix}.pdf`;
  }

  const { error: uploadErr } = await db.storage
    .from(REVISION_BUCKET_NAME)
    .upload(targetPath, input.fileBuffer, {
      contentType: "application/pdf",
      upsert: true,
    });
  if (uploadErr) {
    throw new HttpError(500, `Failed to upload replacement PDF: ${uploadErr.message}`);
  }

  if (targetPath !== row.storage_path) {
    await db
      .from("revision_sheets")
      .update({ storage_path: targetPath, updated_at: new Date().toISOString() })
      .eq("id", id);
  }
  return { ok: true, message: "Replaced revision sheet PDF file in storage." };
}

/**
 * Registers an orphaned storage file in `PYQS` or `REVISION_SHEETS` as an active DB record.
 */
export async function adoptOrphanStorageFile(input: {
  bucket: string;
  storagePath: string;
  targetType: "pyq" | "revision";
  title: string;
  classLevel: 10 | 12;
  subject: string;
  subjectName?: string;
  year?: number;
  chapterName?: string;
}): Promise<{ ok: true; message: string }> {
  if (!backendSupabaseConfigured) {
    throw new HttpError(503, "Backend database is not configured.");
  }
  const bucket = (input.bucket || "").trim();
  const storagePath = safePdfPath(input.storagePath);
  if (!storagePath) throw new HttpError(400, "A valid PDF storage path is required.");
  if (bucket !== PYQ_BUCKET_NAME && bucket !== REVISION_BUCKET_NAME) {
    throw new HttpError(400, "Unsupported storage bucket.");
  }

  const audit = await getStorageAuditData();
  const orphan = audit.orphanedFiles.find(
    (f) => f.bucket === bucket && f.path === storagePath
  );
  if (!orphan) {
    throw new HttpError(
      404,
      "That file is not in the unused files list. Refresh the storage audit and try again."
    );
  }

  const classLevel: 10 | 12 = Number(input.classLevel) === 12 ? 12 : 10;
  const title = (input.title || orphan.name.replace(/\.pdf$/i, "")).trim();
  if (title.length < 2) throw new HttpError(400, "Please enter a title.");

  if (input.targetType === "pyq") {
    if (bucket !== PYQ_BUCKET_NAME) {
      throw new HttpError(400, `Only files inside ${PYQ_BUCKET_NAME} can be registered as PYQ papers.`);
    }
    const year = Math.trunc(Number(input.year || new Date().getFullYear()));
    await PyqService.uploadPaper({
      title,
      classLevel,
      subjectSlug: input.subject,
      subjectName: input.subjectName,
      year,
      storagePath,
      adoptExistingPath: true,
    });
    return { ok: true, message: `Registered "${title}" as an active PYQ paper.` };
  }

  if (bucket !== REVISION_BUCKET_NAME) {
    throw new HttpError(
      400,
      `Only files inside ${REVISION_BUCKET_NAME} can be registered as revision sheets.`
    );
  }
  const resolved = resolveSubjectForClass(classLevel, input.subject);
  const chapterName = (input.chapterName || title).trim();
  const chapterSlug =
    chapterName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "revision-sheet";

  const db = getSupabaseAdmin();
  const now = new Date().toISOString();
  const { error } = await db.from("revision_sheets").upsert(
    {
      id: randomUUID(),
      title,
      class_level: classLevel,
      subject_id: resolved.subjectId,
      subject_name: resolved.subjectName,
      subject_slug: resolved.subjectSlug,
      chapter_slug: chapterSlug,
      chapter_name: chapterName,
      storage_bucket: REVISION_BUCKET_NAME,
      storage_path: storagePath,
      is_published: true,
      created_at: now,
      updated_at: now,
    },
    { onConflict: "storage_path" }
  );
  if (error) {
    throw new HttpError(500, `Could not register revision sheet: ${error.message}`);
  }
  return { ok: true, message: `Registered "${title}" as an active revision sheet.` };
}

/** Every storage path a database row points at. Throws if it cannot be read: nothing may be deleted on a guess. */
async function referencedStoragePaths(): Promise<Set<string>> {
  const db = getSupabaseAdmin();
  const paths = new Set<string>();
  for (const table of ["papers", "revision_sheets"]) {
    const rows = await fetchAll<{ storage_path: string | null }>((from, to) =>
      db.from(table).select("storage_path").order("id").range(from, to)
    );
    for (const row of rows) paths.add(String(row.storage_path ?? "").replace(/^\/+/, ""));
  }
  return paths;
}

/**
 * Deletes a specific Revision Sheet, PYQ Paper, Mock Test, or Orphaned Storage object,
 * or bulk-purges all orphaned storage files (`action: 'purge_orphans'`).
 */
export async function deleteStorageItemOrPurge(input: {
  action?: string;
  id?: string;
  itemType?: "revision" | "pyq" | "mock" | "orphan";
  bucket?: string;
  storagePath?: string;
}): Promise<{ ok: true; purgedCount?: number; message: string }> {
  if (input.action === "purge_orphans") {
    const audit = await getStorageAuditData();
    if (audit.orphanedFiles.length === 0) {
      return {
        ok: true,
        purgedCount: 0,
        message: "No orphaned storage files to purge.",
      };
    }

    let purged = audit.orphanedFiles;
    if (backendSupabaseConfigured) {
      // The audit is cached and forgives read errors, so check the database again before deleting.
      const referenced = await referencedStoragePaths();
      purged = purged.filter((orphan) => !referenced.has(orphan.path.replace(/^\/+/, "")));
      const byBucket = new Map<string, string[]>();
      for (const orphan of purged) {
        const list = byBucket.get(orphan.bucket) ?? [];
        list.push(orphan.path);
        byBucket.set(orphan.bucket, list);
      }

      for (const [bucket, paths] of byBucket.entries()) {
        await removeStorageFiles(bucket, paths);
      }
    }

    return {
      ok: true,
      purgedCount: purged.length,
      message: `Purged ${purged.length} orphaned storage file(s).`,
    };
  }

  const itemType = input.itemType ?? "revision";
  const id = (input.id || "").trim();

  if (itemType === "orphan") {
    const bucket = (input.bucket || REVISION_BUCKET_NAME).trim();
    const storagePath = (input.storagePath || id.split(":")[1] || "").trim();
    if (!storagePath) {
      throw new HttpError(400, "Storage path is required to delete an orphaned file.");
    }
    const audit = await getStorageAuditData();
    const orphan = audit.orphanedFiles.find(
      (f) => f.bucket === bucket && f.path === storagePath
    );
    if (!orphan) {
      throw new HttpError(
        404,
        "That file is not in the orphan list. Refresh the storage audit and try again."
      );
    }
    if (backendSupabaseConfigured) {
      if ((await referencedStoragePaths()).has(orphan.path.replace(/^\/+/, ""))) {
        throw new HttpError(409, "That file is still in use. Refresh the storage audit.");
      }
      await removeStorageFiles(orphan.bucket, [orphan.path]);
    }
    return { ok: true, message: "Orphaned storage file deleted." };
  }

  if (!id) throw new HttpError(400, "Item ID is required.");

  if (itemType === "mock") {
    await deleteMockTest(id);
    memoryUnpublishedIds.delete(id);
    return { ok: true, message: "Mock test deleted." };
  }

  if (itemType === "revision") {
    await RevisionService.deleteRevisionSheet(id);
    memoryUnpublishedIds.delete(id);
    return { ok: true, message: "Revision sheet and storage object deleted." };
  }

  if (itemType === "pyq") {
    if (!backendSupabaseConfigured) {
      const idx = fallbackPyqs.findIndex((p) => p.id === id);
      if (idx !== -1) fallbackPyqs.splice(idx, 1);
      return { ok: true, message: "PYQ paper deleted." };
    }
    await PyqService.deletePaper(id);
    return { ok: true, message: "PYQ paper and storage object deleted." };
  }

  throw new HttpError(400, "Invalid itemType for storage deletion.");
}

/**
 * Runs a bulk operation (delete, publish, archive, or set_class) across selected audit items.
 */
export async function bulkManipulateStorageItems(input: {
  operation: "delete" | "publish" | "archive" | "set_class";
  items: Array<{
    id: string;
    itemType: "revision" | "pyq" | "mock" | "orphan";
    bucket?: string;
    storagePath?: string;
  }>;
  classLevel?: 10 | 12;
}): Promise<{ ok: true; processed: number; message: string }> {
  const items = Array.isArray(input.items) ? input.items.slice(0, 100) : [];
  if (items.length === 0) {
    throw new HttpError(400, "Select at least one item first.");
  }

  let processed = 0;
  for (const item of items) {
    if (input.operation === "delete") {
      await deleteStorageItemOrPurge({
        id: item.id,
        itemType: item.itemType,
        bucket: item.bucket,
        storagePath: item.storagePath,
      });
      processed += 1;
    } else if (input.operation === "publish" || input.operation === "archive") {
      if (item.itemType === "revision" || item.itemType === "mock") {
        await updateStorageContentItem({
          id: item.id,
          itemType: item.itemType,
          isPublished: input.operation === "publish",
        });
        processed += 1;
      }
    } else if (input.operation === "set_class") {
      if (
        (input.classLevel === 10 || input.classLevel === 12) &&
        (item.itemType === "revision" || item.itemType === "pyq" || item.itemType === "mock")
      ) {
        await updateStorageContentItem({
          id: item.id,
          itemType: item.itemType,
          classLevel: input.classLevel,
        });
        processed += 1;
      }
    }
  }

  const label =
    input.operation === "delete"
      ? `Deleted ${processed} item(s).`
      : input.operation === "publish"
      ? `Published ${processed} item(s).`
      : input.operation === "archive"
      ? `Archived ${processed} item(s).`
      : `Moved ${processed} item(s) to Class ${input.classLevel}.`;

  return { ok: true, processed, message: label };
}

/**
 * Handler for /api/admin/storage (GET, POST, PATCH, PUT, DELETE)
 */
export async function handleAdminStorage(
  req: BackendRequest
): Promise<BackendResponse> {
  try {
    await requireAdminAccess(req);
    const method = req.method.toUpperCase();
    const body = asObject(req.body);

    if (method === "GET") {
      if (req.query?.action === "preview") {
        const bucket = String(req.query?.bucket ?? "").trim();
        const storagePath = safePdfPath(String(req.query?.path ?? ""));
        const wantsDownload = req.query?.download === "1" || req.query?.download === "true";
        if (bucket !== REVISION_BUCKET_NAME && bucket !== PYQ_BUCKET_NAME) {
          throw new HttpError(400, "Unsupported storage bucket.");
        }
        if (!storagePath) {
          throw new HttpError(400, "A valid PDF storage path is required.");
        }

        if (!backendSupabaseConfigured) {
          if (bucket !== REVISION_BUCKET_NAME) {
            throw new HttpError(503, "Backend database is not configured.");
          }
          const localPdf = RevisionService.getLocalUploadedPdfBuffer({ storagePath });
          if (!localPdf) {
            throw new HttpError(404, "Could not find a local PDF for this storage path.");
          }
          const { queryString } = signStreamQuery({ path: storagePath });
          return ok({
            signedUrl: `/api/revision/pdf?${queryString}`,
          });
        }

        const fileName = storagePath.split("/").pop() || "document.pdf";
        const { data, error } = await getSupabaseAdmin()
          .storage.from(bucket)
          .createSignedUrl(
            storagePath,
            3600,
            wantsDownload ? { download: fileName } : undefined
          );
        if (error || !data?.signedUrl) {
          throw new HttpError(404, "Could not create a preview link for this PDF.");
        }
        return ok({ signedUrl: data.signedUrl });
      }

      const rawClass =
        req.query?.class_level ?? req.query?.classLevel ?? req.query?.class;
      const classLevel =
        Number(rawClass) === 10 || Number(rawClass) === 12
          ? (Number(rawClass) as 10 | 12)
          : undefined;

      const data = await getStorageAuditData({ classLevel });
      return ok(data);
    }

    if (method === "POST") {
      const action = String(body.action ?? req.query?.action ?? "").trim().toLowerCase();

      if (action === "adopt_orphan") {
        const targetType =
          String(body.targetType ?? "pyq").trim().toLowerCase() === "revision"
            ? "revision"
            : "pyq";
        let result: { ok: true; message: string };
        try {
          result = await adoptOrphanStorageFile({
            bucket: String(body.bucket ?? ""),
            storagePath: String(body.storagePath ?? body.path ?? ""),
            targetType,
            title: String(body.title ?? ""),
            classLevel: Number(body.classLevel ?? body.class_level) === 12 ? 12 : 10,
            subject: String(body.subject ?? "maths"),
            subjectName:
              typeof body.subjectName === "string" ? body.subjectName : undefined,
            year: body.year !== undefined ? Number(body.year) : undefined,
            chapterName: typeof body.chapterName === "string" ? body.chapterName : undefined,
          });
        } finally {
          serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
        }
        const audit = await getStorageAuditData();
        return ok({ ...result, ...audit }, 201);
      }

      if (action === "bulk") {
        const rawOp = String(body.operation ?? "").trim().toLowerCase();
        if (
          rawOp !== "delete" &&
          rawOp !== "publish" &&
          rawOp !== "archive" &&
          rawOp !== "set_class"
        ) {
          return fail(400, "Unsupported bulk operation.");
        }
        const rawItems = Array.isArray(body.items) ? body.items : [];
        const items = rawItems
          .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
          .map((x) => {
            const t = String(x.itemType ?? "revision").toLowerCase();
            const itemType: "revision" | "pyq" | "mock" | "orphan" =
              t === "pyq" || t === "paper"
                ? "pyq"
                : t === "mock" || t === "test"
                ? "mock"
                : t === "orphan"
                ? "orphan"
                : "revision";
            return {
              id: String(x.id ?? "").trim(),
              itemType,
              bucket: typeof x.bucket === "string" ? x.bucket : undefined,
              storagePath: typeof x.storagePath === "string" ? x.storagePath : undefined,
            };
          })
          .filter((x) => x.id !== "");

        const rawCls = body.classLevel ?? body.class_level;
        const classLevel =
          Number(rawCls) === 10 || Number(rawCls) === 12
            ? (Number(rawCls) as 10 | 12)
            : undefined;

        let result: { ok: true; processed: number; message: string };
        try {
          result = await bulkManipulateStorageItems({
            operation: rawOp,
            items,
            classLevel,
          });
        } finally {
          serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
        }
        const audit = await getStorageAuditData();
        return ok({ ...result, ...audit });
      }

      return fail(400, "Unsupported POST action for storage audit.");
    }

    if (method === "PATCH" || method === "PUT") {
      const id = String(body.id ?? req.query?.id ?? "").trim();
      if (!id) return fail(400, "Item ID is required.");

      const rawType = String(
        body.itemType ?? body.type ?? req.query?.itemType ?? "revision"
      )
        .trim()
        .toLowerCase();
      const itemType: "revision" | "pyq" | "mock" =
        rawType === "pyq" || rawType === "paper"
          ? "pyq"
          : rawType === "mock" || rawType === "test"
          ? "mock"
          : "revision";

      const title =
        typeof body.title === "string" ? body.title.trim() : undefined;
      const rawClass = body.class_level ?? body.classLevel;
      const classLevel =
        Number(rawClass) === 10 || Number(rawClass) === 12
          ? (Number(rawClass) as 10 | 12)
          : undefined;
      const subject =
        typeof body.subject === "string"
          ? body.subject
          : typeof body.subjectId === "string"
          ? body.subjectId
          : undefined;
      const year =
        body.year !== undefined ? Number(body.year) : undefined;
      const chapterName =
        typeof body.chapterName === "string" ? body.chapterName.trim() : undefined;
      const chapterSlug =
        typeof body.chapterSlug === "string" ? body.chapterSlug.trim() : undefined;
      const storagePath =
        typeof body.storagePath === "string" ? body.storagePath.trim() : undefined;
      const sourceLabel =
        typeof body.sourceLabel === "string" ? body.sourceLabel.trim() : undefined;
      const durationMinutes =
        body.durationMinutes !== undefined ? Number(body.durationMinutes) : undefined;
      const rawMockType = typeof body.mockType === "string" ? body.mockType.trim().toLowerCase() : "";
      const mockType: "mock" | "revision" | undefined =
        rawMockType === "mock" || rawMockType === "revision" ? rawMockType : undefined;
      const rawPub =
        body.is_published !== undefined
          ? body.is_published
          : body.isPublished;
      const isPublished =
        rawPub !== undefined ? Boolean(rawPub) : undefined;

      try {
        await updateStorageContentItem({
          id,
          itemType,
          title,
          classLevel,
          subject,
          year,
          chapterName,
          chapterSlug,
          storagePath,
          sourceLabel,
          durationMinutes,
          mockType,
          isPublished,
        });
      } finally {
        serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
      }
      const audit = await getStorageAuditData();
      return ok({ ok: true, ...audit });
    }

    if (method === "DELETE") {
      const action = String(
        req.query?.action ?? body.action ?? ""
      ).trim();
      const id = String(
        req.query?.id ?? body.id ?? ""
      ).trim();
      const rawType = String(
        req.query?.itemType ??
          req.query?.type ??
          body.itemType ??
          body.type ??
          "revision"
      )
        .trim()
        .toLowerCase();
      const itemType: "revision" | "pyq" | "mock" | "orphan" =
        rawType === "pyq" || rawType === "paper"
          ? "pyq"
          : rawType === "mock" || rawType === "test"
          ? "mock"
          : rawType === "orphan"
          ? "orphan"
          : "revision";

      const bucket = String(
        req.query?.bucket ?? body.bucket ?? ""
      ).trim();
      const storagePath = String(
        req.query?.storagePath ?? body.storagePath ?? body.path ?? ""
      ).trim();

      serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
      let res: Awaited<ReturnType<typeof deleteStorageItemOrPurge>>;
      try {
        res = await deleteStorageItemOrPurge({
          action,
          id,
          itemType,
          bucket,
          storagePath,
        });
      } finally {
        serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
      }
      const audit = await getStorageAuditData();
      return ok({ ...res, ...audit });
    }

    return fail(405, "Method not allowed.");
  } catch (err) {
    return toResponse(err);
  }
}
