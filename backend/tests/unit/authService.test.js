import { it, describe, expect } from "vitest";
import {
  generateRandomPassword,
  generateResetToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../../src/services/authService.js";

// Auth Service unite tests suite
describe("Auth service test", () => {
  it("hashes a password", async () => {
    const password = "secure-password";
    const passwordHash = await hashPassword(password);

    expect(passwordHash).not.toBe(password);
  });

  it("verifies the correct password", async () => {
    const password = "secure-password";
    const passwordHash = await hashPassword(password);

    await expect(verifyPassword(password, passwordHash)).resolves.toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const passwordHash = await hashPassword("secure-password");

    await expect(verifyPassword("wrong-password", passwordHash)).resolves.toBe(
      false,
    );
  });

  it("generates random password", () => {
    const randomPassword = generateRandomPassword();
    expect(randomPassword).toBeDefined();
    expect(randomPassword).toHaveLength(12);
    expect(randomPassword).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("generates a URL-safe reset token", () => {
    const resetToken = generateResetToken();

    expect(resetToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("hashes reset tokens consistently without exposing the token", () => {
    const token = "reset-token";
    const tokenHash = hashToken(token);

    expect(tokenHash).not.toBe(token);
    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).toBe(tokenHash);
    expect(hashToken("another-token")).not.toBe(tokenHash);
  });
});
