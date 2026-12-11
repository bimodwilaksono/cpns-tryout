import type { Route } from "./+types/api.results.$attemptId.pdf";
import { getDb } from "~/db";
import { handleApiError } from "~/lib/api-errors.server";
import { errorJson } from "~/lib/http.server";
import { requireApiUser } from "~/lib/session.server";
import { generateResultPdfBuffer } from "~/services/pdf.server";
import { getResultSummary } from "~/services/results.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const { user } = await requireApiUser(request);
    const attemptId = params.attemptId;
    if (!attemptId) {
      return errorJson(404, "NOT_FOUND", "Hasil tryout tidak ditemukan.");
    }

    const summary = await getResultSummary(getDb(), {
      userId: user.id,
      attemptId,
    });
    if (!summary) {
      return errorJson(404, "NOT_FOUND", "Hasil tryout tidak ditemukan.");
    }

    const pdfBuffer = await generateResultPdfBuffer(summary);
    const safeFilename = `hasil-tryout-${summary.shortId.toLowerCase()}.pdf`;

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
