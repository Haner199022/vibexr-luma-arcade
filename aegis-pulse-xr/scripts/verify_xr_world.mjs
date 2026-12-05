/**
 * AEGIS PULSE XR — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Fixed Chrome debug port: 9223 | User data dir: /tmp/aegis-chrome-${Date.now()}
 * Drives REAL mouse move/click & keyboard events to test Bullet-Time, Kinetic Parry,
 * AEGIS NOVA Pulse, Boss Wave, Idempotent Reload, and VITURE OST Optical Mode.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/aegis-pulse-xr";
const ARTIFACT_OUT = path.join(PROJ_DIR, "test-artifacts");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEBUG_PORT = 9223;

fs.mkdirSync(ARTIFACT_OUT, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      const rel = cleanUrl === "/" ? "index.html" : cleanUrl.replace(/^\/+/, "");
      const full = path.join(PROJ_DIR, rel);
      if (!full.startsWith(PROJ_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function verifyFrameworkByteIdentical() {
  const raw = fs.readFileSync(path.join(PROJ_DIR, "framework_raw.html"), "utf-8");
  const cur = fs.readFileSync(path.join(PROJ_DIR, "index.html"), "utf-8");
  const re = /(<script type="module">\s*\/\/ VibeXR Interaction Framework[\s\S]*?<\/script>)/;
  const m1 = raw.match(re);
  const m2 = cur.match(re);
  if (!m1 || !m2) throw new Error("Framework script block missing");
  const h1 = crypto.createHash("sha256").update(m1[1]).digest("hex");
  const h2 = crypto.createHash("sha256").update(m2[1]).digest("hex");
  if (h1 !== h2) throw new Error(`Framework script mutated! ${h1} !== ${h2}`);
  console.log(`PASS framework-byte-identical sha256=${h1.slice(0, 16)}`);
}

async function launchChrome(port) {
  const userDataDir = `/tmp/aegis-chrome-${Date.now()}`;
  const proc = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu-sandbox",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1280,720",
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let targetWs = null;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 150));
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) {
        targetWs = page.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {}
  }
  if (!targetWs) {
    proc.kill("SIGKILL");
    throw new Error(`Failed to connect to Chrome DevTools on port ${port}`);
  }
  return { proc, targetWs, userDataDir };
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (e) => reject(e));
      this.ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message));
          else res(msg.result);
        } else if (msg.method) {
          if (msg.method === "Runtime.exceptionThrown") {
            const d = msg.params.exceptionDetails;
            this.pageErrors.push(d.exception?.description || d.text);
          } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
            const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
            if (!txt.includes("favicon-64.png")) this.consoleErrors.push(txt);
          }
        }
      });
    });
  }
  send(method, params = {}) {
    return new Promise((res, rej) => {
      const id = ++this.id;
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error("Eval exception: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    }
    return r.result?.value;
  }
  async realMove(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  }
  async realClick(x, y) {
    await this.realMove(x, y);
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await this.stepFrames(3);
  }
  async realKey(key, code, keyCode) {
    await this.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: keyCode ?? key.charCodeAt(0),
      nativeVirtualKeyCode: keyCode ?? key.charCodeAt(0),
    });
    await this.stepFrames(1);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: keyCode ?? key.charCodeAt(0),
      nativeVirtualKeyCode: keyCode ?? key.charCodeAt(0),
    });
    await this.stepFrames(2);
  }
  async stepFrames(n = 1, stepMs = 31) {
    return this.eval(`(() => {
      const { app } = window.VXR;
      for (let i = 0; i < ${n}; i++) {
        app.last = performance.now() - ${stepMs};
        app._loop(0, null);
      }
      return true;
    })()`);
  }
  async screenshot(filename) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    const out = path.join(ARTIFACT_OUT, filename);
    fs.writeFileSync(out, Buffer.from(data, "base64"));
    console.log(`  [Screenshot] ${out}`);
    return out;
  }
  close() {
    try { this.ws?.close(); } catch (_) {}
  }
}

let passed = 0;
let failed = 0;
function assert(name, cond, info = "") {
  if (cond) {
    passed++;
    console.log(`PASS ${name}${info ? " — " + info : ""}`);
  } else {
    failed++;
    console.error(`FAIL ${name}${info ? " — " + info : ""}`);
  }
}

async function waitForWorldReady(cdp) {
  for (let i = 0; i < 120; i++) {
    const ready = await cdp.eval(`Boolean(window.VXR && window.VXR.app && window.__AEGIS_XR__ && window.VXR.app.worlds.current?.id === "aegis-pulse-xr")`);
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(6);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for AegisPulseXR world to initialize");
}

async function projectObject(cdp, name) {
  return cdp.eval(`(() => {
    const { app, THREE: T } = window.VXR;
    const obj = app.worlds.ctx.root.getObjectByName(${JSON.stringify(name)});
    if (!obj) return { found: false };
    obj.updateWorldMatrix(true, false);
    const wp = obj.getWorldPosition(new T.Vector3());
    const v = wp.clone().project(app.camera);
    const r = app.renderer.domElement.getBoundingClientRect();
    const x = r.left + (v.x + 1) * 0.5 * r.width;
    const y = r.top + (1 - v.y) * 0.5 * r.height;
    return { found: true, x, y, inside: x >= 0 && x <= r.width && y >= 0 && y <= r.height };
  })()`);
}

async function projectArenaLocal(cdp, lx, ly, lz) {
  return cdp.eval(`(() => {
    const { app, THREE: T } = window.VXR;
    const arena = window.__AEGIS_XR__.arenaRoot;
    arena.updateWorldMatrix(true, false);
    const wp = new T.Vector3(${lx}, ${ly}, ${lz}).applyMatrix4(arena.matrixWorld);
    const v = wp.project(app.camera);
    const r = app.renderer.domElement.getBoundingClientRect();
    return {
      x: r.left + (v.x + 1) * 0.5 * r.width,
      y: r.top + (1 - v.y) * 0.5 * r.height,
    };
  })()`);
}

async function main() {
  verifyFrameworkByteIdentical();
  const { server, port: httpPort } = await startStaticServer();
  const { proc, targetWs, userDataDir } = await launchChrome(DEBUG_PORT);
  const cdp = new CDPClient(targetWs);

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
    });

    const baseUrl = `http://127.0.0.1:${httpPort}/`;
    console.log(`\n=== 1. Boot, Framing & House UI Audit (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
      };
    })()`);
    assert("boot-world-id", boot.worldId === "aegis-pulse-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Verify 3D UI local Box3 zero overlap + on-screen + clear of left Entry Card (rules U18)
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__AEGIS_XR__;
      ui.panel.root.updateWorldMatrix(true, true);
      const boxes = [];
      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();
      const offscreen = [];
      const cardOverlap = [];
      for (const b of ui.allButtons) {
        b.base.geometry.computeBoundingBox();
        const box = b.base.geometry.boundingBox.clone().translate(b.root.position);
        boxes.push({ name: b.root.name, box });
        const wp = b.root.getWorldPosition(new T.Vector3()).project(app.camera);
        const cx = r.left + (wp.x + 1) * 0.5 * r.width;
        const cy = r.top + (1 - wp.y) * 0.5 * r.height;
        if (cx < 0 || cx > r.width || cy < 0 || cy > r.height) offscreen.push({ name: b.root.name, cx, cy });
        if (card && cx >= card.left && cx <= card.right && cy >= card.top && cy <= card.bottom) {
          cardOverlap.push(b.root.name);
        }
      }
      const overlaps = [];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].box, b = boxes[j].box;
          const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
          const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
          if (ox > 0.0005 && oy > 0.0005) overlaps.push(boxes[i].name + " <-> " + boxes[j].name);
        }
      }
      return { count: boxes.length, overlaps, offscreen, cardOverlap };
    })()`);
    assert("ui-buttons-zero-overlap", uiCheck.overlaps.length === 0, JSON.stringify(uiCheck.overlaps));
    assert("ui-buttons-all-onscreen", uiCheck.offscreen.length === 0, JSON.stringify(uiCheck.offscreen));
    assert("ui-buttons-clear-of-entry-card", uiCheck.cardOverlap.length === 0, JSON.stringify(uiCheck.cardOverlap));

    await cdp.screenshot("01_initial.png");

    // 2. Real Mouse Click Start -> Verify Bullet-Time Still Slowdown -> Real Mouse Parry Deflection & Kills!
    console.log("\n=== 2. Bullet-Time, Real-Mouse Kinetic Parry & AEGIS NOVA Verification ===");
    const pStart = await projectObject(cdp, "btn-start-wave");
    assert("btn-start-visible", pStart.found && pStart.inside, `(${pStart.x?.toFixed(0)}, ${pStart.y?.toFixed(0)})`);
    await cdp.realClick(pStart.x, pStart.y);

    // Move mouse to center shield neutral position, then stay STILL to enter Superhot Bullet-Time!
    const centerPt = await projectArenaLocal(cdp, 0, -0.02, -0.48);
    await cdp.realMove(centerPt.x, centerPt.y);
    await cdp.stepFrames(38, 31); // Still for ~1.18s -> timeScale drops cleanly to ~0.24x (< 0.40x)!

    const slowCheck = await cdp.eval(`({
      phase: window.__AEGIS_XR__.state.phase,
      timeScale: Number(window.__AEGIS_XR__.state.timeScale.toFixed(3)),
      enemies: window.__AEGIS_XR__.state.enemies.filter(e => e.alive).length,
    })`);
    assert("wave-1-started", slowCheck.phase === "wave" && slowCheck.enemies === 3, JSON.stringify(slowCheck));
    assert("bullet-time-engaged-when-still", slowCheck.timeScale < 0.40, `timeScale=${slowCheck.timeScale}`);

    // Actively steer the Aegis Shield via REAL mouseMoved events (Superhot flow: move briskly to advance time, snap onto bolt landing point to parry!)
    let parryShotTaken = false;
    let novaTriggered = false;
    let sweepTick = 0;

    for (let iter = 0; iter < 55; iter++) {
      const snap = await cdp.eval(`(() => {
        const s = window.__AEGIS_XR__.state;
        const incoming = s.bolts
          .filter(b => b.alive && !b.reflected && b.vz > 0.05)
          .sort((a, b) => b.z - a.z);
        const top = incoming[0];
        let pred = null;
        if (top) {
          const dtHit = Math.max(0, (-0.48 - top.z) / top.vz);
          pred = { x: top.x + top.vx * dtHit, y: top.y + top.vy * dtHit, z: top.z };
        }
        return {
          phase: s.phase,
          parryCount: s.parryCount,
          kills: s.kills,
          score: s.score,
          novaCharge: s.novaCharge,
          novaUsed: s.novaUsed,
          timeScale: Number(s.timeScale.toFixed(2)),
          reflectedCount: s.bolts.filter(b => b.alive && b.reflected).length,
          pred,
        };
      })()`);

      if (snap.phase === "wave_clear") {
        await cdp.stepFrames(50, 31);
        continue;
      }

      if (snap.pred) {
        if (snap.pred.z < -1.08) {
          // Bolt still far: sweep briskly around predicted intercept to keep time moving near 1.0x!
          sweepTick++;
          const offX = (sweepTick % 2 === 0 ? 1 : -1) * 0.13;
          const pt = await projectArenaLocal(cdp, Math.max(-0.22, Math.min(0.22, snap.pred.x + offX)), snap.pred.y, -0.48);
          await cdp.realMove(pt.x, pt.y);
          await cdp.stepFrames(4, 31);
        } else {
          // Bolt entering parry strike zone: snap dead-center on intercept point for kinetic Perfect Parry!
          const pt = await projectArenaLocal(cdp, snap.pred.x, snap.pred.y, -0.48);
          await cdp.realMove(pt.x, pt.y);
          await cdp.stepFrames(3, 31);
        }
      } else {
        // No active bolt yet: brisk left-right shield sweep accelerates time to ~1.0x so mechs fire promptly!
        sweepTick++;
        const sx = (sweepTick % 2 === 0 ? 1 : -1) * 0.18;
        const sy = Math.sin(sweepTick * 0.8) * 0.05;
        const pt = await projectArenaLocal(cdp, sx, sy, -0.48);
        await cdp.realMove(pt.x, pt.y);
        await cdp.stepFrames(4, 31);
      }

      const afterStep = await cdp.eval(`(() => {
        const s = window.__AEGIS_XR__.state;
        return {
          phase: s.phase,
          parryCount: s.parryCount,
          kills: s.kills,
          score: s.score,
          novaCharge: s.novaCharge,
          novaUsed: s.novaUsed,
          reflectedCount: s.bolts.filter(b => b.alive && b.reflected).length,
        };
      })()`);

      if (!parryShotTaken && afterStep.parryCount >= 1 && (afterStep.reflectedCount >= 1 || afterStep.kills >= 1)) {
        // Step 3 brief frames past the 60ms hit-stop so the cyan-gold counter-bolt visibly streaks mid-air toward the mech!
        await cdp.stepFrames(3, 31);
        await cdp.screenshot("02_parry_combat.png");
        parryShotTaken = true;
      }

      // Once 3 parries fill AEGIS NOVA charge, fire it with REAL Space key!
      if (!novaTriggered && afterStep.novaCharge >= 3 && afterStep.phase === "wave") {
        await cdp.realKey(" ", "Space", 32);
        await cdp.stepFrames(5, 31);
        novaTriggered = true;
      }

      if (afterStep.parryCount >= 3 && afterStep.kills >= 2 && novaTriggered) {
        console.log(`  [Combat Loop Done @ iter ${iter}]`, JSON.stringify(afterStep));
        break;
      }
    }

    if (!parryShotTaken) {
      await cdp.screenshot("02_parry_combat.png");
    }

    const combatStats = await cdp.eval(`(() => {
      const s = window.__AEGIS_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        parryCount: s.parryCount,
        kills: s.kills,
        score: s.score,
        novaUsed: s.novaUsed,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("real-mouse-parry-and-kills", combatStats.parryCount > 0 && combatStats.kills > 0 && combatStats.score > 0, JSON.stringify(combatStats));
    assert("aegis-nova-space-triggered", combatStats.novaUsed >= 1, `novaUsed=${combatStats.novaUsed}`);
    assert("perf-draw-calls-combat", combatStats.calls < 75, `calls=${combatStats.calls}`);
    assert("perf-triangles-combat", combatStats.tris < 140000, `tris=${combatStats.tris}`);
    assert("update-alive-after-combat", combatStats.updateAlive);

    // 3. Boss Wave (Wave 3 — Seraph Boss + 2 Striker Escorts + Triple Volley)
    console.log("\n=== 3. Boss Seraph Wave 3 Showcase & Combat Check ===");
    await cdp.realKey("3", "Digit3", 51);
    // Sweep shield briskly so Boss flies cleanly into star-gate & fires its triple crimson volley!
    for (let k = 0; k < 22; k++) {
      const pt = await projectArenaLocal(cdp, (k % 2 === 0 ? 1 : -1) * 0.17, Math.cos(k * 0.5) * 0.05, -0.48);
      await cdp.realMove(pt.x, pt.y);
      await cdp.stepFrames(4, 31);
      const bCnt = await cdp.eval(`window.__AEGIS_XR__.state.bolts.length`);
      if (bCnt >= 3) break;
    }
    const bossCheck = await cdp.eval(`(() => {
      const s = window.__AEGIS_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      const boss = s.enemies.find(e => e.type === "boss" && e.alive);
      return {
        waveIndex: s.waveIndex,
        hasBoss: Boolean(boss),
        bossHp: boss?.hp ?? 0,
        bolts: s.bolts.length,
        calls: r.calls,
        tris: r.triangles,
      };
    })()`);
    assert("boss-wave-3-active", bossCheck.waveIndex === 2 && bossCheck.hasBoss, JSON.stringify(bossCheck));
    assert("perf-boss-wave-within-budget", bossCheck.calls < 75 && bossCheck.tris < 140000, JSON.stringify(bossCheck));
    await cdp.screenshot("03_boss_wave.png");

    // 4. Idempotent Reload Test (simulates XR session start / 10-frame calibration reload!)
    console.log("\n=== 4. Idempotent Reload Verification ===");
    const beforeReload = await cdp.eval(`(() => {
      const s = window.__AEGIS_XR__.state;
      return { score: s.score, parryCount: s.parryCount, kills: s.kills, waveIndex: s.waveIndex, hp: s.hp };
    })()`);
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`(() => {
      const s = window.__AEGIS_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        score: s.score,
        parryCount: s.parryCount,
        kills: s.kills,
        waveIndex: s.waveIndex,
        hp: s.hp,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert(
      "reload-preserves-persistent-state",
      afterReload.score === beforeReload.score &&
        afterReload.parryCount === beforeReload.parryCount &&
        afterReload.kills === beforeReload.kills &&
        afterReload.waveIndex === beforeReload.waveIndex &&
        afterReload.hp === beforeReload.hp,
      JSON.stringify({ beforeReload, afterReload })
    );
    assert("reload-draw-calls-stable", afterReload.calls < 75 && afterReload.tris < 140000, `calls=${afterReload.calls}, tris=${afterReload.tris}`);
    assert("reload-update-alive", afterReload.updateAlive);

    // 5. VITURE Luma Ultra OST Optical Mode (?display=ost)
    console.log("\n=== 5. VITURE Luma Ultra OST Optical Mode Verification ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    // Start Wave 1 briefly in OST mode so screenshot showcases glowing armor + hex shield + laser lines on transparent black!
    const pStartOst = await projectObject(cdp, "btn-start-wave");
    await cdp.realClick(pStartOst.x, pStartOst.y);
    for (let k = 0; k < 8; k++) {
      const pt = await projectArenaLocal(cdp, (k % 2 === 0 ? 1 : -1) * 0.14, 0.0, -0.48);
      await cdp.realMove(pt.x, pt.y);
      await cdp.stepFrames(4, 31);
    }
    const ostInfo = await cdp.eval(`(() => {
      const a = window.__AEGIS_XR__;
      const { app } = window.VXR;
      return {
        ostMode: a.ostMode,
        displayKind: a.display.kind,
        backdropVisible: app.backdrop.visible,
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
      };
    })()`);
    assert("ost-mode-detected", ostInfo.ostMode === true && ostInfo.displayKind === "ost", JSON.stringify(ostInfo));
    assert("ost-backdrop-hidden", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));
    await cdp.screenshot("04_ost_mode.png");

    // 6. Zero Console & Page Errors
    assert("zero-console-errors", cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors));
    assert("zero-page-errors", cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));

    console.log(`\n=== GATE 2 SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
  } finally {
    cdp.close();
    try { proc.kill("SIGKILL"); } catch (_) {}
    try { server.closeAllConnections?.(); } catch (_) {}
    try { server.close(); } catch (_) {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL GATE 2 ERROR:", err);
  process.exit(1);
});
