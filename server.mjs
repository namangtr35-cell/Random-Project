import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { gatherMultiSourceEvidence } from "./sourcesEngine.mjs";
import { analyzeBusinessIdea } from "./analysisEngine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_VERCEL ? path.join(os.tmpdir(), "venturelens-data") : path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");
const PORT = Number(process.env.PORT || 3000);

// In-memory fallback store so serverless / read-only environments never crash
let memoryStore = { users: [], sessions: {}, reports: [] };

function ensureDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function loadStore() {
  try {
    if (!ensureDataDir()) return memoryStore;
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(memoryStore, null, 2));
      return memoryStore;
    }
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    memoryStore = {
      users: Array.isArray(parsed?.users) ? parsed.users : [],
      sessions: parsed?.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
      reports: Array.isArray(parsed?.reports) ? parsed.reports : []
    };
    return memoryStore;
  } catch {
    return memoryStore;
  }
}

function saveStore(store) {
  memoryStore = store;
  try {
    if (ensureDataDir()) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
    }
  } catch {
    // Keep updated in memoryStore if filesystem write is unavailable
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || "").split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  return keyBuf.length === derived.length && crypto.timingSafeEqual(derived, keyBuf);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === "string") {
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch {
        return Promise.reject(new Error("Invalid JSON"));
      }
    }
    if (typeof req.body === "object" && req.body !== null) {
      return Promise.resolve(req.body);
    }
  }

  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function getAuthUser(req, store) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !store.sessions[token]) return null;
  const userId = store.sessions[token];
  const user = store.users.find((u) => u.id === userId);
  if (!user) return null;
  return { user, token };
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function serveStatic(req, res, pathname) {
  const safePath = path.normalize(pathname === "/" ? "/index.html" : pathname).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const indexPath = path.join(PUBLIC_DIR, "index.html");
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(indexPath).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(fullPath).pipe(res);
}

export async function handleRequest(req, res) {
  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = parsedUrl.pathname;

  try {
    if (pathname === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, { ok: true, status: "healthy" });
    }

    if (pathname === "/api/auth/register" && req.method === "POST") {
      const { name, email, password } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      const cleanName = String(name || "").trim();
      if (!cleanName || !cleanEmail.includes("@") || String(password || "").length < 6) {
        return sendJson(res, 400, { error: "Please provide a name, valid email, and password (6+ chars)." });
      }
      const store = loadStore();
      if (store.users.some((u) => u.email === cleanEmail)) {
        return sendJson(res, 409, { error: "An account with this email already exists. Please sign in." });
      }
      const user = {
        id: crypto.randomUUID(),
        name: cleanName,
        email: cleanEmail,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString()
      };
      const token = crypto.randomBytes(24).toString("hex");
      store.users.push(user);
      store.sessions[token] = user.id;
      saveStore(store);
      return sendJson(res, 201, {
        token,
        user: { id: user.id, name: user.name, email: user.email }
      });
    }

    if (pathname === "/api/auth/login" && req.method === "POST") {
      const { email, password } = await readJsonBody(req);
      const cleanEmail = String(email || "").trim().toLowerCase();
      const store = loadStore();
      const user = store.users.find((u) => u.email === cleanEmail);
      if (!user || !verifyPassword(String(password || ""), user.passwordHash)) {
        return sendJson(res, 401, { error: "Invalid email or password." });
      }
      const token = crypto.randomBytes(24).toString("hex");
      store.sessions[token] = user.id;
      saveStore(store);
      return sendJson(res, 200, {
        token,
        user: { id: user.id, name: user.name, email: user.email }
      });
    }

    if (pathname === "/api/auth/me" && req.method === "GET") {
      const store = loadStore();
      const auth = getAuthUser(req, store);
      if (!auth) return sendJson(res, 401, { error: "Not signed in" });
      return sendJson(res, 200, {
        user: { id: auth.user.id, name: auth.user.name, email: auth.user.email }
      });
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      const store = loadStore();
      const auth = getAuthUser(req, store);
      if (auth) {
        delete store.sessions[auth.token];
        saveStore(store);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/analyze" && req.method === "POST") {
      const body = await readJsonBody(req);
      const idea = String(body.idea || "").trim();
      const title = String(body.title || "").trim();
      const marketType = String(body.marketType || "B2B");
      const stage = String(body.stage || "concept");
      const geminiApiKey = String(body.geminiApiKey || "").trim();

      if (idea.length < 12) {
        return sendJson(res, 400, {
          error: "Please describe your business idea in at least a sentence (12+ characters) so we can research it across 20+ sources."
        });
      }

      const evidence = await gatherMultiSourceEvidence(title, idea);
      const analysis = await analyzeBusinessIdea({
        title,
        idea,
        marketType,
        stage,
        evidence,
        geminiApiKey
      });

      const report = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        input: { title, idea, marketType, stage },
        analysis,
        evidence
      };

      const store = loadStore();
      const auth = getAuthUser(req, store);
      if (auth) {
        store.reports.unshift({
          ...report,
          userId: auth.user.id
        });
        // Cap stored reports per store to avoid unbounded growth
        store.reports = store.reports.slice(0, 100);
        saveStore(store);
      }

      return sendJson(res, 200, { report, savedToAccount: Boolean(auth) });
    }

    if (pathname === "/api/history" && req.method === "GET") {
      const store = loadStore();
      const auth = getAuthUser(req, store);
      if (!auth) return sendJson(res, 401, { error: "Sign in to access saved evaluations." });
      const items = store.reports
        .filter((r) => r.userId === auth.user.id)
        .map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          ideaTitle: r.analysis.ideaTitle,
          successScore: r.analysis.successPrediction.score,
          societalScore: r.analysis.societalWorth.score,
          worthSolvingScore: r.analysis.worthSolving.score,
          totalSources: r.evidence.totalSources,
          report: r
        }));
      return sendJson(res, 200, { items });
    }

    if (pathname.startsWith("/api/history/") && req.method === "DELETE") {
      const id = pathname.slice("/api/history/".length);
      const store = loadStore();
      const auth = getAuthUser(req, store);
      if (!auth) return sendJson(res, 401, { error: "Unauthorized" });
      store.reports = store.reports.filter((r) => !(r.id === id && r.userId === auth.user.id));
      saveStore(store);
      return sendJson(res, 200, { ok: true });
    }

    serveStatic(req, res, pathname);
  } catch (err) {
    console.error("Server error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
}

export default handleRequest;

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, () => {
    console.log(`VentureLens AI running at http://localhost:${PORT}`);
  });
}
