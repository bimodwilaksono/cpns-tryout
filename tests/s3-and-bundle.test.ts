import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// Type-only imports are erased at runtime, so they are safe before the env vars
// below are applied to the dynamically imported application modules.
import type { LogEntry } from "../app/lib/logger.server";
import type { SkdPackage } from "../app/lib/package-schema";
import type { S3Config } from "../app/lib/s3.server";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

// Configure the environment BEFORE the application modules are imported: the
// `app/db` singleton and `auth` bind their pool at import time.
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_URL = process.env.BETTER_AUTH_URL ?? "http://localhost:5173";

const { createDb, getDb, closeDb } = await import("../app/db");
const { asset, packageItem, packageVersion, questionOption, questionVersion } =
  await import("../app/db/schema");
const { loader: assetLoader } = await import("../app/routes/api.assets.$assetId");
const {
  exportPackageBundle,
  importPackageBundle,
  listAllPackageVersions,
  setPackageVersionStatus,
} = await import("../app/services/package-admin.server");
const { ServiceError } = await import("../app/services/errors.server");
const { ImageAssetRefSchema, validatePackageData } = await import(
  "../app/lib/package-schema"
);
const {
  buildS3ObjectUrl,
  getS3Config,
  getS3Object,
  isS3Configured,
  putS3Object,
  signAwsV4Request,
} = await import("../app/lib/s3.server");
const { createGuestCookieHeader } = await import("../app/lib/guest.server");
const { setLogSink } = await import("../app/lib/logger.server");
const { publishPackage } = await import("../scripts/publish-package");
const { seedRules2026 } = await import("../scripts/seed-rules-2026");

type AppDatabase = Awaited<ReturnType<typeof createDb>>["db"];

const ORIGIN = "http://localhost:5173";
const runId = crypto.randomUUID().slice(0, 8);

const S3_BUCKET = `tryout-assets-${runId}`;
const S3_ACCESS_KEY = "rustfs-test-access-key";
const S3_SECRET_KEY = "rustfs-test-secret-key";

const S3_ENV_KEYS = [
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_FORCE_PATH_STYLE",
] as const;

function sha256Hex(data: string | Uint8Array): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function makeLoaderArgs(
  url: string,
  headers?: HeadersInit,
  params: Record<string, string> = {}
) {
  return {
    request: new Request(url, { method: "GET", headers }),
    params,
    context: {},
    unstable_pattern: "",
  } as never;
}

function svgFigure(label: string, color: string): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">',
    '  <rect width="320" height="200" fill="#FFFFFF"/>',
    `  <circle cx="160" cy="100" r="60" fill="${color}"/>`,
    `  <text x="160" y="106" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#1C2B26">${label}</text>`,
    "</svg>",
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Mock RustFS (path-style S3) server                                  */
/* ------------------------------------------------------------------ */

interface CapturedRequest {
  method: string;
  pathname: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

interface MockRustFs {
  url: string;
  config: S3Config;
  requests: CapturedRequest[];
  objects: Map<string, { body: Buffer; contentType: string }>;
  close: () => Promise<void>;
}

async function startMockRustFs(): Promise<MockRustFs> {
  const requests: CapturedRequest[] = [];
  const objects = new Map<string, { body: Buffer; contentType: string }>();

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      requests.push({
        method: req.method ?? "",
        pathname: url.pathname,
        headers: req.headers,
        body,
      });

      const key = decodeURIComponent(url.pathname).replace(
        new RegExp(`^/${S3_BUCKET}/`),
        ""
      );

      if (req.method === "PUT") {
        const auth = req.headers.authorization ?? "";
        if (!auth.startsWith("AWS4-HMAC-SHA256 ")) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }
        objects.set(key, {
          body,
          contentType: String(req.headers["content-type"] ?? "application/octet-stream"),
        });
        res.statusCode = 200;
        res.setHeader("ETag", `"${sha256Hex(body)}"`);
        res.end();
        return;
      }

      if (req.method === "GET") {
        const object = objects.get(key);
        if (!object) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/xml");
          res.end('<?xml version="1.0"?><Error><Code>NoSuchKey</Code></Error>');
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", object.contentType);
        res.end(object.body);
        return;
      }

