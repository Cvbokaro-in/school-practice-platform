import "server-only";
import { recordStudyActivity } from "../services/activityService";
import { hasAdminSession } from "../config/adminKey";
import {
  bearerToken,
  HttpError,
  supabaseIsConfigured,
  verifyStudentToken,
} from "../config/supabaseAdmin";
import { listPapers, PyqService } from "../services/pyqService";
import {
  asObject,
  fail,
  ok,
  okPrivateRead,
  requireId,
  requireSignedIn,
  toResponse,
  type BackendRequest,
  type BackendResponse,
} from "./http";

export async function requireTeacherOrAdminForPyq(req: BackendRequest): Promise<{ userId: string; role: "teacher" | "admin" }> {
  if (hasAdminSession(req.headers["cookie"])) {
    return { userId: "admin-key", role: "admin" };
  }
  const token = bearerToken(req.headers["authorization"]);
  if (token && supabaseIsConfigured) {
    const user = await verifyStudentToken(token);
    if (user.role !== "teacher" && user.role !== "admin") {
      throw new HttpError(403, "Only teachers and admins can upload or manage PYQ papers.");
    }
    return { userId: user.userId, role: user.role };
  }
  if (!supabaseIsConfigured) {
    throw new HttpError(503, "Backend database is not configured.");
  }
  throw new HttpError(401, "Sign in as a teacher or admin to upload or manage PYQ papers.");
}

/**
 * GET / POST / DELETE /api/pyqs
 * GET lists papers (storage keys stay server-side; open a paper by id).
 * POST uploads a new PYQ PDF into the PYQS bucket (teachers & admins).
 * DELETE removes a PYQ paper and its PDF object (teachers & admins).
 */
export async function handlePapers(req: BackendRequest): Promise<BackendResponse> {
  try {
    if (req.method === "GET") {
      await requireSignedIn(req);
      const papers = (await listPapers()).map(({ storagePath: _hidden, ...paper }) => paper);
      return okPrivateRead({ papers });
    }

    if (req.method === "POST") {
      await requireTeacherOrAdminForPyq(req);
      const body = asObject(req.body);
      const paper = await PyqService.uploadPaper({
        title: typeof body.title === "string" ? body.title : undefined,
        classLevel: Number(body.classLevel ?? body.class_level) === 12 ? 12 : 10,
        subjectSlug: typeof body.subjectSlug === "string" ? body.subjectSlug : undefined,
        subjectId: typeof body.subjectId === "string" ? body.subjectId : undefined,
        subjectName: typeof body.subjectName === "string" ? body.subjectName : undefined,
        year: Number(body.year),
        fileName: typeof body.fileName === "string" ? body.fileName : undefined,
        fileBase64: typeof body.fileBase64 === "string" ? body.fileBase64 : undefined,
        storagePath: typeof body.storagePath === "string" ? body.storagePath : undefined,
        sourceLabel: typeof body.sourceLabel === "string" ? body.sourceLabel : undefined,
      });
      const { storagePath: _hidden, ...publicPaper } = paper;
      return ok({ paper: publicPaper }, 201);
    }

    if (req.method === "DELETE") {
      await requireTeacherOrAdminForPyq(req);
      const body = asObject(req.body);
      const id = String(req.query?.id || body.id || "").trim();
      if (!id) return fail(400, "PYQ paper ID is required.");
      await PyqService.deletePaper(id);
      return ok({ ok: true });
    }

    return fail(405, "Method not allowed.");
  } catch (err) {
    return toResponse(err);
  }
}

/** POST /api/pyqs/view with { paperId }: a short-lived link to open one paper. Needs a signed-in user. */
export async function handlePaperView(req: BackendRequest): Promise<BackendResponse> {
  try {
    if (req.method !== "POST") return fail(405, "Method not allowed.");
    const token = bearerToken(req.headers["authorization"]);
    if (!token) throw new HttpError(401, "Sign in to open papers.");
    const { paperId } = asObject(req.body);
    const id = requireId(paperId, "paper id");
    const signed = await PyqService.getSignedPaperUrl(token, id);
    const viewer = await verifyStudentToken(token);
    await recordStudyActivity(viewer.userId, "paper", id);
    return ok(signed);
  } catch (err) {
    return toResponse(err);
  }
}
