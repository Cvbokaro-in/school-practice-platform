import "server-only";
import { bearerToken, HttpError, verifyStudentToken } from "../config/supabaseAdmin";
import { validateAttachment } from "../services/aiFiles";
import { SUBJECTS_BY_CLASS } from "../lib/subjects";
import { submitOnce } from "../lib/submitOnce";
import {
  createPracticePyq,
  deletePracticePyq,
  evaluatePracticePyq,
  getPracticePyqForStudent,
  listPracticePyqs,
} from "../services/practicePyqService";
import { requireTeacherOrAdmin } from "./adminDoubts";
import { asObject, fail, ok, okPrivateRead, requireId, requireSignedIn, toResponse, type BackendRequest, type BackendResponse } from "./http";

/** GET /api/practice-pyqs: the list (signed in). POST: staff upload a question PDF and an answer PDF. */
export async function handlePracticePyqs(req: BackendRequest): Promise<BackendResponse> {
  try {
    if (req.method === "GET") {
      await requireSignedIn(req);
      return okPrivateRead({ papers: await listPracticePyqs() });
    }
    if (req.method !== "POST") return fail(405, "Method not allowed.");
    const staff = await requireTeacherOrAdmin(req);
    const body = asObject(req.body);
    const classLevel = Number(body.classLevel);
    const subjectId = typeof body.subjectId === "string" ? body.subjectId : "";
    const year = Number(body.year);
    const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (classLevel !== 10 && classLevel !== 12) return fail(400, "Choose Class 10 or Class 12.");
    if (!SUBJECTS_BY_CLASS[classLevel].some((s) => s.slug === subjectId)) return fail(400, "Choose a subject of that class.");
    if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear() + 1) return fail(400, "Enter a valid year.");
    if (title.length < 3) return fail(400, "Give the paper a title.");
    const paper = await createPracticePyq({
      title,
      classLevel,
      subjectId,
      year,
      question: validateAttachment(body.question),
      answer: validateAttachment(body.answer),
      createdBy: staff.userId ?? "admin",
    });
    return ok({ paper }, 201);
  } catch (err) {
    return toResponse(err);
  }
}

/** GET /api/practice-pyqs/:id: the questions and a PDF link (no answers). DELETE: staff only. */
export async function handlePracticePyqById(req: BackendRequest, id: string): Promise<BackendResponse> {
  try {
    requireId(id, "paper id");
    if (req.method === "DELETE") {
      await requireTeacherOrAdmin(req);
      await deletePracticePyq(id);
      return ok({ ok: true });
    }
    if (req.method !== "GET") return fail(405, "Method not allowed.");
    await requireSignedIn(req);
    return okPrivateRead(await getPracticePyqForStudent(id));
  } catch (err) {
    return toResponse(err);
  }
}

/** POST /api/practice-pyqs/:id/submit with { answers: { "1": "...", "2": "..." } }: marks the whole paper. */
export async function handlePracticePyqSubmit(req: BackendRequest, id: string): Promise<BackendResponse> {
  try {
    if (req.method !== "POST") return fail(405, "Method not allowed.");
    requireId(id, "paper id");
    const token = bearerToken(req.headers["authorization"]);
    if (!token) throw new HttpError(401, "Sign in to hand in a paper.");
    const user = await verifyStudentToken(token);
    const { answers } = asObject(req.body);
    const a = answers && typeof answers === "object" ? (answers as Record<string, unknown>) : {};
    const text: Record<string, string> = {};
    for (const [k, v] of Object.entries(a)) if (typeof v === "string") text[k] = v;
    return ok(await submitOnce(user.userId, id, text, () => evaluatePracticePyq(id, user.userId, text)));
  } catch (err) {
    return toResponse(err);
  }
}
