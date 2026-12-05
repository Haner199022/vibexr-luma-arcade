/**
 * ASTROLABE ZERO — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Fixed Chrome debug port: 9221 | Profile: /tmp/astrolabe-chrome-${Date.now()} | HTTP: server.listen(0, "127.0.0.1")
 * Drives REAL mouse clicks & keyboard events across Act I -> Act II -> Act III -> Reload -> OST mode!
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/astrolabe-zero-xr";
const ARTIFACT_OUT = path.join(PROJ_DIR, "test-artifacts");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEBUG_PORT = 9221;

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
  const userDataDir = `/tmp/astrolabe-chrome-${Date.now()}`;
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
  async realClick(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await this.stepFrames(4);
  }
  async realKey(key, code) {
    const vk = key === " " ? 32 : key.toUpperCase().charCodeAt(0);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
    await this.stepFrames(2);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
    await this.stepFrames(4);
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
    const ready = await cdp.eval(
      `Boolean(window.VXR && window.VXR.app && window.__ASTROLABE_XR__ && window.VXR.app.worlds.current?.id === "astrolabe-zero-xr")`
    );
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(8);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for AstrolabeZeroXR world to initialize");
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
  const { proc, targetWs, userDataDir } = await launchChrome(DEBUG_PORT);
  const cdp = new CDPClient(targetWs);

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const baseUrl = `http://127.0.0.1:${httpPort}/`;
    console.log(`\n=== 1. Boot, UI Zero-Overlap & Initial Framing (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      const a = window.__ASTROLABE_XR__;
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        act: a.state.act,
        hasDrawerNode: Boolean(a.puzzle.nodes.secretDrawer),
        ringSteps: [...a.state.ringSteps],
      };
    })()`);
    assert("boot-world-id", boot.worldId === "astrolabe-zero-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("boot-secret-drawer-present", boot.hasDrawerNode);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Strict local Box3 UI zero-overlap + onscreen + clear of entry card check (rules U18)
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__ASTROLABE_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
      const boxes = [];
      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();
      const offscreen = [];
      const cardOverlap = [];
      for (const b of ui.allButtons) {
        b.base.geometry.computeBoundingBox();
        const localBox = b.base.geometry.boundingBox.clone();
        const box = localBox.clone().translate(b.root.position);
        boxes.push({ name: b.root.name, box });
        // Project all 4 corners of every button to guarantee ZERO viewport clipping!
        const corners = [
          new T.Vector3(localBox.min.x, localBox.min.y, 0),
          new T.Vector3(localBox.max.x, localBox.min.y, 0),
          new T.Vector3(localBox.max.x, localBox.max.y, 0),
          new T.Vector3(localBox.min.x, localBox.max.y, 0),
        ];
        for (const c of corners) {
          c.applyMatrix4(b.root.matrixWorld).project(app.camera);
          const cx = r.left + (c.x + 1) * 0.5 * r.width;
          const cy = r.top + (1 - c.y) * 0.5 * r.height;
          if (cx < 2 || cx > r.width - 2 || cy < 2 || cy > r.height - 2) {
            offscreen.push({ name: b.root.name, cx: Math.round(cx), cy: Math.round(cy) });
            break;
          }
          if (card && cx >= card.left && cx <= card.right && cy >= card.top && cy <= card.bottom) {
            cardOverlap.push(b.root.name);
            break;
          }
        }
      }
      const overlaps = [];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].box, b = boxes[j].box;
          const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
          const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
          if (ox > 0.0005 && oy > 0.0005) {
            overlaps.push(boxes[i].name + " <-> " + boxes[j].name);
          }
        }
      }
      return { count: boxes.length, overlaps, offscreen, cardOverlap };
    })()`);
    assert("ui-buttons-zero-overlap", uiCheck.overlaps.length === 0, JSON.stringify(uiCheck.overlaps));
    assert("ui-buttons-all-onscreen", uiCheck.offscreen.length === 0, JSON.stringify(uiCheck.offscreen));
    assert("ui-buttons-clear-of-entry-card", uiCheck.cardOverlap.length === 0, JSON.stringify(uiCheck.cardOverlap));

    await cdp.screenshot("01_initial.png");

    // =========================================================================
    // 2. ACT I: REAL MOUSE CLICK + KEYBOARD RING CALIBRATION -> SECRET DRAWER!
    // =========================================================================
    console.log("\n=== 2. Act I: Concentric Brass Ring Alignment & Secret Drawer ===");
    // Click Outer Ring directly on the 3D brass ring surface (step 5 -> 6), then click UI button (6 -> 7), then press key "1" (7 -> 0)
    const pRingOuter = await projectObject(cdp, "ring-anchor-0");
    assert("ring-outer-visible", pRingOuter.found && pRingOuter.inside, `(${pRingOuter.x?.toFixed(0)}, ${pRingOuter.y?.toFixed(0)})`);
    await cdp.realClick(pRingOuter.x, pRingOuter.y);
    const pBtnOuter = await projectObject(cdp, "btn-ring-outer");
    await cdp.realClick(pBtnOuter.x, pBtnOuter.y);
    await cdp.realKey("1", "Digit1");

    // Mid ring: initial step 6 -> 2 presses of key "2" -> 0
    await cdp.realKey("2", "Digit2");
    await cdp.realKey("2", "Digit2");

    // Inner ring: initial step 7 -> real click on btn-ring-inner -> 0!
    const pBtnInner = await projectObject(cdp, "btn-ring-inner");
    await cdp.realClick(pBtnInner.x, pBtnInner.y);

    // Step animation frames for drawer slide-out
    await cdp.stepFrames(55);
    const act1Done = await cdp.eval(`(() => {
      const s = window.__ASTROLABE_XR__.state;
      const dr = window.__ASTROLABE_XR__.puzzle.nodes.secretDrawer;
      return {
        act: s.act,
        ringSteps: [...s.ringSteps],
        ringsLocked: s.ringsLocked,
        drawerOpen: s.drawerOpen,
        drawerAnim: Number(s.drawerAnim.toFixed(2)),
        drawerZ: dr ? Number(dr.position.z.toFixed(2)) : 0,
      };
    })()`);
    assert(
      "act1-rings-aligned-and-drawer-ejected",
      act1Done.act === 2 && act1Done.ringsLocked && act1Done.drawerOpen && act1Done.drawerAnim > 0.75,
      JSON.stringify(act1Done)
    );

    // =========================================================================
    // 3. ACT II: DEPLOY SAPPHIRE PRISM FROM DRAWER + ALIGN 3 OPTICAL PRISMS!
    // =========================================================================
    console.log("\n=== 3. Act II: Sapphire Prism Deployment & 3-Bounce Laser Refraction ===");
    const pDrawerPrism = await projectObject(cdp, "drawer-prism-hit");
    assert("drawer-prism-clickable", pDrawerPrism.found && pDrawerPrism.inside, `(${pDrawerPrism.x?.toFixed(0)}, ${pDrawerPrism.y?.toFixed(0)})`);
    await cdp.realClick(pDrawerPrism.x, pDrawerPrism.y);
    await cdp.stepFrames(45);

    const afterDeploy = await cdp.eval(`({
      deployed: window.__ASTROLABE_XR__.state.prismDeployed,
      anim: Number(window.__ASTROLABE_XR__.state.prismDeployAnim.toFixed(2)),
      litSegments: window.__ASTROLABE_XR__.state.litSegments,
    })`);
    assert("act2-prism-deployed-from-drawer", afterDeploy.deployed && afterDeploy.litSegments >= 1, JSON.stringify(afterDeploy));

    // Align P1 (initialStep 6 -> 2 clicks on real 3D prism-hit-0!)
    const pPrism0 = await projectObject(cdp, "prism-hit-0");
    await cdp.realClick(pPrism0.x, pPrism0.y);
    await cdp.realClick(pPrism0.x, pPrism0.y);

    // Align P2 (initialStep 7 -> 1 click on real 3D prism-hit-1!)
    const pPrism1 = await projectObject(cdp, "prism-hit-1");
    await cdp.realClick(pPrism1.x, pPrism1.y);
    await cdp.stepFrames(18);

    // Align P3 (initialStep 6 -> press Q/E via keyboard! Since P2 aligned, P3 is auto-focused -> 2 presses of E)
    await cdp.realKey("e", "KeyE");
    await cdp.stepFrames(10);
    await cdp.realKey("e", "KeyE");
    await cdp.stepFrames(45);

    const act2Done = await cdp.eval(`(() => {
      const s = window.__ASTROLABE_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        act: s.act,
        prismSteps: [...s.prismSteps],
        litSegments: s.litSegments,
        lasersComplete: s.lasersComplete,
        coreLiftAnim: Number(s.coreLiftAnim.toFixed(2)),
        calls: r.calls,
        tris: r.triangles,
      };
    })()`);
    assert(
      "act2-full-optical-circuit-and-core-elevated",
      act2Done.act === 3 && act2Done.litSegments === 4 && act2Done.lasersComplete && act2Done.coreLiftAnim > 0.65,
      JSON.stringify(act2Done)
    );
    assert("perf-draw-calls-act2", act2Done.calls < 75, `calls=${act2Done.calls}`);
    assert("perf-triangles-act2", act2Done.tris < 140000, `tris=${act2Done.tris}`);

    await cdp.screenshot("02_act2_lasers.png");

    // =========================================================================
    // 4. ACT III: STAR CORE RESONANCE -> ASTROLABE UNLOCKED CELESTIAL DOME!
    // =========================================================================
    console.log("\n=== 4. Act III: Star Core Resonance & Celestial Star Dome Finale ===");
    const pCore = await projectObject(cdp, "star-core-hit");
    assert("star-core-clickable", pCore.found && pCore.inside, `(${pCore.x?.toFixed(0)}, ${pCore.y?.toFixed(0)})`);
    await cdp.realClick(pCore.x, pCore.y);
    await cdp.stepFrames(65);

    const act3Done = await cdp.eval(`(() => {
      const s = window.__ASTROLABE_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        act: s.act,
        unlocked: s.unlocked,
        coreResonated: s.coreResonated,
        domeAnim: Number(s.domeAnim.toFixed(2)),
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert(
      "act3-astrolabe-unlocked-dome-bloom",
      act3Done.unlocked && act3Done.coreResonated && act3Done.domeAnim > 0.75,
      JSON.stringify(act3Done)
    );
    assert("perf-draw-calls-act3", act3Done.calls < 75, `calls=${act3Done.calls}`);
    assert("perf-triangles-act3", act3Done.tris < 140000, `tris=${act3Done.tris}`);
    assert("update-alive-act3", act3Done.updateAlive);

    await cdp.screenshot("03_act3_unlocked.png");

    // =========================================================================
    // 5. IDEMPOTENT RELOAD VERIFICATION (simulates XR calibration reload!)
    // =========================================================================
    console.log("\n=== 5. Idempotent app.worlds.reload() Verification ===");
    const beforeReload = await cdp.eval(`({
      act: window.__ASTROLABE_XR__.state.act,
      unlocked: window.__ASTROLABE_XR__.state.unlocked,
      moves: window.__ASTROLABE_XR__.state.moves,
      litSegments: window.__ASTROLABE_XR__.state.litSegments,
    })`);
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`({
      act: window.__ASTROLABE_XR__.state.act,
      unlocked: window.__ASTROLABE_XR__.state.unlocked,
      moves: window.__ASTROLABE_XR__.state.moves,
      litSegments: window.__ASTROLABE_XR__.state.litSegments,
      calls: window.VXR.app.renderer.info.render.calls,
      tris: window.VXR.app.renderer.info.render.triangles,
      updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
    })`);
    assert(
      "reload-preserves-puzzle-state",
      afterReload.act === beforeReload.act &&
        afterReload.unlocked === beforeReload.unlocked &&
        afterReload.moves === beforeReload.moves &&
        afterReload.litSegments === beforeReload.litSegments,
      JSON.stringify({ beforeReload, afterReload })
    );
    assert("reload-perf-within-budget", afterReload.calls < 75 && afterReload.tris < 140000, JSON.stringify(afterReload));
    assert("reload-update-alive", afterReload.updateAlive);

    // =========================================================================
    // 6. VITURE LUMA ULTRA OST MODE VERIFICATION (?display=ost)
    // =========================================================================
    console.log("\n=== 6. VITURE Luma Ultra OST Optical Mode (?display=ost) ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    // Align Act I -> Deploy P1 -> Align P1 so OST screenshot showcases glowing lasers + brass rings over pure additive black!
    await cdp.realKey("1", "Digit1");
    await cdp.realKey("1", "Digit1");
    await cdp.realKey("1", "Digit1");
    await cdp.realKey("2", "Digit2");
    await cdp.realKey("2", "Digit2");
    await cdp.realKey("3", "Digit3");
    await cdp.stepFrames(40);
    await cdp.realKey("e", "KeyE"); // Deploy P1
    await cdp.stepFrames(40);
    await cdp.realKey("e", "KeyE");
    await cdp.realKey("e", "KeyE"); // P1 aligned -> P2 lit!
    await cdp.stepFrames(20);

    const ostInfo = await cdp.eval(`(() => {
      const a = window.__ASTROLABE_XR__;
      const { app } = window.VXR;
      return {
        ostMode: a.ostMode,
        displayKind: a.display.kind,
        backdropVisible: app.backdrop ? app.backdrop.visible : false,
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        litSegments: a.state.litSegments,
      };
    })()`);
    assert("ost-mode-detected", ostInfo.ostMode === true && ostInfo.displayKind === "ost", JSON.stringify(ostInfo));
    assert("ost-backdrop-disabled", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));

    await cdp.screenshot("04_ost_mode.png");

    // =========================================================================
    // 7. ZERO CONSOLE & PAGE ERRORS GATE
    // =========================================================================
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
