import { ZodError } from "zod";
import { errorJson } from "~/lib/http.server";
import { ServiceError } from "~/services/errors.server";
import { ResultsServiceError } from "~/services/results.server";

export function handleApiError(err: unknown): Response {
  if (err instanceof Response) {
    return err;
  }
  if (err instanceof ServiceError) {
    return errorJson(err.status, err.code, err.message, err.details);
  }
  if (err instanceof ResultsServiceError) {
    return errorJson(err.status, err.code, err.message);
  }
  if (err instanceof ZodError) {
    return errorJson(400, "INVALID_REQUEST", "Input tidak valid.", {
      issues: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  if (err instanceof SyntaxError) {
    return errorJson(400, "INVALID_REQUEST", "Body JSON tidak valid.");
  }

  console.error("Unhandled API error:", err);
  return errorJson(500, "INTERNAL_ERROR", "Terjadi kesalahan pada server.");
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw errorJson(
      400,
      "INVALID_REQUEST",
      "Content-Type harus application/json."
    );
  }
  return request.json();
}

export function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("Idempotency-Key")?.trim();
  if (!key || key.length > 128) {
    throw errorJson(
      400,
      "INVALID_REQUEST",
      "Header Idempotency-Key wajib diisi (maksimal 128 karakter)."
    );
  }
  return key;
}
