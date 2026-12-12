import { z } from "zod";
import type { Route } from "./+types/api.guest.pdf";
import { getDb } from "~/db";
import { handleApiError, parseJsonBody } from "~/lib/api-errors.server";
import { gradeGuestAttempt, isGuestRequest } from "~/lib/guest.server";
import { assertSameOrigin, errorJson } from "~/lib/http.server";
import { createLogger } from "~/lib/logger.server";
import { generateResultPdfBuffer } from "~/services/pdf.server";

const log = createLogger("guest");

const guestPdfSchema = z.object({
  guestToken: z.string().min(10).max(8000),
  reason: z.enum(["MANUAL", "TIME_EXPIRED"]).default("MANUAL"),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        selectedOptionKey: z.enum(["A", "B", "C", "D", "E"]).nullable(),
        isFlagged: z.boolean().optional(),
      })
    )
    .max(50),
});

export async function action({ request }: Route.ActionArgs) {
  try {
    if (request.method.toUpperCase() !== "POST") {
      return errorJson(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan.");
    }
    assertSameOrigin(request);
    if (!isGuestRequest(request)) {
      return errorJson(
        401,
        "GUEST_SESSION_REQUIRED",
        "Sesi Mode Tamu tidak aktif."
      );
    }

    const rawBody = await parseJsonBody(request);
    const parsed = guestPdfSchema.parse(rawBody);
    const { summary } = await gradeGuestAttempt(getDb(), parsed);
    const pdfBuffer = await generateResultPdfBuffer(summary);

    log.info("guest.pdf_generated", {
      packageKey: summary.packageKey,
      bytes: pdfBuffer.length,
    });

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="hasil-pratinjau-tamu.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
