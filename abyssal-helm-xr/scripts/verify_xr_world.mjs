/**
 * ABYSSAL HELM XR — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Drives REAL mouse clicks & keyboard events:
 *   1. Framework SHA-256 byte-identical check
 *   2. Boot + Draw Calls < 75 + Tris < 140,000 + UI zero-overlap + all 4 panel corners inside 1280x720 + clear of Entry Card
 *   3. Push throttle lever (real click on ctrl-throttle-lever / key W -> throttleLevel > 0 & depth/distance advances)
 *   4. Trigger central sonar orb (real click on ctrl-sonar-orb / key Q -> sonarWaveActive & sonarCount > 0)
 *   5. Scan & capture all 3 bioluminescent leviathans via real clicks / Space (scannedCount === 3 & expeditionComplete === true)
 *   6. Idempotent app.worlds.reload() preserves expedition state & keeps draw calls stable
 *   7. VITURE Luma Ultra ?display=ost optical mode verification (backdrop hidden, ostMode === true)
 * Saves 4 HD verification screenshots to test-artifacts/:
 *   01_initial.png, 02_sonar_pulse.png, 03_whale_scanning.png, 04_ost_mode.png
 */
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/abyssal-helm-xr";
const ARTIFACT_OUT = path.join(PROJ_DIR, "test-artifacts");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function checkPortFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

