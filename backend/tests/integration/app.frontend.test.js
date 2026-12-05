import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const backendDir = fileURLToPath(new URL("../..", import.meta.url));
const frontendDist = join(backendDir, "frontend-dist");
const indexPath = join(frontendDist, "index.html");
const assetPath = join(frontendDist, `app-test-${randomUUID()}.txt`);
const tempDir = mkdtempSync(join(tmpdir(), "mh-app-frontend-"));
const originalServeFrontend = process.env.SERVE_FRONTEND;
const originalDbPath = process.env.DB_PATH;
const indexFixture = "<!doctype html><title>frontend test</title>";
const assetFixture = "static asset fixture";

let createdFrontendDist = false;
let createdIndex = false;
let server;
let baseUrl;
let servedIndex;

beforeAll(async () => {
  if (!existsSync(frontendDist)) {
    mkdirSync(frontendDist);
    createdFrontendDist = true;
  }

  if (existsSync(indexPath)) {
    servedIndex = readFileSync(indexPath, "utf8");
  } else {
    writeFileSync(indexPath, indexFixture, { flag: "wx" });
    createdIndex = true;
    servedIndex = indexFixture;
  }
  writeFileSync(assetPath, assetFixture, { flag: "wx" });

  process.env.SERVE_FRONTEND = "true";
  process.env.DB_PATH = join(tempDir, "test.sqlite");
  vi.resetModules();

  const { default: app } = await import("../../src/app.js");
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  if (existsSync(assetPath)) {
    unlinkSync(assetPath);
  }
  if (createdIndex && existsSync(indexPath)) {
    unlinkSync(indexPath);
  }
  if (createdFrontendDist) {
    rmdirSync(frontendDist);
  }

  rmSync(tempDir, { recursive: true, force: true });

  if (originalServeFrontend === undefined) {
    delete process.env.SERVE_FRONTEND;
  } else {
    process.env.SERVE_FRONTEND = originalServeFrontend;
  }
  if (originalDbPath === undefined) {
    delete process.env.DB_PATH;
  } else {
    process.env.DB_PATH = originalDbPath;
  }
});

describe("app frontend serving", () => {
  it("serves frontend static assets", async () => {
    const response = await fetch(
      `${baseUrl}/${assetPath.slice(frontendDist.length + 1)}`,
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(assetFixture);
  });

  it("serves index.html as the fallback for frontend GET routes", async () => {
    const response = await fetch(`${baseUrl}/bookings/confirmation`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(servedIndex);
  });

  it.each([
    { method: "GET", path: "/api/__frontend-test-not-found__" },
    { method: "POST", path: "/bookings/confirmation" },
  ])("does not apply the SPA fallback to $method $path", async ({ method, path }) => {
    const response = await fetch(`${baseUrl}${path}`, { method });

    expect(response.status).toBe(404);
    expect(await response.text()).not.toBe(servedIndex);
  });
});
