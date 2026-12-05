import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const originalDbPath = process.env.DB_PATH;

afterEach(() => {
  if (originalDbPath === undefined) {
    delete process.env.DB_PATH;
  } else {
    process.env.DB_PATH = originalDbPath;
  }
  vi.resetModules();
});

describe("Sequelize database path", () => {
  it("uses the default database path when DB_PATH is unset", async () => {
    delete process.env.DB_PATH;
    vi.resetModules();

    const { default: sequelize } = await import("../../src/db/sequelize.js");
    const defaultPath = fileURLToPath(
      new URL("../../data/mountain-hut.sqlite", import.meta.url),
    );

    expect(sequelize.options.storage).toBe(defaultPath);
    await sequelize.close();
  });

  it("uses a resolved custom path when DB_PATH is set", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "mh-sequelize-path-"));
    const customPath = join(tempDir, "custom.sqlite");
    process.env.DB_PATH = customPath;
    vi.resetModules();

    try {
      const { default: sequelize } = await import("../../src/db/sequelize.js");

      expect(sequelize.options.storage).toBe(resolve(customPath));
      await sequelize.close();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
