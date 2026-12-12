import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createLogger } from "~/lib/logger.server";

const log = createLogger("s3");

let dotEnvLoaded = false;

/**
 * Loads key=value pairs from `.env` outside test runs without overwriting
 * variables already present in `process.env`.
 */
export function loadDotEnvIfNeeded(): void {
  if (
    dotEnvLoaded ||
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true"
  ) {
    return;
  }
  dotEnvLoaded = true;

  const candidates = [
    path.resolve(".env"),
    path.resolve("web-app/.env"),
  ];
  const envPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!envPath) return;

  const raw = fs.readFileSync(envPath, "utf8");
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const line = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (key in process.env) continue;

    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export function getS3Config(
  env: Record<string, string | undefined> = process.env
): S3Config | null {
  if (env === process.env) {
    loadDotEnvIfNeeded();
  }
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, "");
  const bucket = env.S3_BUCKET?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    endpoint,
    region: env.S3_REGION?.trim() || "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: env.S3_FORCE_PATH_STYLE?.trim().toLowerCase() !== "false",
  };
}

export function isS3Configured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getS3Config(env) !== null;
}

function encodeS3Path(rawKey: string): string {
  return rawKey
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function buildS3ObjectUrl(config: S3Config, key: string): URL {
  const base = new URL(config.endpoint);
  const encodedKey = encodeS3Path(key);
  const basePath = base.pathname.replace(/\/+$/, "");

  if (config.forcePathStyle) {
    base.pathname = `${basePath}/${encodeURIComponent(config.bucket)}/${encodedKey}`;
  } else {
    base.hostname = `${config.bucket}.${base.hostname}`;
    base.pathname = `${basePath}/${encodedKey}`;
  }

  return base;
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

export function signAwsV4Request(params: {
  method: "GET" | "PUT";
  url: URL;
  config: S3Config;
  body?: Uint8Array | string;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body ?? "");

  const headersToSign: Record<string, string> = {
    host: params.url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (params.contentType) {
    headersToSign["content-type"] = params.contentType;
  }

  const sortedHeaderNames = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderNames
    .map((k) => `${k}:${headersToSign[k].trim()}\n`)
    .join("");
  const signedHeaders = sortedHeaderNames.join(";");

  const canonicalQuery = Array.from(params.url.searchParams.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalRequest = [
    params.method,
    params.url.pathname || "/",
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  return {
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
    ...(params.contentType ? { "content-type": params.contentType } : {}),
    authorization: `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

const DEFAULT_S3_TIMEOUT_MS = 30_000;

export async function putS3Object(params: {
  key: string;
  body: Uint8Array | string;
  contentType: string;
  config?: S3Config | null;
  timeoutMs?: number;
}): Promise<{ key: string; url: string }> {
  const config = params.config ?? getS3Config();
  if (!config) {
    throw new Error("S3 storage is not configured (missing S3_ENDPOINT/S3_BUCKET/credentials).");
  }

  const url = buildS3ObjectUrl(config, params.key);
  const headers = signAwsV4Request({
    method: "PUT",
    url,
    config,
    body: params.body,
    contentType: params.contentType,
  });

  const payload =
    typeof params.body === "string"
      ? params.body
      : Buffer.from(params.body);

  const res = await fetch(url.toString(), {
    method: "PUT",
    headers,
    body: payload,
    signal: AbortSignal.timeout(params.timeoutMs ?? DEFAULT_S3_TIMEOUT_MS),
  });

  if (!res.ok) {
    // Log the object coordinates and status only — never the credentials that
    // signed the request, the Authorization header, or the response body.
    log.error("s3.put_failed", {
      bucket: config.bucket,
      key: params.key,
      status: res.status,
    });
    // The upstream body is never embedded in the message: it is echoed back to
    // callers and would leak endpoint detail into responses and logs.
    await res.text().catch(() => "");
    throw new Error(`S3 PUT failed with status ${res.status}`);
  }

  return { key: params.key, url: url.toString() };
}

export async function getS3Object(params: {
  key: string;
  config?: S3Config | null;
  timeoutMs?: number;
}): Promise<{ bytes: Uint8Array; contentType: string | null } | null> {
  const config = params.config ?? getS3Config();
  if (!config) return null;

  const url = buildS3ObjectUrl(config, params.key);
  const headers = signAwsV4Request({
    method: "GET",
    url,
    config,
  });

  const res = await fetch(url.toString(), {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(params.timeoutMs ?? DEFAULT_S3_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    log.error("s3.get_failed", {
      bucket: config.bucket,
      key: params.key,
      status: res.status,
    });
    // Never embed the upstream body in the thrown message (see putS3Object).
    await res.text().catch(() => "");
    throw new Error(`S3 GET failed with status ${res.status}`);
  }

  const buf = new Uint8Array(await res.arrayBuffer());
  return {
    bytes: buf,
    contentType: res.headers.get("content-type"),
  };
}