async function pickDebugPort(preferred = 9233) {
  if (await checkPortFree(preferred)) return preferred;
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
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
  const userDataDir = `/tmp/abyssal-chrome-${Date.now()}`;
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
    throw new Error("Failed to connect to Chrome DevTools");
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
  async realClick(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await this.stepFrames(3);
  }
  async realKey(key, code) {
    const vkc = key === " " ? 32 : key.toUpperCase().charCodeAt(0);
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vkc });
    await this.stepFrames(2);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vkc });
    await this.stepFrames(2);
  }
  async stepFrames(n = 1) {
    return this.eval(`(() => {
      const { app } = window.VXR;
      for (let i = 0; i < ${n}; i++) {
        app.last = performance.now() - 1000 / 60;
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
    const ready = await cdp.eval(`Boolean(window.VXR && window.VXR.app && window.__ABYSSAL_XR__ && window.VXR.app.worlds.current?.id === "abyssal-helm-xr")`);
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(6);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for AbyssalHelmXR world to initialize");
}

async function projectObject(cdp, name) {
  return cdp.eval(`(() => {
    const { app, THREE: T } = window.VXR;
    const root = app.worlds.ctx.root;
    const obj = root.getObjectByName(${JSON.stringify(name)});
    if (!obj) return { found: false };
    obj.updateWorldMatrix(true, false);
    const wp = obj.getWorldPosition(new T.Vector3());
    const v = wp.clone().project(app.camera);
    const r = app.renderer.domElement.getBoundingClientRect();
    const x = r.left + (v.x + 1) * 0.5 * r.width;
    const y = r.top + (1 - v.y) * 0.5 * r.height;
    return { found: true, x, y, ndcZ: v.z, inside: x >= 0 && x <= r.width && y >= 0 && y <= r.height };
  })()`);
}

async function main() {
  verifyFrameworkByteIdentical();
  const { server, port: httpPort } = await startStaticServer();
  const debugPort = await pickDebugPort(9233);
  console.log(`Launching headless Chrome on CDP port ${debugPort}, HTTP port ${httpPort}...`);
  const { proc, targetWs, userDataDir } = await launchChrome(debugPort);
  const cdp = new CDPClient(targetWs);

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
    });

    const baseUrl = `http://127.0.0.1:${httpPort}/`;
    console.log(`\n=== 1. Boot, Metrics & House UI Geometry Gate (${baseUrl}) ===`);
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
        depth: window.__ABYSSAL_XR__.state.depthMeters,
      };
    })()`);
    assert("boot-world-id", boot.worldId === "abyssal-helm-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Verify UI buttons zero local Box3 overlap, all 4 panel corners inside 1280x720, & clear of Entry Card
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__ABYSSAL_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();

      // Check all 4 panel corners in viewport
      const hw = ui.width * 0.5, hh = ui.height * 0.5;
      const localCorners = [
        new T.Vector3(-hw, -hh, 0),
        new T.Vector3(hw, -hh, 0),
        new T.Vector3(hw, hh, 0),
        new T.Vector3(-hw, hh, 0),
      ];
      const cornersScreen = localCorners.map((lc) => {
        const p = lc.applyMatrix4(panel.matrixWorld).project(app.camera);
        const x = r.left + (p.x + 1) * 0.5 * r.width;
        const y = r.top + (1 - p.y) * 0.5 * r.height;
        return { x: Math.round(x), y: Math.round(y), inside: x >= 0 && x <= r.width && y >= 0 && y <= r.height };
      });

      const boxes = [];
      const offscreenBtns = [];
      const cardOverlap = [];
      for (const b of ui.allButtons) {
        b.base.geometry.computeBoundingBox();
        const box = b.base.geometry.boundingBox.clone().translate(b.root.position);
        boxes.push({ name: b.root.name, box });
        const wp = b.root.getWorldPosition(new T.Vector3()).project(app.camera);
        const cx = r.left + (wp.x + 1) * 0.5 * r.width;
        const cy = r.top + (1 - wp.y) * 0.5 * r.height;
        if (cx < 0 || cx > r.width || cy < 0 || cy > r.height) offscreenBtns.push({ name: b.root.name, cx, cy });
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
      return {
        btnCount: boxes.length,
        overlaps,
        offscreenBtns,
        cardOverlap,
        cornersScreen,
        allCornersInViewport: cornersScreen.every((c) => c.inside),
        cardRect: card ? { left: Math.round(card.left), right: Math.round(card.right), top: Math.round(card.top), bottom: Math.round(card.bottom) } : null,
      };
    })()`);
    assert("ui-buttons-zero-overlap", uiCheck.overlaps.length === 0, JSON.stringify(uiCheck.overlaps));
    assert("ui-panel-4-corners-in-viewport", uiCheck.allCornersInViewport, JSON.stringify(uiCheck.cornersScreen));
    assert("ui-buttons-clear-of-entry-card", uiCheck.cardOverlap.length === 0, JSON.stringify({ card: uiCheck.cardRect, overlap: uiCheck.cardOverlap }));

    await cdp.screenshot("01_initial.png");

    // 2. Real Input: Push Throttle Lever (click physical lever + verify depth/distance advances!)
    console.log("\n=== 2. Real-Input Throttle, Sonar Pulse & 3/3 Bio-Scan Loop ===");
    const pThrottle = await projectObject(cdp, "ctrl-throttle-lever");
    assert("throttle-lever-onscreen", pThrottle.found && pThrottle.inside, `(${pThrottle.x?.toFixed(0)}, ${pThrottle.y?.toFixed(0)})`);
    const beforeCruise = await cdp.eval(`({ dist: window.__ABYSSAL_XR__.state.distanceTraveled, lvl: window.__ABYSSAL_XR__.state.throttleLevel })`);
    await cdp.realClick(pThrottle.x, pThrottle.y);
    // Also test W key to push from 4 kn (level 1) to 8 kn (level 2)
    await cdp.realKey("w", "KeyW");
    await cdp.stepFrames(55);
    const afterCruise = await cdp.eval(`({
      lvl: window.__ABYSSAL_XR__.state.throttleLevel,
      dist: window.__ABYSSAL_XR__.state.distanceTraveled,
      depth: window.__ABYSSAL_XR__.state.depthMeters,
    })`);
    assert("real-throttle-advances-sub", afterCruise.lvl > 0 && afterCruise.dist > beforeCruise.dist + 0.5, JSON.stringify(afterCruise));

    // 3. Real Input: Click Center Holographic Sonar Orb (and capture peak expanding 3D pulse wave!)
    const pSonar = await projectObject(cdp, "ctrl-sonar-orb");
    assert("sonar-orb-onscreen", pSonar.found && pSonar.inside, `(${pSonar.x?.toFixed(0)}, ${pSonar.y?.toFixed(0)})`);
    await cdp.realClick(pSonar.x, pSonar.y);
    await cdp.stepFrames(24); // Wave expands across ~4-6m right across the basalt canyon & creatures!
    const sonarState = await cdp.eval(`({
      active: window.__ABYSSAL_XR__.state.sonarWaveActive,
      count: window.__ABYSSAL_XR__.state.sonarCount,
      radius: Number(window.__ABYSSAL_XR__.state.sonarRadius.toFixed(2)),
    })`);
    assert("real-sonar-pulse-active", sonarState.active === true && sonarState.count >= 1 && sonarState.radius > 1.5, JSON.stringify(sonarState));
    await cdp.screenshot("02_sonar_pulse.png");

    // Verify Q shortcut triggers a 2nd sonar pulse
    await cdp.stepFrames(18);
    await cdp.realKey("q", "KeyQ");
    const afterSonarQ = await cdp.eval(`window.__ABYSSAL_XR__.state.sonarCount`);
    assert("real-key-q-sonar", afterSonarQ >= 2, `sonarCount=${afterSonarQ}`);

    // 4. Real Input: Scan Specimen #1 (Click scanner handle -> Star-Vein Jellyfish)
    const pScanner = await projectObject(cdp, "ctrl-scanner-handle");
    assert("scanner-handle-onscreen", pScanner.found && pScanner.inside, `(${pScanner.x?.toFixed(0)}, ${pScanner.y?.toFixed(0)})`);
    await cdp.realClick(pScanner.x, pScanner.y);
    await cdp.stepFrames(86); // ~1.43s -> completes 100% scan of Jellyfish!
    const afterScan1 = await cdp.eval(`({
      scanned: window.__ABYSSAL_XR__.state.scannedCount,
      jelly: window.__ABYSSAL_XR__.state.specimens.jelly.scanned,
    })`);
    assert("scan-specimen-1-jelly", afterScan1.scanned === 1 && afterScan1.jelly === true, JSON.stringify(afterScan1));

    // Scan Specimen #2 (Press Space -> Crystal Manta)
    await cdp.realKey(" ", "Space");
    await cdp.stepFrames(86);
    const afterScan2 = await cdp.eval(`({
      scanned: window.__ABYSSAL_XR__.state.scannedCount,
      manta: window.__ABYSSAL_XR__.state.specimens.manta.scanned,
    })`);
    assert("scan-specimen-2-manta", afterScan2.scanned === 2 && afterScan2.manta === true, JSON.stringify(afterScan2));

    // Scan Specimen #3 (Abyssal Whale — capture mid-scan beam screenshot `03_whale_scanning.png`, then complete!)
    await cdp.realClick(pScanner.x, pScanner.y);
    await cdp.stepFrames(40); // ~53% scan beam locked onto the Abyssal Whale!
    const midWhale = await cdp.eval(`({
      scanning: window.__ABYSSAL_XR__.state.scanningActive,
      target: window.__ABYSSAL_XR__.state.lockedCreatureId,
      prog: Number((window.__ABYSSAL_XR__.state.specimens.whale.progress * 100).toFixed(0)),
    })`);
    assert("whale-beam-locked-midscan", midWhale.scanning === true && midWhale.target === "whale" && midWhale.prog > 20, JSON.stringify(midWhale));
    await cdp.screenshot("03_whale_scanning.png");

    // Finish whale scan -> triggers ABYSSAL ARCHIVE COMPLETE (3/3)!
    await cdp.stepFrames(52);
    const afterAll3 = await cdp.eval(`(() => {
      const s = window.__ABYSSAL_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        scannedCount: s.scannedCount,
        expeditionComplete: s.expeditionComplete,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("all-3-specimens-archive-complete", afterAll3.scannedCount === 3 && afterAll3.expeditionComplete === true, JSON.stringify(afterAll3));
    assert("perf-draw-calls-active", afterAll3.calls < 75, `calls=${afterAll3.calls}`);
    assert("perf-triangles-active", afterAll3.tris < 140000, `tris=${afterAll3.tris}`);
    assert("update-alive-after-archive", afterAll3.updateAlive);

    // 5. Idempotent app.worlds.reload() Test (XR session entry / 10-frame calibration reload contract)
    console.log("\n=== 3. Idempotent app.worlds.reload() Verification ===");
    const preReload = await cdp.eval(`({
      throttleLevel: window.__ABYSSAL_XR__.state.throttleLevel,
      sonarCount: window.__ABYSSAL_XR__.state.sonarCount,
      scannedCount: window.__ABYSSAL_XR__.state.scannedCount,
      expeditionComplete: window.__ABYSSAL_XR__.state.expeditionComplete,
    })`);
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const postReload = await cdp.eval(`({
      throttleLevel: window.__ABYSSAL_XR__.state.throttleLevel,
      sonarCount: window.__ABYSSAL_XR__.state.sonarCount,
      scannedCount: window.__ABYSSAL_XR__.state.scannedCount,
      expeditionComplete: window.__ABYSSAL_XR__.state.expeditionComplete,
      calls: window.VXR.app.renderer.info.render.calls,
      updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
    })`);
    assert(
      "reload-preserves-dive-state",
      postReload.throttleLevel === preReload.throttleLevel &&
      postReload.sonarCount === preReload.sonarCount &&
      postReload.scannedCount === preReload.scannedCount &&
      postReload.expeditionComplete === preReload.expeditionComplete,
      JSON.stringify({ preReload, postReload })
    );
    assert("reload-draw-calls-stable", postReload.calls < 75, `calls=${postReload.calls}`);
    assert("reload-update-alive", postReload.updateAlive);

    // 6. VITURE Luma Ultra OST Optical Mode Verification (?display=ost)
    console.log("\n=== 4. VITURE Luma Ultra OST Optical Mode Verification ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    // Trigger one sonar pulse in OST mode to showcase glowing additive contours on pure black!
    await cdp.realKey("q", "KeyQ");
    await cdp.stepFrames(18);
    const ostInfo = await cdp.eval(`(() => {
      const a = window.__ABYSSAL_XR__;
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
    assert("ost-backdrop-disabled", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));
    await cdp.screenshot("04_ost_mode.png");

    // 7. Zero Console / Page Errors Gate
    assert("zero-console-errors", cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors));
    assert("zero-page-errors", cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));

    console.log(`\n=== GATE 2 SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    cdp.close();
    try { proc.kill("SIGKILL"); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error("FATAL GATE 2 ERROR:", err);
  process.exit(1);
});
