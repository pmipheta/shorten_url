import express from "express";
import pg from "pg";
import Redis from "ioredis";
import { nanoid } from "nanoid";
import { metricsHandler, metricsMiddleware } from "./metrics.js";

const PORT = Number(process.env.PORT || 3000);

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));
app.use(metricsMiddleware);
app.get("/metrics", metricsHandler);

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
});

const redis = new Redis(process.env.REDIS_URL, {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});

redis.on("error", (error) => {
  console.error("[redis]", error.message);
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const LANDING_PAGE = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>shorten.url</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      background: #0b1020; color: #e8ecf8; padding: 24px;
    }
    main { width: min(560px, 100%); }
    h1 { font-size: clamp(2rem, 6vw, 3rem); margin: 0 0 8px; letter-spacing: -0.03em; }
    p.sub { color: #9aa4c2; margin: 0 0 24px; }
    form { display: flex; gap: 8px; flex-wrap: wrap; }
    input {
      flex: 1 1 260px; padding: 14px 16px; border-radius: 12px;
      border: 1px solid #26314f; background: #121a30; color: inherit; font-size: 1rem;
    }
    input:focus { outline: 2px solid #4f7cff; outline-offset: 1px; }
    button {
      padding: 14px 20px; border-radius: 12px; border: 0; cursor: pointer;
      background: #4f7cff; color: #fff; font-size: 1rem; font-weight: 600;
    }
    button:hover { background: #3f68e0; }
    #out { margin-top: 20px; min-height: 28px; word-break: break-all; }
    #out a { color: #7ea2ff; font-weight: 600; }
    .err { color: #ff8f8f; }
    footer { margin-top: 40px; color: #5d6784; font-size: 0.85rem; }
  </style>
</head>
<body>
  <main>
    <h1>shorten.url</h1>
    <p class="sub">วางลิงก์ยาว ๆ แล้วกดย่อ</p>
    <form id="form">
      <input id="url" type="url" placeholder="https://example.com/very/long/link" required />
      <button type="submit">ย่อลิงก์</button>
    </form>
    <p id="out"></p>
    <footer>PostgreSQL + Redis + Docker</footer>
  </main>
  <script>
    const form = document.getElementById('form');
    const out = document.getElementById('out');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      out.className = '';
      out.textContent = 'กำลังสร้าง...';

      try {
        const response = await fetch('/shorten', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: document.getElementById('url').value })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'ไม่สำเร็จ');

        const link = document.createElement('a');
        link.href = data.short;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = data.short;

        out.textContent = 'ลิงก์สั้น: ';
        out.appendChild(link);
      } catch (error) {
        out.className = 'err';
        out.textContent = 'ผิดพลาด: ' + error.message;
      }
    });
  </script>
</body>
</html>`;

app.get("/", (_req, res) => {
  res.type("html").send(LANDING_PAGE);
});

app.get("/health", async (_req, res) => {
  const checks = { db: false, redis: false };

  try {
    await pool.query("SELECT 1");
    checks.db = true;
  } catch (error) {
    console.error("[health] db:", error.message);
  }

  try {
    await redis.ping();
    checks.redis = true;
  } catch (error) {
    console.error("[health] redis:", error.message);
  }

  const ok = checks.db;
  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    db: checks.db,
    redis: checks.redis,
    uptime: Math.round(process.uptime()),
  });
});

app.post("/shorten", async (req, res) => {
  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";

  if (!url) {
    return res.status(400).json({ error: "ต้องส่ง url มาด้วย" });
  }
  if (!isHttpUrl(url)) {
    return res.status(400).json({ error: "url ต้องขึ้นต้นด้วย http:// หรือ https://" });
  }
  if (url.length > 2048) {
    return res.status(400).json({ error: "url ยาวเกินไป" });
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = nanoid(7);

    try {
      await pool.query("INSERT INTO links (code, url) VALUES ($1, $2)", [code, url]);
      const base = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
      return res.status(201).json({ code, short: `${base}/${code}` });
    } catch (error) {
      if (error.code === "23505") continue; // รหัสซ้ำ ลองใหม่
      console.error("[shorten]", error);
      return res.status(500).json({ error: "บันทึกไม่สำเร็จ" });
    }
  }

  return res.status(500).json({ error: "สร้างรหัสไม่สำเร็จ ลองใหม่อีกครั้ง" });
});

app.get("/:code", async (req, res) => {
  const { code } = req.params;

  if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) {
    return res.status(400).send("รหัสไม่ถูกต้อง");
  }

  let target = null;

  try {
    target = await redis.get(code);
  } catch {
    // Redis ล่มก็ยังทำงานต่อได้ด้วย DB
  }

  if (!target) {
    try {
      const { rows } = await pool.query("SELECT url FROM links WHERE code = $1", [code]);
      if (rows.length === 0) {
        return res.status(404).send("ไม่พบลิงก์นี้");
      }

      target = rows[0].url;

      try {
        await redis.set(code, target, "EX", 3600);
      } catch {
        // cache ไม่สำเร็จก็ไม่เป็นไร
      }
    } catch (error) {
      console.error("[redirect]", error);
      return res.status(500).send("เกิดข้อผิดพลาด");
    }
  }

  return res.redirect(302, target);
});

app.use((_req, res) => {
  res.status(404).send("ไม่พบหน้าที่ต้องการ");
});

async function initDatabase() {
  const maxAttempts = 30;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS links (
          code       TEXT PRIMARY KEY,
          url        TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      console.log("[init] database ready");
      return;
    } catch (error) {
      console.error(`[init] database not ready (${attempt}/${maxAttempts}): ${error.message}`);
      await sleep(2000);
    }
  }

  throw new Error("database ไม่พร้อมหลังจากรอแล้ว");
}

async function start() {
  await initDatabase();

  const server = app.listen(PORT, () => {
    console.log(`[app] listening on :${PORT}`);
  });

  const shutdown = (signal) => {
    console.log(`[app] received ${signal}, shutting down...`);

    server.close(async () => {
      try {
        await pool.end();
        await redis.quit();
      } finally {
        process.exit(0);
      }
    });

    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((error) => {
  console.error("[app] failed to start:", error);
  process.exit(1);
});
