import { NextResponse } from "next/server";
import {
  getStorageAuditData,
  handleAdminStorage,
  replaceStoragePdf,
} from "@/functions/adminStorage";
import { requireAdminAccess } from "@/functions/adminUsers";
import { PyqService } from "@/services/pyqService";
import { RevisionService } from "@/services/revisionService";
import { serverCache } from "@/lib/serverCache";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guard("read", async (req: Request) => {
  return toNextResponse(await handleAdminStorage(await toBackendRequest(req)), req);
});

export const POST = guard(
  "write",
  async (req: Request) => {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      try {
        const headers: Record<string, string> = {};
        req.headers.forEach((v, k) => {
          headers[k.toLowerCase()] = v;
        });
        await requireAdminAccess({ method: req.method, headers });

        const formData = await req.formData();
        const action = String(formData.get("action") || "").trim().toLowerCase();
        const itemType = String(formData.get("itemType") || "").trim().toLowerCase();
        const file = formData.get("file");

        let fileBuffer: Buffer | undefined;
        let fileName: string | undefined;
        if (file && typeof (file as Blob).arrayBuffer === "function") {
          const arrayBuf = await (file as Blob).arrayBuffer();
          fileBuffer = Buffer.from(arrayBuf);
          fileName = (file as File).name || "document.pdf";
        }

        if (action === "replace_pdf") {
          const id = String(formData.get("id") || "").trim();
          const targetType = itemType === "pyq" || itemType === "paper" ? "pyq" : "revision";
          if (!fileBuffer) {
            return NextResponse.json(
              { error: "Please select a PDF file to replace the existing file." },
              { status: 400, headers: { "Cache-Control": "no-store" } }
            );
          }
          const result = await replaceStoragePdf({
            id,
            itemType: targetType,
            fileBuffer,
            fileName,
          });
          serverCache.invalidateByTags("storage", "revision", "pyqs", "mocks");
          const audit = await getStorageAuditData();
          return NextResponse.json(
            { ok: true, message: result.message, ...audit },
            { status: 200, headers: { "Cache-Control": "no-store" } }
          );
        }

        if (action === "upload_pyq" || itemType === "pyq" || itemType === "paper") {
          const title = String(formData.get("title") || "");
          const classLevel =
            Number(formData.get("classLevel") || formData.get("class_level") || 10) === 12
              ? 12
              : 10;
          const subjectSlug = String(
            formData.get("subjectSlug") || formData.get("subject") || ""
          );
          const subjectName = String(formData.get("subjectName") || "");
          const year = Number(formData.get("year") || new Date().getFullYear());
          const sourceLabel = String(formData.get("sourceLabel") || "");

          const paper = await PyqService.uploadPaper({
            title,
            classLevel,
            subjectSlug: subjectSlug || undefined,
            subjectName: subjectName || undefined,
            year,
            fileName,
            fileBuffer,
            sourceLabel: sourceLabel || undefined,
          });
          serverCache.invalidateByTags("storage", "pyqs");
          const audit = await getStorageAuditData();
          return NextResponse.json(
            { ok: true, paper, message: `Added PYQ "${paper.title}".`, ...audit },
            { status: 201, headers: { "Cache-Control": "no-store" } }
          );
        }

        if (action === "upload_revision" || itemType === "revision") {
          const title = String(formData.get("title") || "");
          const classLevel =
            Number(formData.get("classLevel") || formData.get("class_level") || 10) === 12
              ? 12
              : 10;
          const subjectId = String(formData.get("subjectId") || "");
          const subjectName = String(formData.get("subjectName") || "");
          const subjectSlug = String(formData.get("subjectSlug") || "");
          const chapterSlug = String(formData.get("chapterSlug") || "");
          const chapterName = String(formData.get("chapterName") || "");

          const sheet = await RevisionService.uploadRevisionSheet({
            title,
            classLevel,
            subjectId,
            subjectName: subjectName || undefined,
            subjectSlug: subjectSlug || undefined,
            chapterSlug,
            chapterName: chapterName || undefined,
            fileName,
            fileBuffer,
            uploadedBy: "admin-key",
          });
          serverCache.invalidateByTags("storage", "revision");
          const audit = await getStorageAuditData();
          return NextResponse.json(
            { ok: true, sheet, message: `Added revision sheet "${sheet.title}".`, ...audit },
            { status: 201, headers: { "Cache-Control": "no-store" } }
          );
        }

        return NextResponse.json(
          { error: "Unsupported upload action." },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      } catch (err: any) {
        const status = typeof err?.status === "number" ? err.status : 500;
        return NextResponse.json(
          { error: err?.message || "Could not process storage upload." },
          { status, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    return toNextResponse(await handleAdminStorage(await toBackendRequest(req)), req);
  },
  { maxBytes: 52 * 1024 * 1024, tooBig: "PDF file size must be under 50 MB." }
);

export const PATCH = guard("write", async (req: Request) => {
  return toNextResponse(await handleAdminStorage(await toBackendRequest(req)), req);
});

export const PUT = guard("write", async (req: Request) => {
  return toNextResponse(await handleAdminStorage(await toBackendRequest(req)), req);
});

export const DELETE = guard("write", async (req: Request) => {
  return toNextResponse(await handleAdminStorage(await toBackendRequest(req)), req);
});
