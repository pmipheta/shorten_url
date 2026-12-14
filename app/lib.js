export const MAX_URL_LENGTH = 2048;
export const CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

export function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateUrlInput(raw) {
  const url = typeof raw === "string" ? raw.trim() : "";

  if (!url) {
    return { ok: false, error: "ต้องส่ง url มาด้วย" };
  }
  if (!isHttpUrl(url)) {
    return { ok: false, error: "url ต้องขึ้นต้นด้วย http:// หรือ https://" };
  }
  if (url.length > MAX_URL_LENGTH) {
    return { ok: false, error: "url ยาวเกินไป" };
  }

  return { ok: true, url };
}

export function isValidCode(code) {
  return typeof code === "string" && CODE_PATTERN.test(code);
}

export function formatShortUrl(base, code) {
  return `${String(base).replace(/\/+$/, "")}/${code}`;
}
