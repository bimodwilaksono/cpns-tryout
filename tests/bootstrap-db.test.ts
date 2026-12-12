import { describe, expect, it, vi } from "vitest";
import type { AppDatabase } from "../app/db";
import { publishPackagesFromS3 } from "../scripts/bootstrap-db";

function encodeJson(value: unknown): { bytes: Uint8Array; contentType: string } {
  return {
    bytes: new Uint8Array(Buffer.from(JSON.stringify(value), "utf8")),
    contentType: "application/json; charset=utf-8",
  };
}

function makeFakeDb(existing: Array<{ packageKey: string; semver: string }>): AppDatabase {
  return {
    select: () => ({
      from: async () => existing,
    }),
  } as unknown as AppDatabase;
}

describe("publishPackagesFromS3 (incremental & resilient bootstrap)", () => {
  it("skips manifest entries already present in Postgres without downloading them", async () => {
    const db = makeFakeDb([{ packageKey: "skd-2026-p1", semver: "1.0.1" }]);
    const manifest = {
      updatedAt: "2026-12-12T00:00:00Z",
      packages: [
        {
          packageId: "skd-2026-p1",
          version: "1.0.1",
          key: "bundles/skd-2026-p1-v1.0.1.bundle.json",
        },
        {
          packageId: "skd-2026-p2",
          version: "1.0.0",
          key: "bundles/skd-2026-p2-v1.0.0.bundle.json",
        },
      ],
    };
    const p2Bundle = { package: { packageId: "skd-2026-p2", version: "1.0.0" }, questions: [] };

    const getObject = vi.fn(async ({ key }: { key: string }) => {
      if (key === "bundles/index.json") return encodeJson(manifest);
      if (key === "bundles/skd-2026-p2-v1.0.0.bundle.json") return encodeJson(p2Bundle);
      throw new Error(`Unexpected S3 GET for ${key}`);
    });
    const publish = vi.fn(async () => ({
      packageVersionId: "pv-p2",
      status: "created" as const,
    }));

    const result = await publishPackagesFromS3(db, { getObject, publish });

    expect(result).toEqual({
      published: 1,
      reused: 0,
      skipped: 1,
      failed: 0,
      manifestUnavailable: false,
    });
    expect(getObject).toHaveBeenCalledTimes(2);
    expect(getObject).not.toHaveBeenCalledWith({
      key: "bundles/skd-2026-p1-v1.0.1.bundle.json",
    });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(db, p2Bundle);
  });

  it("downloads and re-verifies existing packages when forceResync is true", async () => {
    const db = makeFakeDb([{ packageKey: "skd-2026-p1", semver: "1.0.1" }]);
    const manifest = {
      packages: [
        {
          packageId: "skd-2026-p1",
          version: "1.0.1",
          key: "bundles/skd-2026-p1-v1.0.1.bundle.json",
        },
      ],
    };
    const p1Bundle = { package: { packageId: "skd-2026-p1", version: "1.0.1" }, questions: [] };

    const getObject = vi.fn(async ({ key }: { key: string }) => {
      if (key === "bundles/index.json") return encodeJson(manifest);
      return encodeJson(p1Bundle);
    });
    const publish = vi.fn(async () => ({
      packageVersionId: "pv-p1",
      status: "idempotent_reuse" as const,
    }));

    const result = await publishPackagesFromS3(db, {
      forceResync: true,
      getObject,
      publish,
    });

    expect(result).toEqual({
      published: 0,
      reused: 1,
      skipped: 0,
      failed: 0,
      manifestUnavailable: false,
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("does not throw when RustFS returns 403 or is unreachable", async () => {
    const db = makeFakeDb([]);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const getObject = vi.fn(async () => {
        throw new Error("S3 GET failed with status 403");
      });
      const publish = vi.fn();

      const result = await publishPackagesFromS3(db, { getObject, publish });

      expect(result).toEqual({
        published: 0,
        reused: 0,
        skipped: 0,
        failed: 1,
        manifestUnavailable: true,
      });
      expect(publish).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("S3 GET failed with status 403")
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("isolates individual bundle failures and keeps syncing the remaining packages", async () => {
    const db = makeFakeDb([]);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const manifest = {
        packages: [
          {
            packageId: "skd-2026-p1",
            version: "1.0.1",
            key: "bundles/missing.bundle.json",
          },
          {
            packageId: "skd-2026-p2",
            version: "1.0.0",
            key: "bundles/broken.bundle.json",
          },
          {
            packageId: "skd-2026-p3",
            version: "1.0.0",
            key: "bundles/skd-2026-p3-v1.0.0.bundle.json",
          },
        ],
      };
      const p3Bundle = { package: { packageId: "skd-2026-p3", version: "1.0.0" }, questions: [] };

      const getObject = vi.fn(async ({ key }: { key: string }) => {
        if (key === "bundles/index.json") return encodeJson(manifest);
        if (key === "bundles/missing.bundle.json") return null;
        if (key === "bundles/broken.bundle.json") {
          throw new Error("S3 GET failed with status 503");
        }
        return encodeJson(p3Bundle);
      });
      const publish = vi.fn(async () => ({
        packageVersionId: "pv-p3",
        status: "created" as const,
      }));

      const result = await publishPackagesFromS3(db, { getObject, publish });

      expect(result).toEqual({
        published: 1,
        reused: 0,
        skipped: 0,
        failed: 2,
        manifestUnavailable: false,
      });
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish).toHaveBeenCalledWith(db, p3Bundle);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
