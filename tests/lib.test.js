import assert from "node:assert/strict";
import test from "node:test";

import {
  CODE_PATTERN,
  MAX_URL_LENGTH,
  formatShortUrl,
  isHttpUrl,
  isValidCode,
  validateUrlInput,
} from "../app/lib.js";

test("isHttpUrl accepts http and https", () => {
  assert.equal(isHttpUrl("http://example.com"), true);
  assert.equal(isHttpUrl("https://example.com/path?q=1"), true);
});

test("isHttpUrl rejects other schemes and garbage", () => {
  assert.equal(isHttpUrl("ftp://example.com"), false);
  assert.equal(isHttpUrl("javascript:alert(1)"), false);
  assert.equal(isHttpUrl("example.com"), false);
  assert.equal(isHttpUrl(""), false);
  assert.equal(isHttpUrl(null), false);
});

test("validateUrlInput rejects empty or non-string input", () => {
  assert.deepEqual(validateUrlInput(""), { ok: false, error: "ต้องส่ง url มาด้วย" });
  assert.deepEqual(validateUrlInput("   "), { ok: false, error: "ต้องส่ง url มาด้วย" });
  assert.equal(validateUrlInput(undefined).ok, false);
  assert.equal(validateUrlInput(42).ok, false);
});

test("validateUrlInput trims and returns the cleaned url", () => {
  const result = validateUrlInput("  https://example.com/a  ");

  assert.equal(result.ok, true);
  assert.equal(result.url, "https://example.com/a");
});

test("validateUrlInput rejects non-http schemes", () => {
  const result = validateUrlInput("mailto:someone@example.com");

  assert.equal(result.ok, false);
  assert.match(result.error, /http/);
});

test("validateUrlInput enforces the maximum length", () => {
  const tooLong = `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`;
  const result = validateUrlInput(tooLong);

  assert.equal(result.ok, false);
  assert.equal(result.error, "url ยาวเกินไป");
});

test("validateUrlInput accepts a url exactly at the limit", () => {
  const prefix = "https://example.com/";
  const exact = prefix + "a".repeat(MAX_URL_LENGTH - prefix.length);

  assert.equal(validateUrlInput(exact).ok, true);
});

test("isValidCode accepts nanoid-style codes and rejects bad input", () => {
  assert.equal(isValidCode("AbC123_-"), true);
  assert.equal(isValidCode("a".repeat(32)), true);
  assert.equal(isValidCode("a".repeat(33)), false);
  assert.equal(isValidCode("has space"), false);
  assert.equal(isValidCode("../etc/passwd"), false);
  assert.equal(isValidCode(""), false);
  assert.equal(isValidCode(123), false);
});

test("CODE_PATTERN matches the guard used by the redirect route", () => {
  assert.equal(CODE_PATTERN.test("abc123"), true);
  assert.equal(CODE_PATTERN.test("abc/123"), false);
});

test("formatShortUrl joins base and code without duplicate slashes", () => {
  assert.equal(formatShortUrl("https://s.example.com", "abc123"), "https://s.example.com/abc123");
  assert.equal(formatShortUrl("https://s.example.com/", "abc123"), "https://s.example.com/abc123");
  assert.equal(formatShortUrl("https://s.example.com///", "abc123"), "https://s.example.com/abc123");
});
