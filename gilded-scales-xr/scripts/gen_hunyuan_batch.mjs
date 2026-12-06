#!/usr/bin/env node
/**
 * Hunyuan 3D Batch Generator for Gilded Scales V2 (gilded-scales-xr)
 * - Reads credentials strictly from ~/.hunyuan3d.env (never logs secret values)
 * - Primary engine (A1): Tencent Cloud Native AI3D API (ai3d.tencentcloudapi.com, TC3-HMAC-SHA256)
 *     -> Uses CAM SecretId (AKID...) + SecretKey
 *     -> Directly consumes prepaid "混元生3D-预付费包" credits!
 *     -> SubmitHunyuanTo3DProJob (Model="3.1", EnablePBR=true, FaceCount)
 * - Secondary engine (A2): Tencent TokenHub Bearer API Key (sk-...)
 * - Auto-retries transient TLS/ECONNRESET resets & JobNumExceed concurrency limits
 * - Resumable: skips valid existing GLBs (>50 KB) unless --force
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import https from "node:https";
import http from "node:http";

const ROOT = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/gilded-scales-xr";
const CONCEPTS_DIR = path.join(ROOT, "concepts");
const RAW_DIR = path.join(ROOT, "assets", "hunyuan_raw");

const ASSETS = [
  { id: "alchemy_bell",    concept: "01_alchemy_bell.jpg",    faces: 80000 },
  { id: "arbiter_mask",    concept: "02_arbiter_mask.jpg",    faces: 100000 },
  { id: "brass_scales",    concept: "03_brass_scales.jpg",    faces: 100000 },
  { id: "brazier_urn",     concept: "04_brazier_urn.jpg",     faces: 80000 },
  { id: "obsidian_target", concept: "05_obsidian_target.jpg", faces: 60000 },
  { id: "blood_amber",     concept: "06_blood_amber.jpg",     faces: 60000 },
  { id: "gold_weight",     concept: "07_gold_weight.jpg",     faces: 50000 },
  { id: "relic_hourglass", concept: "08_relic_hourglass.jpg", faces: 70000 },
  { id: "relic_astrolabe", concept: "09_relic_astrolabe.jpg", faces: 70000 },
  { id: "relic_flask",     concept: "10_relic_flask.jpg",     faces: 70000 },
  { id: "relic_raven",     concept: "11_relic_raven.jpg",     faces: 90000 },
  { id: "relic_prism",     concept: "12_relic_prism.jpg",     faces: 60000 },
  { id: "relic_chalice",   concept: "13_relic_chalice.jpg",   faces: 80000 },
  { id: "curse_chain",     concept: "14_curse_chain.jpg",     faces: 70000 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadEnv() {
  const p = path.join(os.homedir(), ".hunyuan3d.env");
  if (!fs.existsSync(p)) throw new Error("Missing ~/.hunyuan3d.env");
  const out = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#") || !s.includes("=")) continue;
    const idx = s.indexOf("=");
    out[s.slice(0, idx).trim()] = s.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

function rawHttpRequest(urlStr, { method = "GET", headers = {}, body = null, timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "http:" ? http : https;
    const bodyBuf = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(body, "utf8");
    const reqHeaders = {
      Connection: "close",
      ...headers,
      ...(bodyBuf ? { "Content-Length": String(bodyBuf.length) } : {}),
    };
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (u.protocol === "http:" ? 80 : 443),
        path: u.pathname + u.search,
        method,
        headers: reqHeaders,
        agent: false, // Force fresh TCP/TLS socket per try (bypasses dead Clash pool routes)
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          // Handle 301/302/307/308 redirects for COS GLB downloads
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
            const nextUrl = new URL(res.headers.location, urlStr).toString();
            rawHttpRequest(nextUrl, { method: "GET", headers: { "User-Agent": "GildedScalesXR/2.0" }, timeoutMs })
              .then(resolve)
              .catch(reject);
            return;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, buffer: buf });
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("SOCKET_TIMEOUT")));
    req.on("error", reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function requestWithRetry(urlStr, options, maxAttempts = 24, timeoutMs = 20000) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await rawHttpRequest(urlStr, { ...options, timeoutMs });
    } catch (err) {
      lastErr = err;
      const code = err?.code || err?.message || "";
      if (attempt < maxAttempts) {
        await sleep(Math.min(2500, 350 * attempt));
        continue;
      }
      throw new Error(`Network failed after ${maxAttempts} tries (${code})`);
    }
  }
  throw lastErr;
}

function hmacSha256(key, msg) {
  return crypto.createHmac("sha256", key).update(msg, "utf8").digest();
}

async function tc3Request(secretId, secretKey, action, payload, { region = "ap-guangzhou", timeoutMs = 60000 } = {}) {
  const host = "ai3d.tencentcloudapi.com";
  const service = "ai3d";
  const version = "2025-05-13";
  const ts = Math.floor(Date.now() / 1000);
  const date = new Date(ts * 1000).toISOString().slice(0, 10);
  const ct = "application/json; charset=utf-8";
  const body = JSON.stringify(payload);
  const hashedPayload = crypto.createHash("sha256").update(body, "utf8").digest("hex");
  const canonicalHeaders = `content-type:${ct}\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalReq = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${hashedPayload}`;
  const credScope = `${date}/${service}/tc3_request`;
  const hashedCanonical = crypto.createHash("sha256").update(canonicalReq, "utf8").digest("hex");
  const stringToSign = `TC3-HMAC-SHA256\n${ts}\n${credScope}\n${hashedCanonical}`;

  const secretDate = hmacSha256("TC3" + secretKey, date);
  const secretService = hmacSha256(secretDate, service);
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const sig = crypto.createHmac("sha256", secretSigning).update(stringToSign, "utf8").digest("hex");
  const auth = `TC3-HMAC-SHA256 Credential=${secretId}/${credScope}, SignedHeaders=${signedHeaders}, Signature=${sig}`;

  const resp = await requestWithRetry(`https://${host}/`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "Content-Type": ct,
      Host: host,
      "X-TC-Action": action,
      "X-TC-Timestamp": String(ts),
      "X-TC-Version": version,
      "X-TC-Region": region,
      "User-Agent": "GildedScalesXR/2.0",
    },
    body,
  }, 24, timeoutMs);

  const txt = resp.buffer.toString("utf8");
  let json;
  try { json = JSON.parse(txt); } catch { throw new Error(`Invalid JSON (HTTP ${resp.status}): ${txt.slice(0, 240)}`); }
  return json.Response || json;
}

function findGlbUrl(obj) {
  if (typeof obj === "string") {
    return obj.startsWith("http") && obj.toLowerCase().includes(".glb") ? obj : "";
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (item && typeof item === "object") {
        const t = String(item.Type || item.type || "").toLowerCase();
        const u = item.Url || item.url || "";
        if (t === "glb" && u.startsWith("http")) return u;
      }
    }
    for (const item of obj) {
      const f = findGlbUrl(item);
      if (f) return f;
    }
    return "";
  }
  if (obj && typeof obj === "object") {
    for (const k of ["ResultFile3Ds", "data", "Url", "url"]) {
      if (k in obj) {
        const f = findGlbUrl(obj[k]);
        if (f) return f;
      }
    }
    for (const v of Object.values(obj)) {
      const f = findGlbUrl(v);
      if (f) return f;
    }
  }
  return "";
}

function findPreviewUrl(obj) {
  if (!obj || typeof obj !== "object") return "";
  if (Array.isArray(obj)) {
    for (const x of obj) {
      const f = findPreviewUrl(x);
      if (f) return f;
    }
    return "";
  }
  for (const k of ["PreviewImageUrl", "preview_image_url", "thumbnail", "thumbnail_url"]) {
    if (typeof obj[k] === "string" && obj[k].startsWith("http")) return obj[k];
  }
  for (const v of Object.values(obj)) {
    const f = findPreviewUrl(v);
    if (f) return f;
  }
  return "";
}

async function downloadFile(url, outPath) {
  const resp = await requestWithRetry(url, { method: "GET", headers: { "User-Agent": "GildedScalesXR/2.0" } }, 20, 120000);
  if (resp.status < 200 || resp.status >= 300) throw new Error(`Download HTTP ${resp.status} for ${path.basename(outPath)}`);
  const buf = resp.buffer;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buf);
  return buf.length;
}

async function generateViaTencentAI3D(secretId, secretKey, asset, outGlb, outPreview) {
  const imgPath = path.join(CONCEPTS_DIR, asset.concept);
  const b64 = fs.readFileSync(imgPath).toString("base64");

  const payload = {
    Model: "3.1",
    ImageBase64: b64,
    EnablePBR: true,
    FaceCount: asset.faces,
  };

  const jobsFile = path.join(RAW_DIR, "jobs_state.json");
  let jobsMap = {};
  try { jobsMap = JSON.parse(fs.readFileSync(jobsFile, "utf8")); } catch {}
  let jobId = jobsMap[asset.id] || "";
  let lastErr = "";

  if (jobId) {
    console.log(`[${asset.id}] Resuming existing JobId=${jobId}`);
  } else {
    for (let attempt = 1; attempt <= 24; attempt++) {
      const body = await tc3Request(secretId, secretKey, "SubmitHunyuanTo3DProJob", payload, { timeoutMs: 30000 });
      if (body.Error) {
        const code = String(body.Error.Code || "");
        const msg = String(body.Error.Message || "");
        const full = `${code}: ${msg}`;
        if (full.includes("JobNumExceed") || code.includes("LimitExceeded") || msg.includes("任务上限") || code.includes("RequestLimitExceeded")) {
          console.log(`[${asset.id}] Rate/concurrency limit (${code}), waiting 12s (attempt ${attempt})...`);
          await sleep(12000);
          continue;
        }
        if ("FaceCount" in payload && (msg.includes("FaceCount") || code.includes("InvalidParameter"))) {
          console.log(`[${asset.id}] Stripping FaceCount due to: ${full}`);
          delete payload.FaceCount;
          continue;
        }
        if ("Model" in payload && (msg.includes("Model") || code.includes("InvalidParameter"))) {
          console.log(`[${asset.id}] Falling back from Model=3.1 due to: ${full}`);
          delete payload.Model;
          continue;
        }
        lastErr = full;
        break;
      }
      if (body.JobId) {
        jobId = String(body.JobId);
        try {
          let cur = {};
          try { cur = JSON.parse(fs.readFileSync(jobsFile, "utf8")); } catch {}
          cur[asset.id] = jobId;
          fs.writeFileSync(jobsFile, JSON.stringify(cur, null, 2));
        } catch {}
        console.log(`[${asset.id}] Submitted Tencent AI3D Pro (Model=${payload.Model || "default"}) -> JobId=${jobId}`);
        break;
      }
      lastErr = `No JobId returned: ${JSON.stringify(body).slice(0, 240)}`;
      break;
    }
  }

  if (!jobId) {
    throw new Error(`[${asset.id}] SubmitHunyuanTo3DProJob failed: ${lastErr}`);
  }

  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    await sleep(5000);
    let q;
    try {
      q = await tc3Request(secretId, secretKey, "QueryHunyuanTo3DProJob", { JobId: jobId }, { timeoutMs: 45000 });
    } catch (e) {
      console.log(`[${asset.id}] query transient error: ${e.message}`);
      continue;
    }
    if (q.Error) {
      const code = String(q.Error.Code || "");
      if (code.includes("RequestLimitExceeded")) {
        await sleep(4000);
        continue;
      }
      throw new Error(`[${asset.id}] Query error: ${code}: ${q.Error.Message}`);
    }
    const status = String(q.Status || "").toUpperCase();
    if (status === "DONE") {
      const glbUrl = findGlbUrl(q.ResultFile3Ds || q);
      if (!glbUrl) {
        throw new Error(`[${asset.id}] DONE but no GLB URL found: ${JSON.stringify(q).slice(0, 300)}`);
      }
      const nbytes = await downloadFile(glbUrl, outGlb);
      const prevUrl = findPreviewUrl(q.ResultFile3Ds || q);
      let prevSaved = false;
      if (prevUrl) {
        try {
          await downloadFile(prevUrl, outPreview);
          prevSaved = true;
        } catch {}
      }
      console.log(`[${asset.id}] DONE! raw GLB ${(nbytes / 1024).toFixed(1)} KB | preview=${prevSaved}`);
      return { id: asset.id, ok: true, provider: "tencent_ai3d/pro-3.1", jobId, bytes: nbytes, preview: prevSaved };
    }
    if (status === "FAIL") {
      throw new Error(`[${asset.id}] Job FAILED: ${q.ErrorCode || ""} ${q.ErrorMessage || ""}`.trim());
    }
  }
  throw new Error(`[${asset.id}] Poll timeout (600s, JobId=${jobId})`);
}

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf("--only");
  const onlySet = onlyIdx >= 0 ? new Set(args[onlyIdx + 1].split(",")) : null;
  const concIdx = args.indexOf("--concurrency");
  const concurrency = concIdx >= 0 ? Math.max(1, parseInt(args[concIdx + 1], 10)) : 2;
  const force = args.includes("--force");

  const env = loadEnv();
  const sid = env.TENCENTCLOUD_SECRET_ID || env.TENCENT_SECRET_ID || "";
  const skey = env.TENCENTCLOUD_SECRET_KEY || env.TENCENT_SECRET_KEY || "";

  if (!sid || !skey || sid.startsWith("ak-") || skey.startsWith("sk-")) {
    throw new Error(
      "检测到当前 ~/.hunyuan3d.env 为 TokenHub 的 ak-/sk- 凭证，而非腾讯云 CAM 的 SecretId (AKID...) / SecretKey。请从 https://console.cloud.tencent.com/cam/capi 填入 CAM 密钥以直扣混元生3D预付费积分包。"
    );
  }

  // Zero-credit preflight auth verification
  const probe = await tc3Request(sid, skey, "QueryHunyuanTo3DProJob", { JobId: "0" });
  const pCode = String(probe?.Error?.Code || "");
  if (pCode.startsWith("AuthFailure") || pCode.includes("Unauthorized")) {
    throw new Error(`CAM 鉴权校验失败 (${pCode}): ${probe?.Error?.Message || ""}`);
  }
  console.log(`Preflight CAM TC3 Auth PASSED (probe code=${pCode || "OK"}). Starting batch...`);

  const queue = ASSETS.filter((a) => !onlySet || onlySet.has(a.id));
  console.log(`Queue: ${queue.length} assets, concurrency=${concurrency}, rawDir=${RAW_DIR}`);

  const results = [];
  let cursor = 0;

  async function worker(wid) {
    while (true) {
      const idx = cursor++;
      if (idx >= queue.length) return;
      const asset = queue[idx];
      const outGlb = path.join(RAW_DIR, `${asset.id}.glb`);
      const outPrev = path.join(RAW_DIR, `${asset.id}_preview.png`);

      if (!force && fs.existsSync(outGlb) && fs.statSync(outGlb).size > 50_000) {
        const sz = fs.statSync(outGlb).size;
        console.log(`[W${wid}][${asset.id}] SKIP (exists: ${(sz / 1024).toFixed(1)} KB)`);
        results.push({ id: asset.id, ok: true, skipped: true, bytes: sz });
        continue;
      }
      try {
        const r = await generateViaTencentAI3D(sid, skey, asset, outGlb, outPrev);
        results.push(r);
      } catch (e) {
        console.error(`[W${wid}][${asset.id}] ERROR: ${e.message}`);
        results.push({ id: asset.id, ok: false, error: e.message });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, (_, i) => worker(i + 1)));

  const summaryPath = path.join(RAW_DIR, "batch_report.json");
  fs.writeFileSync(summaryPath, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  const okCount = results.filter((r) => r.ok).length;
  console.log(`\n=== BATCH COMPLETE: ${okCount}/${results.length} OK ===`);
  if (okCount < results.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