      res.statusCode = 405;
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    config: {
      endpoint: `http://127.0.0.1:${port}`,
      region: "us-east-1",
      bucket: S3_BUCKET,
      accessKeyId: S3_ACCESS_KEY,
      secretAccessKey: S3_SECRET_KEY,
      forcePathStyle: true,
    },
    requests,
    objects,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

/**
 * Independent SigV4 verification: rebuilds the canonical request /
 * string-to-sign from the AWS specification instead of reusing the
 * implementation's internals.
 */
function expectedAuthorization(params: {
  method: "GET" | "PUT";
  url: URL;
  config: S3Config;
  body?: Uint8Array | string;
  contentType?: string;
  headers: Record<string, string>;
}): string {
  const amzDate = params.headers["x-amz-date"];
  const payloadHash = sha256Hex(params.body ?? "");
  const dateStamp = amzDate.slice(0, 8);

  // `host` is always signed by SigV4 but supplied implicitly by fetch.
  const signed: Record<string, string> = {
    ...params.headers,
    host: params.url.host,
  };
  const headerNames = Object.keys(signed)
    .map((name) => name.toLowerCase())
    .filter((name) => name !== "authorization")
    .sort();
  const canonicalHeaders = headerNames
    .map((name) => `${name}:${String(signed[name]).trim()}\n`)
    .join("");
  const signedHeaders = headerNames.join(";");

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${params.config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const hmac = (key: crypto.BinaryLike, data: string) =>
    crypto.createHmac("sha256", key).update(data, "utf8").digest();
  const kDate = hmac(`AWS4${params.config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, params.config.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  return `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

/* ------------------------------------------------------------------ */
/* Self-contained bundle fixture                                       */
/* ------------------------------------------------------------------ */

interface BundleFixture {
  bundle: SkdPackage;
  stemSvg: string;
  explanationSvg: string;
  stemImagePath: string;
  explanationImagePath: string;
}

/** Minimal shape of the bundle JSON archived in RustFS. */
interface StoredBundleShape {
  package: { packageId: string; version: string };
  questions: Array<{
    section: string;
    stemImages: Array<{ svgContent?: string }>;
  }>;
}

function buildSelfContainedBundle(opts: {
  packageKey: string;
  status?: "draft" | "published";
  eligibilityStatus?: "cleared_original" | "internal_dev_only";
  withImages?: boolean;
}): BundleFixture {
  const packageKey = opts.packageKey;
  const status = opts.status ?? "published";
  const eligibilityStatus = opts.eligibilityStatus ?? "cleared_original";
  const withImages = opts.withImages ?? true;

  const stemSvg = svgFigure(`${packageKey}-stem`, "#1C2B26");
  const explanationSvg = svgFigure(`${packageKey}-expl`, "#B45309");
  const stemImagePath = `content/packages/${packageKey}/assets/fig-stem.svg`;
  const explanationImagePath = `content/packages/${packageKey}/assets/fig-expl.svg`;

  const eligibility = {
    status: eligibilityStatus,
    licenseBasis:
      eligibilityStatus === "cleared_original" ? "original_work" : "unknown",
    attributionRequired: false,
    attributionText: null,
    reviewedBy: "qa-system",
    reviewedAt: "2026-12-11T00:00:00Z",
    notes: "Original synthetic test item.",
  };
  const provenance = {
    originType: "original_authored",
    sourceFile: null,
    sourceSha256: null,
    referenceNotes: "Slice RustFS bundle round-trip fixture",
  };
  const qualityReview = (dedupNormalizedHash: string) => ({
    status: "approved",
    kisiKisi2026Aligned: true,
    factCheckedBy: "qa-system",
    factCheckedAt: "2026-12-11T00:00:00Z",
    dedupNormalizedHash,
    defects: [],
  });

  const stemImages = withImages
    ? [
        {
          assetId: `${packageKey}-fig-stem`,
          path: stemImagePath,
          mimeType: "image/svg+xml" as const,
          width: 320,
          height: 200,
          altText: "Diagram serial figural",
          caption: null,
          svgContent: stemSvg,
        },
      ]
    : [];

  const explanationImages = withImages
    ? [
        {
          assetId: `${packageKey}-fig-expl`,
          path: explanationImagePath,
          mimeType: "image/svg+xml" as const,
          width: 320,
          height: 200,
          altText: "Pembahasan visual",
          svgContent: explanationSvg,
        },
      ]
    : [];

  const bundle = {
    $schema: "https://tryoutcpns.local/schemas/skd-package.v1.json",
    schemaVersion: "1.0.0",
    package: {
      packageId: packageKey,
      version: "1.0.0",
      title: `Paket Bundle Uji ${runId}`,
      description: "Paket uji mandiri (tanpa berkas di disk) untuk verifikasi RustFS.",
      language: "id" as const,
      status,
      regulationRef: {
        code: "KEPMENPANRB-674-2026",
        title: "KepmenPANRB Nomor 674 Tahun 2026",
        effectiveDate: "2026-11-20",
        sourceUrl: "https://data-jdih.menpan.go.id/dokumen/2026kepmenpanrb674.pdf",
      },
      timing: { standardMinutes: 100, visualImpairmentMinutes: 130 },
      sectionQuotas: { TWK: 1, TIU: 1, TKP: 1 },
      scoringRules: {
        TWK: { correct: 5, wrong: 0, unanswered: 0, maxScore: 5 },
        TIU: { correct: 5, wrong: 0, unanswered: 0, maxScore: 5 },
        TKP: { minOptionPoints: 1, maxOptionPoints: 5, unanswered: 0, maxScore: 5 },
        maxTotal: 15,
      },
      thresholdProfiles: [
        {
          id: "umum",
          label: "Kebutuhan Umum",
          mode: "static" as const,
          minTwk: 65,
          minTiu: 80,
          minTkp: 166,
          minTotal: null,
        },
      ],
    },
    questions: [
      {
        id: `${packageKey}-twk-001`,
        questionVersion: 1,
        displayOrder: 1,
        section: "TWK",
        topicCode: "twk_empat_konsensus",
        subtopicLabel: "Empat Konsensus Kebangsaan",
        difficulty: "mudah",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: "Peraturan tepat di bawah UUD NRI Tahun 1945 adalah ....",
        stemImages: [],
        options: [
          { key: "A", text: "Ketetapan MPR", image: null, points: 5 },
          { key: "B", text: "Peraturan Pemerintah", image: null, points: 0 },
          { key: "C", text: "Peraturan Presiden", image: null, points: 0 },
          { key: "D", text: "Undang-Undang", image: null, points: 0 },
          { key: "E", text: "Perda Provinsi", image: null, points: 0 },
        ],
        explanation: {
          summary: "Jawaban benar adalah A.",
          rationale: "Pasal 7 ayat (1) UU Nomor 12 Tahun 2011 mengatur hierarki peraturan.",
          optionRationales: { A: "Ketetapan MPR berada tepat di bawah UUD 1945." },
          references: ["UU Nomor 12 Tahun 2011 Pasal 7 ayat (1)"],
          images: [],
        },
        provenance,
        publicationEligibility: eligibility,
        qualityReview: qualityReview(`${packageKey}-twk-001`),
      },
      {
        id: `${packageKey}-tiu-001`,
        questionVersion: 2,
        displayOrder: 2,
        section: "TIU",
        topicCode: "tiu_figural_serial",
        subtopicLabel: "Serial Figural",
        difficulty: "sedang",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: "Perhatikan pola gambar berikut, lalu tentukan gambar selanjutnya.",
        stemImages,
        options: [
          { key: "A", text: "Pilihan A", image: null, points: 0 },
          { key: "B", text: "Pilihan B", image: null, points: 5 },
          { key: "C", text: "Pilihan C", image: null, points: 0 },
          { key: "D", text: "Pilihan D", image: null, points: 0 },
          { key: "E", text: "Pilihan E", image: null, points: 0 },
        ],
        explanation: {
          summary: "Jawaban benar adalah B.",
          rationale: "Pola berputar 90 derajat setiap langkah.",
          optionRationales: null,
          references: [],
          images: [],
        },
        provenance,
        publicationEligibility: eligibility,
        qualityReview: qualityReview(`${packageKey}-tiu-001`),
      },
      {
        id: `${packageKey}-tkp-001`,
        questionVersion: 3,
        displayOrder: 3,
        section: "TKP",
        topicCode: "tkp_pelayanan_publik",
        subtopicLabel: "Pelayanan Publik",
        difficulty: "sedang",
        mathFormat: "plain",
        stimulusGroupId: null,
        stem: "Saat pemohon layanan datang menjelang jam tutup loket, sikap Anda adalah ....",
        stemImages: [],
        options: [
          { key: "A", text: "Menolak langsung karena loket tutup.", image: null, points: 1 },
          { key: "B", text: "Melayani dengan ramah hingga tuntas sesuai prosedur.", image: null, points: 5 },
          { key: "C", text: "Mencatat keperluan lalu memproses jika memungkinkan.", image: null, points: 4 },
          { key: "D", text: "Meminta datang esok pagi.", image: null, points: 3 },
          { key: "E", text: "Menyuruh mengantre ke petugas lain.", image: null, points: 2 },
        ],
        explanation: {
          summary: "Opsi B memperoleh poin tertinggi (5).",
          rationale: "Pelayanan publik menuntut orientasi pada solusi.",
          optionRationales: { B: "Skor 5: Pelayanan prima dan tuntas." },
          references: [],
          images: explanationImages,
        },
        provenance,
        publicationEligibility: eligibility,
        qualityReview: qualityReview(`${packageKey}-tkp-001`),
      },
    ],
  } as unknown as SkdPackage;

  return {
    bundle,
    stemSvg,
    explanationSvg,
    stemImagePath,
    explanationImagePath,
  };
}

/* ------------------------------------------------------------------ */
/* Suite                                                               */
/* ------------------------------------------------------------------ */

describe("Slice RustFS — S3 client, publisher & bundle admin service", () => {
  let db: AppDatabase;
  let pool: Pool;
  let rustfs: MockRustFs;

  const createdPackageVersionIds: string[] = [];
  const createdQuestionIds: string[] = [];
  const createdPackageKeys: string[] = [];
  const createdAssetSha256: string[] = [];

  function track(packageKey: string): string {
    createdPackageKeys.push(packageKey);
    return packageKey;
  }

  beforeAll(async () => {
    const conn = createDb(TEST_DATABASE_URL);
    db = conn.db;
    pool = conn.pool;

    await migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    });
    await seedRules2026(db);

    rustfs = await startMockRustFs();
    // Prime the tracker for rows created by `publishPackage` on the shared pool.
    db = conn.db;
  });

  afterAll(async () => {
    await rustfs.close();

    if (createdPackageVersionIds.length > 0) {
      const items = await db
        .select({ questionId: packageItem.questionId })
        .from(packageItem)
        .where(inArray(packageItem.packageVersionId, createdPackageVersionIds));
      for (const item of items) createdQuestionIds.push(item.questionId);

      await db
        .delete(packageItem)
        .where(inArray(packageItem.packageVersionId, createdPackageVersionIds));
      await db
        .delete(packageVersion)
        .where(inArray(packageVersion.id, createdPackageVersionIds));
    }

    const uniqueQuestionIds = [...new Set(createdQuestionIds)];
    if (uniqueQuestionIds.length > 0) {
      await db
        .delete(questionOption)
        .where(inArray(questionOption.questionId, uniqueQuestionIds));
      await db
        .delete(questionVersion)
        .where(inArray(questionVersion.id, uniqueQuestionIds));
    }

    const uniqueHashes = [...new Set(createdAssetSha256)];
    if (uniqueHashes.length > 0) {
      await db.delete(asset).where(inArray(asset.sha256, uniqueHashes));
    }

    for (const key of S3_ENV_KEYS) delete process.env[key];

    await closeDb();
    await pool.end();
  });

  async function trackPackageVersion(packageVersionId: string): Promise<void> {
    createdPackageVersionIds.push(packageVersionId);
    const items = await db
      .select({ questionId: packageItem.questionId })
      .from(packageItem)
      .where(eq(packageItem.packageVersionId, packageVersionId));
    createdQuestionIds.push(...items.map((item) => item.questionId));
  }

  async function trackAssetsByPath(...pathsToTrack: string[]): Promise<void> {
    if (pathsToTrack.length === 0) return;
    const rows = await db
      .select({ sha256: asset.sha256 })
      .from(asset)
      .where(inArray(asset.storageKey, pathsToTrack));
    createdAssetSha256.push(...rows.map((row) => row.sha256));
  }

  /** Tracks asset rows by content hash — reliable for `db` and `s3` storage. */
  function trackFixtureAssets(fixture: BundleFixture): void {
    for (const svg of [fixture.stemSvg, fixture.explanationSvg]) {
      createdAssetSha256.push(sha256Hex(Buffer.from(svg, "utf8")));
    }
  }

  function withS3Env<T>(fn: () => T | Promise<T>): Promise<T> {
    process.env.S3_ENDPOINT = rustfs.config.endpoint;
    process.env.S3_REGION = rustfs.config.region;
    process.env.S3_BUCKET = rustfs.config.bucket;
    process.env.S3_ACCESS_KEY_ID = rustfs.config.accessKeyId;
    process.env.S3_SECRET_ACCESS_KEY = rustfs.config.secretAccessKey;
    process.env.S3_FORCE_PATH_STYLE = "true";

    return Promise.resolve()
      .then(fn)
      .finally(() => {
        for (const key of S3_ENV_KEYS) delete process.env[key];
      });
  }

  describe("RustFS S3 client (native SigV4, path-style)", () => {
    it("builds path-style and virtual-host object URLs", () => {
      const pathStyle = buildS3ObjectUrl(rustfs.config, "assets/sha256/abc.svg");
      expect(pathStyle.toString()).toBe(
        `${rustfs.url}/${S3_BUCKET}/assets/sha256/abc.svg`
      );

      const virtualHost = buildS3ObjectUrl(
        { ...rustfs.config, endpoint: "https://rustfs.local", forcePathStyle: false },
        "assets/sha256/abc.svg"
      );
      expect(virtualHost.toString()).toBe(
        `https://${S3_BUCKET}.rustfs.local/assets/sha256/abc.svg`
      );
    });

    it("parses S3 configuration from the environment", () => {
      expect(getS3Config({})).toBeNull();
      expect(isS3Configured({ S3_ENDPOINT: "http://x", S3_BUCKET: "b" })).toBe(false);

      const config = getS3Config({
        S3_ENDPOINT: "https://rustfs.local/",
        S3_BUCKET: "b",
        S3_ACCESS_KEY_ID: "k",
        S3_SECRET_ACCESS_KEY: "s",
      });
      expect(config).toEqual({
        endpoint: "https://rustfs.local",
        region: "us-east-1",
        bucket: "b",
        accessKeyId: "k",
        secretAccessKey: "s",
        forcePathStyle: true,
      });

      expect(
        getS3Config({
          S3_ENDPOINT: "https://rustfs.local",
          S3_BUCKET: "b",
          S3_ACCESS_KEY_ID: "k",
          S3_SECRET_ACCESS_KEY: "s",
          S3_FORCE_PATH_STYLE: "false",
        })?.forcePathStyle
      ).toBe(false);
    });

    it("signs requests with AWS4-HMAC-SHA256 (verified against a specification rebuild)", () => {
      const url = buildS3ObjectUrl(rustfs.config, "assets/sha256/abc.svg");
      const body = Buffer.from("<svg>verified</svg>", "utf8");
      const headers = signAwsV4Request({
        method: "PUT",
        url,
        config: rustfs.config,
        body,
        contentType: "image/svg+xml",
        now: new Date("2026-12-12T03:04:05.678Z"),
      });

      expect(headers["x-amz-date"]).toBe("20261212T030405Z");
      expect(headers["x-amz-content-sha256"]).toBe(sha256Hex(body));
      expect(headers["content-type"]).toBe("image/svg+xml");
      expect(headers.authorization).toBe(
        expectedAuthorization({
          method: "PUT",
          url,
          config: rustfs.config,
          body,
          headers,
        })
      );
    });

    it("round-trips objects through a mock RustFS server and returns null on 404", async () => {
      const svg = Buffer.from(svgFigure("round-trip", "#0F766E"), "utf8");
      const key = `assets/sha256/${sha256Hex(svg)}.svg`;

      const putResult = await putS3Object({
        key,
        body: svg,
        contentType: "image/svg+xml",
        config: rustfs.config,
      });
      expect(putResult.key).toBe(key);
      expect(putResult.url).toBe(`${rustfs.url}/${S3_BUCKET}/${key}`);

      const putRequest = rustfs.requests.find((req) => req.method === "PUT");
      expect(putRequest?.pathname).toBe(`/${S3_BUCKET}/${key}`);
      expect(putRequest?.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 /);
      expect(putRequest?.headers.authorization).toContain(
        `Credential=${S3_ACCESS_KEY}/`
      );
      expect(putRequest?.headers["x-amz-content-sha256"]).toBe(sha256Hex(svg));
      expect(putRequest?.headers["x-amz-date"]).toMatch(/^\d{8}T\d{6}Z$/);
      expect(putRequest?.body.equals(svg)).toBe(true);

      const fetched = await getS3Object({ key, config: rustfs.config });
      expect(fetched).not.toBeNull();
      expect(Buffer.from(fetched!.bytes).equals(svg)).toBe(true);
      expect(fetched!.contentType).toBe("image/svg+xml");

      const getRequest = rustfs.requests.find((req) => req.method === "GET");
      expect(getRequest?.pathname).toBe(`/${S3_BUCKET}/${key}`);
      expect(getRequest?.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 /);

      const missing = await getS3Object({
        key: "assets/sha256/does-not-exist.svg",
        config: rustfs.config,
      });
      expect(missing).toBeNull();
    });
  });

  describe("Self-contained bundle import → export → asset serve (no files on disk)", () => {
    const fixture = buildSelfContainedBundle({
      packageKey: track(`skd-bundle-${runId}-a`),
    });

    let packageVersionId = "";
    let stemAssetId = "";

    it("has zero bytes of the referenced SVG anywhere on disk", () => {
      expect(
        fs.existsSync(path.resolve(process.cwd(), fixture.stemImagePath))
      ).toBe(false);
      expect(
        fs.existsSync(path.resolve(process.cwd(), fixture.explanationImagePath))
      ).toBe(false);
    });

    it("imports a self-contained bundle without any local asset files", async () => {
      const result = await importPackageBundle(db, {
        packageData: fixture.bundle,
        allowSyntheticQuotas: true,
      });

      expect(result.status).toBe("created");
      expect(result.packageId).toBe(fixture.bundle.package.packageId);
      expect(result.version).toBe("1.0.0");
      packageVersionId = result.packageVersionId;
      await trackPackageVersion(packageVersionId);
      await trackAssetsByPath(
        fixture.stemImagePath,
        fixture.explanationImagePath
      );
      trackFixtureAssets(fixture);

      const assetRows = await db
        .select()
        .from(asset)
        .where(
          inArray(asset.storageKey, [
            fixture.stemImagePath,
            fixture.explanationImagePath,
          ])
        );
      expect(assetRows).toHaveLength(2);

      const stemRow = assetRows.find(
        (row) => row.storageKey === fixture.stemImagePath
      )!;
      stemAssetId = stemRow.id;

      expect(stemRow.sha256).toBe(
        sha256Hex(Buffer.from(fixture.stemSvg, "utf8"))
      );
      expect(stemRow.mediaType).toBe("image/svg+xml");
      expect(stemRow.storageProvider).toBe("db");
      expect(stemRow.inlineContent).toBe(fixture.stemSvg);
      expect(stemRow.rightsStatus).toBe("display_cleared");
      expect(stemRow.rightsEvidence).toBe(
        `assetId:${fixture.bundle.package.packageId}-fig-stem`
      );

      const explanationRow = assetRows.find(
        (row) => row.storageKey === fixture.explanationImagePath
      )!;
      expect(explanationRow.inlineContent).toBe(fixture.explanationSvg);

      // JSONB stays lean: inline SVG source is never persisted on the question.
      const [qv] = await db
        .select()
        .from(questionVersion)
        .where(eq(questionVersion.questionKey, `${fixture.bundle.package.packageId}-tiu-001`));
      expect(JSON.stringify(qv.stemImagesJson)).not.toContain("svgContent");
      expect(JSON.stringify(qv.stemImagesJson)).toContain("fig-stem.svg");
    });

    it("re-imports the identical bundle idempotently (svgContent never affects fingerprints)", async () => {
      const again = await importPackageBundle(db, {
        packageData: fixture.bundle,
        allowSyntheticQuotas: true,
      });
      expect(again.status).toBe("idempotent_reuse");
      expect(again.packageVersionId).toBe(packageVersionId);
    });

    it("exports a self-contained bundle that validates and keeps the exact inline SVG", async () => {
      const exported = await exportPackageBundle(db, packageVersionId);

      const validation = validatePackageData(exported, {
        allowSyntheticQuotas: true,
      });
      expect(validation.errors).toEqual([]);
      expect(validation.valid).toBe(true);

      expect(exported.package.packageId).toBe(fixture.bundle.package.packageId);
      expect(exported.package.version).toBe("1.0.0");
      expect(exported.package.status).toBe("published");
      expect(exported.package.regulationRef.code).toBe("KEPMENPANRB-674-2026");
      expect(exported.package.sectionQuotas).toEqual({ TWK: 1, TIU: 1, TKP: 1 });
      expect(exported.questions.map((q) => q.displayOrder)).toEqual([1, 2, 3]);

      const tiu = exported.questions.find((q) => q.section === "TIU")!;
      expect(tiu.stemImages).toHaveLength(1);
      expect(tiu.stemImages[0].path).toBe(fixture.stemImagePath);
      expect(tiu.stemImages[0].svgContent).toBe(fixture.stemSvg);
      expect(tiu.qualityReview.dedupNormalizedHash).toBe(
        `${fixture.bundle.package.packageId}-tiu-001`
      );

      const tkp = exported.questions.find((q) => q.section === "TKP")!;
      expect(tkp.explanation.images[0].svgContent).toBe(fixture.explanationSvg);

      // The exported bundle is itself re-importable (self-contained).
      const exportedAgain = await importPackageBundle(db, {
        packageData: exported,
        allowSyntheticQuotas: true,
      });
      expect(exportedAgain.status).toBe("idempotent_reuse");
    });

    it("serves the asset from PostgreSQL inline content for a guest request", async () => {
      const response = await assetLoader(
        makeLoaderArgs(
          `${ORIGIN}/api/assets/${stemAssetId}`,
          { Cookie: createGuestCookieHeader() },
          { assetId: stemAssetId }
        )
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/svg+xml");
      expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(await response.text()).toBe(fixture.stemSvg);
    });

    it("serves the asset by symbolic bundle assetId (rights_evidence lookup)", async () => {
      const symbolicId = `${fixture.bundle.package.packageId}-fig-stem`;
      const response = await assetLoader(
        makeLoaderArgs(
          `${ORIGIN}/api/assets/${symbolicId}`,
          { Cookie: createGuestCookieHeader() },
          { assetId: symbolicId }
        )
      );

      expect(response.status).toBe(200);
      expect(await response.text()).toBe(fixture.stemSvg);

      const missing = await assetLoader(
        makeLoaderArgs(
          `${ORIGIN}/api/assets/${symbolicId}-unknown`,
          { Cookie: createGuestCookieHeader() },
          { assetId: `${symbolicId}-unknown` }
        )
      );
      expect(missing.status).toBe(404);
    });

    it("refreshes an asset row whose bytes changed at the same path (upsert path)", async () => {
      const republished = JSON.parse(
        JSON.stringify(fixture.bundle)
      ) as SkdPackage;
      republished.package.version = "2.0.0";
      const newStemSvg = svgFigure(
        `${fixture.bundle.package.packageId}-stem-v2`,
        "#7C3AED"
      );
      republished.questions.find((q) => q.section === "TIU")!.stemImages[0].svgContent =
        newStemSvg;

      const result = await publishPackage(db, republished, {
        allowSyntheticQuotas: true,
      });
      expect(result.status).toBe("created");
      await trackPackageVersion(result.packageVersionId);

      const newHash = sha256Hex(Buffer.from(newStemSvg, "utf8"));
      const rows = await db
        .select()
        .from(asset)
        .where(eq(asset.storageKey, fixture.stemImagePath));

      // No duplicate row for the same storage key: the existing row is updated.
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(stemAssetId);
      expect(rows[0].sha256).toBe(newHash);
      expect(rows[0].inlineContent).toBe(newStemSvg);
      createdAssetSha256.push(newHash);

      // The refreshed bytes are what the endpoint serves.
      const response = await assetLoader(
        makeLoaderArgs(
          `${ORIGIN}/api/assets/${stemAssetId}`,
          { Cookie: createGuestCookieHeader() },
          { assetId: stemAssetId }
        )
      );
      expect(await response.text()).toBe(newStemSvg);
    });

    it("converges with a disk-based publish of the same package (same fingerprints, same asset row)", async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "skd-disk-assets-"));
      try {
        // Same bytes, same relative layout — but published from files on disk
        // and WITHOUT any inline `svgContent`.
        for (const [relativePath, svg] of [
          [fixture.stemImagePath, fixture.stemSvg],
          [fixture.explanationImagePath, fixture.explanationSvg],
        ] as const) {
          const target = path.join(tempDir, relativePath);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, svg, "utf8");
        }

        const diskVariant = JSON.parse(
          JSON.stringify(fixture.bundle)
        ) as SkdPackage;
        for (const question of diskVariant.questions) {
          question.stemImages = question.stemImages.map(
            ({ svgContent: _svg, ...rest }) => rest
          );
          question.explanation.images = question.explanation.images.map(
            ({ svgContent: _svg, ...rest }) => rest
          );
        }

        const result = await publishPackage(db, diskVariant, {
          allowSyntheticQuotas: true,
          assetsBaseDir: tempDir,
        });

        // Identical fingerprints: the bundle import is literally the same
        // package as the disk import (no svgContent leakage into hashing).
        expect(result.status).toBe("idempotent_reuse");
        expect(result.packageVersionId).toBe(packageVersionId);

        // Identical content hash: the disk publish reused the inline asset row.
        const [stemRow] = await db
          .select()
          .from(asset)
          .where(eq(asset.storageKey, fixture.stemImagePath))
          .limit(1);
        expect(stemRow.id).toBe(stemAssetId);
        expect(stemRow.sha256).toBe(
          sha256Hex(Buffer.from(fixture.stemSvg, "utf8"))
        );
        expect(stemRow.inlineContent).toBe(fixture.stemSvg);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe("RustFS-backed publish → export → serve waterfall", () => {
    const fixture = buildSelfContainedBundle({
      packageKey: track(`skd-bundle-${runId}-s3`),
    });

    let packageVersionId = "";
    let s3Key = "";
    let assetId = "";

    it("uploads the SVG and the self-contained bundle to RustFS (path-style keys)", async () => {
      await withS3Env(async () => {
        const result = await importPackageBundle(db, {
          packageData: fixture.bundle,
          allowSyntheticQuotas: true,
        });
        expect(result.status).toBe("created");
        packageVersionId = result.packageVersionId;
        await trackPackageVersion(packageVersionId);

        const expectedHash = sha256Hex(Buffer.from(fixture.stemSvg, "utf8"));
        s3Key = `assets/sha256/${expectedHash}.svg`;

        const [row] = await db
          .select()
          .from(asset)
          .where(eq(asset.storageKey, s3Key))
          .limit(1);

        expect(row).toBeDefined();
        assetId = row.id;
        trackFixtureAssets(fixture);
        expect(row.storageProvider).toBe("s3");
        expect(row.sha256).toBe(expectedHash);
        expect(row.inlineContent).toBe(fixture.stemSvg);
      });

      const putKeys = rustfs.requests
        .filter((req) => req.method === "PUT")
        .map((req) => req.pathname);

      // 1. The content-addressed SVG object reached the object store.
      expect(putKeys).toContain(`/${S3_BUCKET}/${s3Key}`);
      expect(rustfs.objects.get(s3Key)?.body.toString("utf8")).toBe(
        fixture.stemSvg
      );

      // 2. The self-contained bundle itself is archived next to it under
      //    `bundles/<packageId>-v<version>.bundle.json`, so the exact JSON
      //    that was imported can be rehydrated without Postgres.
      const bundleKey = `bundles/${fixture.bundle.package.packageId}-v${fixture.bundle.package.version}.bundle.json`;
      expect(putKeys).toContain(`/${S3_BUCKET}/${bundleKey}`);

      const bundleObject = rustfs.objects.get(bundleKey);
      expect(bundleObject).toBeDefined();
      const storedBundle = JSON.parse(
        bundleObject!.body.toString("utf8")
      ) as StoredBundleShape;
      expect(storedBundle.package.packageId).toBe(
        fixture.bundle.package.packageId
      );
      expect(storedBundle.package.version).toBe("1.0.0");

      // The archived copy is genuinely self-contained: inline SVG bytes
      // survive the round-trip through the object store.
      const storedTiu = storedBundle.questions.find(
        (question) => question.section === "TIU"
      );
      expect(storedTiu?.stemImages[0]?.svgContent).toBe(fixture.stemSvg);
    });

    it("exports the bundle with svgContent re-fetched from RustFS", async () => {
      await withS3Env(async () => {
        const before = rustfs.requests.filter((r) => r.method === "GET").length;
        const exported = await exportPackageBundle(db, packageVersionId);
        const after = rustfs.requests.filter((r) => r.method === "GET").length;

        expect(after).toBeGreaterThan(before);
        const tiu = exported.questions.find((q) => q.section === "TIU")!;
        expect(tiu.stemImages[0].svgContent).toBe(fixture.stemSvg);
        expect(
          validatePackageData(exported, { allowSyntheticQuotas: true }).errors
        ).toEqual([]);
      });
    });

    it("serves from RustFS, then falls back to inline content when the object is gone", async () => {
      await withS3Env(async () => {
        const fromS3 = await assetLoader(
          makeLoaderArgs(
            `${ORIGIN}/api/assets/${assetId}`,
            { Cookie: createGuestCookieHeader() },
            { assetId }
          )
        );
        expect(fromS3.status).toBe(200);
        expect(await fromS3.text()).toBe(fixture.stemSvg);

        // Object store loses the object (and any S3 error must not become a 500).
        rustfs.objects.delete(s3Key);
        const fromInline = await assetLoader(
          makeLoaderArgs(
            `${ORIGIN}/api/assets/${assetId}`,
            { Cookie: createGuestCookieHeader() },
            { assetId }
          )
        );
        expect(fromInline.status).toBe(200);
        expect(await fromInline.text()).toBe(fixture.stemSvg);
      });
    });

    it("keeps serving the asset from inline content with S3 unconfigured", async () => {
      const response = await assetLoader(
        makeLoaderArgs(
          `${ORIGIN}/api/assets/${assetId}`,
          { Cookie: createGuestCookieHeader() },
          { assetId }
        )
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(fixture.stemSvg);
    });
  });

  describe("Package admin ledger & guards", () => {
    const fixture = buildSelfContainedBundle({
      packageKey: track(`skd-bundle-${runId}-draft`),
      status: "draft",
      eligibilityStatus: "internal_dev_only",
      withImages: false,
    });

    let packageVersionId = "";

    it("lists every package version with per-section counts", async () => {
      const created = await importPackageBundle(db, {
        packageData: fixture.bundle,
        allowSyntheticQuotas: true,
      });
      packageVersionId = created.packageVersionId;
      await trackPackageVersion(packageVersionId);

      const rows = await listAllPackageVersions(db);
      const mine = rows.find((row) => row.id === packageVersionId);

      expect(mine).toBeDefined();
      expect(mine!.packageKey).toBe(fixture.bundle.package.packageId);
      expect(mine!.semver).toBe("1.0.0");
      expect(mine!.status).toBe("draft");
      expect(mine!.publishedAt).toBeNull();
      expect(mine!.totalItems).toBe(3);
      expect(mine!.sectionCounts).toEqual({ TWK: 1, TIU: 1, TKP: 1 });
      expect(mine!.regulationCode).toBe("KEPMENPANRB-674-2026");
      expect(typeof mine!.createdAt).toBe("string");
    });

    it("publishes and withdraws a version, preserving the first publishedAt", async () => {
      const published = await setPackageVersionStatus(db, {
        packageVersionId,
        status: "published",
      });
      expect(published.status).toBe("published");
      expect(published.publishedAt).not.toBeNull();

      const withdrawn = await setPackageVersionStatus(db, {
        packageVersionId,
        status: "withdrawn",
      });
      expect(withdrawn.status).toBe("withdrawn");
      expect(withdrawn.publishedAt).toBe(published.publishedAt);

      const republished = await setPackageVersionStatus(db, {
        packageVersionId,
        status: "published",
      });
      expect(republished.publishedAt).toBe(published.publishedAt);
      expect(republished.totalItems).toBe(3);
    });

    it("rejects unknown or malformed package version ids with 404 PACKAGE_NOT_FOUND", async () => {
      await expect(
        setPackageVersionStatus(db, {
          packageVersionId: "not-a-uuid",
          status: "published",
        })
      ).rejects.toMatchObject({ status: 404, code: "PACKAGE_NOT_FOUND" });

      await expect(
        exportPackageBundle(db, crypto.randomUUID())
      ).rejects.toMatchObject({ status: 404, code: "PACKAGE_NOT_FOUND" });
    });

    it("never exports a published label without publishable evidence (falls back to draft)", async () => {
      // The version above was published through the ledger toggle while its
      // questions stayed `internal_dev_only`: exporting must stay re-importable.
      // The fallback is observable through the logger sink (the module default
      // level is `silent` under the test runner).
      const entries: LogEntry[] = [];
      const previousLogLevel = process.env.LOG_LEVEL;
      process.env.LOG_LEVEL = "warn";
      setLogSink((entry) => {
        entries.push(entry);
      });
      try {
        const exported = await exportPackageBundle(db, packageVersionId);
        expect(exported.package.status).toBe("draft");
        expect(
          validatePackageData(exported, { allowSyntheticQuotas: true }).errors
        ).toEqual([]);

        const fallback = entries.find(
          (entry) => entry.event === "package.export_draft_fallback"
        );
        expect(fallback).toBeDefined();
        expect(fallback!.level).toBe("warn");
        expect(fallback!.packageVersionId).toBe(packageVersionId);
      } finally {
        setLogSink(null);
        if (previousLogLevel === undefined) {
          delete process.env.LOG_LEVEL;
        } else {
          process.env.LOG_LEVEL = previousLogLevel;
        }
      }
    });

    it("rejects an invalid bundle with 400 INVALID_PACKAGE_BUNDLE", async () => {
      const broken = JSON.parse(JSON.stringify(fixture.bundle)) as Record<
        string,
        unknown
      >;
      (broken.package as Record<string, unknown>).sectionQuotas = {
        TWK: 5,
        TIU: 5,
        TKP: 5,
      };

      let caught: unknown;
      try {
        await importPackageBundle(db, {
          packageData: broken,
          allowSyntheticQuotas: true,
        });
        throw new Error("expected importPackageBundle to reject");
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ServiceError);
      const serviceError = caught as InstanceType<typeof ServiceError>;
      expect(serviceError.status).toBe(400);
      expect(serviceError.code).toBe("INVALID_PACKAGE_BUNDLE");
      expect(
        (serviceError.details?.errors as string[] | undefined)?.length
      ).toBeGreaterThan(0);
    });
  });

  describe("Bundle asset resolution rules in validatePackageData", () => {
    const fixture = buildSelfContainedBundle({
      packageKey: `skd-bundle-${runId}-schema`,
    });

    it("accepts an image whose bytes come only from inlineAssetsByPath", () => {
      const withoutInlineSvg = JSON.parse(
        JSON.stringify(fixture.bundle)
      ) as SkdPackage;
      const tiu = withoutInlineSvg.questions.find((q) => q.section === "TIU")!;
      tiu.stemImages = tiu.stemImages.map(({ svgContent: _svg, ...rest }) => rest);

      const missing = validatePackageData(withoutInlineSvg, {
        allowSyntheticQuotas: true,
        inlineAssetsByPath: {},
      });
      expect(missing.valid).toBe(false);
      expect(missing.errors.join("\n")).toContain("Missing asset for question");

      const provided = validatePackageData(withoutInlineSvg, {
        allowSyntheticQuotas: true,
        inlineAssetsByPath: {
          [path.basename(fixture.stemImagePath)]: fixture.stemSvg,
          [fixture.explanationImagePath]: fixture.explanationSvg,
        },
      });
      expect(provided.errors).toEqual([]);
      expect(provided.valid).toBe(true);
    });

    it("still validates packages that omit every asset source (schema-only)", () => {
      const withoutInlineSvg = JSON.parse(
        JSON.stringify(fixture.bundle)
      ) as SkdPackage;
      const tiu = withoutInlineSvg.questions.find((q) => q.section === "TIU")!;
      tiu.stemImages = tiu.stemImages.map(({ svgContent: _svg, ...rest }) => rest);

      const result = validatePackageData(withoutInlineSvg, {
        allowSyntheticQuotas: true,
      });
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });

    it("rejects unsafe or malformed inline SVG", () => {
      const unsafe = ImageAssetRefSchema.safeParse({
        assetId: "x",
        path: "a.svg",
        mimeType: "image/svg+xml",
        width: 1,
        height: 1,
        altText: "x",
        svgContent: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      });
      expect(unsafe.success).toBe(false);
      expect(
        unsafe.success ? "" : unsafe.error.issues.map((i) => i.message).join(" ")
      ).toContain("<script>");

      const notAnSvg = ImageAssetRefSchema.safeParse({
        assetId: "x",
        path: "a.svg",
        mimeType: "image/svg+xml",
        width: 1,
        height: 1,
        altText: "x",
        svgContent: "<html><body>not an svg document at all</body></html>",
      });
      expect(notAnSvg.success).toBe(false);

      const valid = ImageAssetRefSchema.safeParse({
        assetId: "x",
        path: "a.svg",
        mimeType: "image/svg+xml",
        width: 1,
        height: 1,
        altText: "x",
        svgContent: svgFigure("ok", "#000000"),
      });
      expect(valid.success).toBe(true);
    });
  });
});
