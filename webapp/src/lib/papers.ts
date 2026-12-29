import { getAccessToken, SAVE_UNCONFIRMED } from "./apiAuth";
import { getCached, invalidateClientCache, setCached, swrFetch } from "./clientCache";

export type Paper = {
  id: string;
  title: string;
  classLevel: 10 | 12;
  subject: string;
  subjectSlug: string;
  year: number;
  sourceLabel?: string;
  createdAt?: string;
  /** Not sent by /api/pyqs any more; open a paper through /api/pyqs/view with its id. */
  storagePath?: string;
};

export type UploadPaperPayload = {
  title?: string;
  classLevel: 10 | 12;
  subjectSlug: string;
  subjectName?: string;
  year: number;
  file: File;
};

const PAPERS_CACHE_KEY = "pyqs:list";

/**
 * Synchronously returns cached papers so the Previous-year papers page renders immediately
 * when revisited within 2-3+ minutes.
 */
export function getCachedPapers(): Paper[] | null {
  return getCached<Paper[]>(PAPERS_CACHE_KEY);
}

/**
 * Returns cached papers immediately (if available) and syncs with `/api/pyqs` in the background.
 * When `onUpdate` is provided, it is called as soon as the server sync completes with updated papers.
 */
export async function fetchPapers(
  onUpdate?: (papers: Paper[]) => void,
  options?: { forceNetwork?: boolean }
): Promise<Paper[]> {
  if (options?.forceNetwork) {
    invalidateClientCache("pyqs:");
  }
  return swrFetch<Paper[]>(
    PAPERS_CACHE_KEY,
    async () => {
      const token = await getAccessToken();
      const res = await fetch("/api/pyqs", {
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Could not load the papers. Please try again.");
      const data = (await res.json()) as { papers: Paper[] };
      return Array.isArray(data.papers) ? data.papers : [];
    },
    {
      ttlMs: 3 * 60 * 1000,
      forceNetwork: options?.forceNetwork,
      onUpdate,
    }
  );
}

/**
 * Uploads a PYQ PDF to the `PYQS` bucket via `POST /api/pyqs` using `multipart/form-data`.
 */
export async function uploadPaper(payload: UploadPaperPayload): Promise<Paper> {
  const { file, title, classLevel, subjectSlug, subjectName, year } = payload;

  if (!file) {
    throw new Error("Please choose a PDF file to upload.");
  }
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    throw new Error("Only PDF files (.pdf) can be uploaded as PYQ papers.");
  }

  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const formData = new FormData();
  formData.append("file", file);
  if (title?.trim()) formData.append("title", title.trim());
  formData.append("classLevel", String(classLevel));
  formData.append("subjectSlug", subjectSlug);
  if (subjectName?.trim()) formData.append("subjectName", subjectName.trim());
  formData.append("year", String(year));

  let res: Response;
  try {
    res = await fetch("/api/pyqs", {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: formData,
    });
  } catch {
    throw new Error(`The PYQ paper was not uploaded. ${SAVE_UNCONFIRMED}`);
  }

  const json = (await res.json().catch(() => ({}))) as {
    paper?: Paper;
    error?: string;
  };
  if (res.status === 413) {
    throw new Error(json.error || "That PDF is too big for the server. Try a smaller file.");
  }
  if (!res.ok || !json.paper) {
    throw new Error(
      res.status < 500 && json.error
        ? json.error
        : `The PYQ paper was not uploaded. ${SAVE_UNCONFIRMED}`
    );
  }

  invalidateClientCache("pyqs:");
  invalidateClientCache("admin:storage:");
  return json.paper;
}

/**
 * Deletes a PYQ paper (and its PDF object in the `PYQS` bucket) via `DELETE /api/pyqs`.
 */
export async function deletePaper(id: string): Promise<void> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`/api/pyqs?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers,
    });
  } catch {
    throw new Error(`The PYQ paper was not deleted. ${SAVE_UNCONFIRMED}`);
  }

  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      res.status < 500 && json.error
        ? json.error
        : `The PYQ paper was not deleted. ${SAVE_UNCONFIRMED}`
    );
  }

  invalidateClientCache("pyqs:");
  invalidateClientCache("admin:storage:");
}

/**
 * Reads or caches a signed PYQ PDF URL (cached for 5 minutes since signed links last 10 minutes).
 */
export function getCachedSignedPaper(paperId: string): { title: string; signedUrl: string } | null {
  return getCached<{ title: string; signedUrl: string }>(`pyqs:signed:${paperId}`);
}

export function setCachedSignedPaper(paperId: string, data: { title: string; signedUrl: string }) {
  setCached(`pyqs:signed:${paperId}`, data, {
    ttlMs: 5 * 60 * 1000,
    staleTtlMs: 3 * 60 * 1000,
  });
}
