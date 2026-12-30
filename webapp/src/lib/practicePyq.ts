import { apiCall } from "./apiAuth";
import { openScanFile, packScanFiles } from "./scanFiles";

// by extension: Windows often reports no type, or the wrong one, for .txt and .docx
const MIME: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
export const PAPER_ACCEPT = Object.keys(MIME).map((e) => `.${e}`).join(",");
export const paperMime = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""];

export type PracticePaper = { id: string; title: string; classLevel: 10 | 12; subject: string; subjectSlug: string; year: number; questionCount: number };
export type PracticeDetail = {
  id: string; title: string; classLevel: 10 | 12; subject: string; year: number; questionUrl: string;
  questions: { number: string; text: string; marks: number }[];
};
export type PracticeResult = {
  score: number; total: number;
  results: { number: string; marks: number; awarded: number; feedback: string; recommendation: string }[];
};

const AI_WAIT = 150_000;

export async function fetchPracticePapers(): Promise<PracticePaper[]> {
  const res = await apiCall<{ papers: PracticePaper[] }>("/api/practice-pyqs", undefined, { forceNetwork: true });
  // null is a server error or timeout with nothing cached, not an empty list.
  if (!res) throw new Error("Could not load the papers. Check your connection and try again.");
  return res.papers ?? [];
}

export async function fetchPracticeDetail(id: string): Promise<PracticeDetail> {
  const paper = await apiCall<PracticeDetail>(`/api/practice-pyqs/${id}`, undefined, { forceNetwork: true });
  if (!paper) throw new Error("Could not open this paper. Check your connection and try again.");
  return paper;
}

export const submitPractice = (id: string, answers: Record<string, string>) =>
  apiCall<PracticeResult>(`/api/practice-pyqs/${id}/submit`, undefined, { method: "POST", body: { answers }, timeoutMs: AI_WAIT });

export const deletePractice = (id: string) => apiCall(`/api/practice-pyqs/${id}`, undefined, { method: "DELETE" });

const toBase64 = async (file: File): Promise<{ mimeType: string; data: string }> => {
  const mimeType = paperMime(file.name) ?? file.type;
  // photos are turned upright and shrunk to fit, the same way as scanned pages
  if (mimeType.startsWith("image/")) return (await packScanFiles([await openScanFile(new File([file], file.name, { type: mimeType }))]))[0];
  return new Promise<{ mimeType: string; data: string }>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ mimeType, data: String(r.result).split(",")[1] ?? "" });
    r.onerror = () => reject(new Error("Could not read the file."));
    r.readAsDataURL(file);
  });
};

export async function uploadPractice(p: { title: string; classLevel: 10 | 12; subjectId: string; year: number; question: File; answer: File }) {
  const { question, answer, ...rest } = p;
  return apiCall<{ paper: PracticePaper }>("/api/practice-pyqs", undefined, {
    method: "POST",
    body: { ...rest, question: await toBase64(question), answer: await toBase64(answer) },
    timeoutMs: AI_WAIT,
  });
}

/*
 * Unsaved answers live in a cookie so a refresh or a closed tab loses nothing. A cookie holds about 4 KB, so the draft is split
 * over a few cookies. The path keeps them off every API request. shortcut: three chunks (~9 KB) is the cap; saveDraft returns false
 * past that, so the page can warn instead of silently losing the end.
 */
const CHUNK = 3000;
const CHUNKS = 3;
const name = (id: string, i: number) => `pp_${id.slice(0, 8)}_${i}`;
const attrs = "; path=/student/pyqs/practice; SameSite=Lax";

export function saveDraft(id: string, answers: Record<string, string>): boolean {
  const json = encodeURIComponent(JSON.stringify(answers));
  for (let i = 0; i < CHUNKS; i++) {
    const part = json.slice(i * CHUNK, (i + 1) * CHUNK);
    document.cookie = `${name(id, i)}=${part}${attrs}; max-age=${part ? 7 * 86400 : 0}`;
  }
  return json.length <= CHUNK * CHUNKS;
}

export function loadDraft(id: string): Record<string, string> {
  const jar = new Map(document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
  const json = Array.from({ length: CHUNKS }, (_, i) => jar.get(name(id, i)) ?? "").join("");
  try {
    return json ? JSON.parse(decodeURIComponent(json)) : {};
  } catch {
    return {};
  }
}

export const clearDraft = (id: string) => saveDraft(id, {});
