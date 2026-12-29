import { NextResponse } from "next/server";
import { handlePapers, requireTeacherOrAdminForPyq } from "@/functions/pyqs";
import { PyqService } from "@/services/pyqService";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guard("read", async (req: Request) => {
  return toNextResponse(await handlePapers(await toBackendRequest(req)), req);
});

export const POST = guard("write", async (req: Request) => {
  const contentType = req.headers.get("content-type") || "";

  // Support multipart/form-data PDF uploads directly after verifying teacher/admin access
  if (contentType.includes("multipart/form-data")) {
    try {
      const headers: Record<string, string> = {};
      req.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      await requireTeacherOrAdminForPyq({
        method: req.method,
        headers,
      });

      const formData = await req.formData();
      const file = formData.get("file");
      const title = String(formData.get("title") || "");
      const classLevel = Number(formData.get("classLevel") || formData.get("class_level") || 10) === 12 ? 12 : 10;
      const subjectSlug = String(formData.get("subjectSlug") || formData.get("subject") || "");
      const subjectId = String(formData.get("subjectId") || "");
      const subjectName = String(formData.get("subjectName") || "");
      const year = Number(formData.get("year") || new Date().getFullYear());
      const sourceLabel = String(formData.get("sourceLabel") || "");

      let fileBuffer: Buffer | undefined;
      let fileName: string | undefined;

      if (file && typeof (file as Blob).arrayBuffer === "function") {
        const arrayBuf = await (file as Blob).arrayBuffer();
        fileBuffer = Buffer.from(arrayBuf);
        fileName = (file as File).name || "pyq-paper.pdf";
      }

      const paper = await PyqService.uploadPaper({
        title,
        classLevel,
        subjectSlug: subjectSlug || undefined,
        subjectId: subjectId || undefined,
        subjectName: subjectName || undefined,
        year,
        fileName,
        fileBuffer,
        sourceLabel: sourceLabel || undefined,
      });

      const { storagePath: _hidden, ...publicPaper } = paper;
      return NextResponse.json(
        { paper: publicPaper },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      );
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 500;
      return NextResponse.json(
        { error: err?.message || "Could not upload PYQ paper." },
        { status, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  return toNextResponse(await handlePapers(await toBackendRequest(req)), req);
}, { maxBytes: 52 * 1024 * 1024, tooBig: "PDF file size must be under 50 MB." });

export const DELETE = guard("write", async (req: Request) => {
  return toNextResponse(await handlePapers(await toBackendRequest(req)), req);
});
