/**
 * 《重屏灯匣 · LUMINA SCREEN》 — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Fixed Chrome debug port: 9224, userDataDir: /tmp/lumina-chrome-${Date.now()}, ephemeral HTTP port.
 * Drives REAL mouse clicks & keyboard events across all 3 acts, reload idempotency & ?display=ost.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lumina-screen-xr";
const ARTIFACT_OUT = path.join(PROJ_DIR, "test-artifacts");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CHROME_DEBUG_PORT = 9224;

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
  const userDataDir = `/tmp/lumina-chrome-${Date.now()}`;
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
    await this.stepFrames(3);
  }
  async realKey(key, code) {
    const vk = key.toUpperCase().charCodeAt(0);
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
    await this.stepFrames(1);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
    await this.stepFrames(3);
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
    const ready = await cdp.eval(`Boolean(window.VXR && window.VXR.app && window.__LUMINA_XR__ && window.VXR.app.worlds.current?.id === "lumina-screen-xr")`);
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(8);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for LuminaScreenXR world to initialize");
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
  const { proc, targetWs, userDataDir } = await launchChrome(CHROME_DEBUG_PORT);
  const cdp = new CDPClient(targetWs);

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
    });

    const baseUrl = `http://127.0.0.1:${httpPort}/`;
    console.log(`\n=== 1. Boot, Framing & House UI Zero-Overlap Verification (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      const s = window.__LUMINA_XR__.state;
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        popups: [...s.popups],
        completed: s.completed,
      };
    })()`);
    assert("boot-world-id", boot.worldId === "lumina-screen-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);
    assert("initial-popups-folded", boot.popups.every((p) => p < 0.01) && !boot.completed, JSON.stringify(boot.popups));

    // Check 3D House UI button local Box3 zero-overlap & viewport clearance (rules U18)
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__LUMINA_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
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

    // Also assert zero 3D Box3 interpenetration between Lantern Box stage & right Inscription Panel!
    const clearanceCheck = await cdp.eval(`(() => {
      const { THREE: T } = window.VXR;
      const { stageGroup, ui } = window.__LUMINA_XR__;
      stageGroup.updateWorldMatrix(true, true);
      ui.panel.root.updateWorldMatrix(true, true);
      const bStage = new T.Box3().setFromObject(stageGroup);
      const bPanel = new T.Box3().setFromObject(ui.panel.root);
      const gapX = bPanel.min.x - bStage.max.x;
      return { intersects: bStage.intersectsBox(bPanel), gapCm: Number((gapX * 100).toFixed(2)) };
    })()`);
    assert("panel-clear-of-lantern-box", !clearanceCheck.intersects && clearanceCheck.gapCm > 0.5, JSON.stringify(clearanceCheck));

    await cdp.screenshot("01_initial.png");

    // === 2. Act I · 折屏通桥 (Front Screen: real mouse clicks on HUD + real keyboard E) ===
    console.log("\n=== 2. Act I · 折屏通桥 (Real Mouse & Keyboard Alignment) ===");
    const pSlideRight = await projectObject(cdp, "btn-slide-right");
    assert("btn-slide-right-visible", pSlideRight.found && pSlideRight.inside, `(${pSlideRight.x?.toFixed(0)}, ${pSlideRight.y?.toFixed(0)})`);
    // Initial screen 0: slideX = -0.45, yawDeg = -18 -> 3x slide right + 3x keyboard 'e' (turn CW)
    for (let i = 0; i < 3; i++) await cdp.realClick(pSlideRight.x, pSlideRight.y);
    for (let i = 0; i < 3; i++) await cdp.realKey("e", "KeyE");

    // Step 110 frames (~1.8s) so damped spring unfolds popup_bridge completely!
    await cdp.stepFrames(110);
    const act1 = await cdp.eval(`(() => {
      const l = window.__LUMINA_XR__;
      return {
        locked0: l.state.screens[0].locked,
        popup0: l.state.popups[0],
        rotX0: l.popupNodes[0].hinge.rotation.x,
        selected: l.state.selectedScreen,
      };
    })()`);
    assert("act1-front-screen-locked", act1.locked0 === true, JSON.stringify(act1));
    assert("act1-bridge-popup-unfolded", act1.popup0 >= 0.99 && Math.abs(act1.rotX0) < 0.05, JSON.stringify(act1));

    // === 3. Act II · 借光登阁 (Mid Screen: keyboard '2' + real mouse clicks on Slide Left + Turn CCW) ===
    console.log("\n=== 3. Act II · 借光登阁 (Real Key '2' + HUD Clicks) ===");
    await cdp.realKey("2", "Digit2");
    const pSlideLeft = await projectObject(cdp, "btn-slide-left");
    const pYawCCW = await projectObject(cdp, "btn-yaw-ccw");
    assert("btn-slide-left-and-yaw-visible", pSlideLeft.found && pYawCCW.found);
    // Initial screen 1: slideX = +0.45, yawDeg = +18 -> 3x slide left + 3x yaw CCW
    for (let i = 0; i < 3; i++) await cdp.realClick(pSlideLeft.x, pSlideLeft.y);
    for (let i = 0; i < 3; i++) await cdp.realClick(pYawCCW.x, pYawCCW.y);

    await cdp.stepFrames(110);
    const act2 = await cdp.eval(`(() => {
      const l = window.__LUMINA_XR__;
      return {
        locked1: l.state.screens[1].locked,
        popup1: l.state.popups[1],
        rotX1: l.popupNodes[1].hinge.rotation.x,
        calls: window.VXR.app.renderer.info.render.calls,
        tris: window.VXR.app.renderer.info.render.triangles,
      };
    })()`);
    assert("act2-mid-screen-locked", act2.locked1 === true, JSON.stringify(act2));
    assert("act2-pavilion-popup-unfolded", act2.popup1 >= 0.99 && Math.abs(act2.rotX1) < 0.05, JSON.stringify(act2));
    await cdp.screenshot("02_act2_pavilion.png");

    // === 4. Act III · 重屏见山 (Back Screen: click btn-screen-2 + click btn-primary-align to unfold Peaks!) ===
    console.log("\n=== 4. Act III · 重屏见山 (Real Mouse Clicks to Complete Xuanhe Panorama) ===");
    const pScr2 = await projectObject(cdp, "btn-screen-2");
    const pPrimary = await projectObject(cdp, "btn-primary-align");
    await cdp.realClick(pScr2.x, pScr2.y);
    // Initial screen 2: slideX = -0.30, yawDeg = +12 -> 2x primary nudge snaps straight to (0, 0)!
    for (let i = 0; i < 3; i++) {
      const doneNow = await cdp.eval(`window.__LUMINA_XR__.state.completed`);
      if (doneNow) break;
      await cdp.realClick(pPrimary.x, pPrimary.y);
    }

    await cdp.stepFrames(120);
    const act3 = await cdp.eval(`(() => {
      const l = window.__LUMINA_XR__;
      const r = window.VXR.app.renderer.info.render;
      return {
        lockedAll: l.state.screens.every((s) => s.locked),
        popups: [...l.state.popups],
        rotXs: l.popupNodes.map((n) => Number(n.hinge.rotation.x.toFixed(4))),
        completed: l.state.completed,
        beamReach: l.state.beamReach,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("act3-all-screens-locked", act3.lockedAll === true, JSON.stringify(act3));
    assert("act3-peaks-unfolded-and-completed", act3.popups[2] >= 0.99 && act3.completed === true, JSON.stringify(act3));
    assert("perf-draw-calls-finale", act3.calls < 75, `calls=${act3.calls}`);
    assert("perf-triangles-finale", act3.tris < 140000, `tris=${act3.tris}`);
    assert("update-alive-finale", act3.updateAlive);
    await cdp.screenshot("03_act3_panorama.png");

    // === 5. Idempotent app.worlds.reload() Verification ===
    console.log("\n=== 5. Idempotent app.worlds.reload() State Preservation ===");
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`(() => {
      const l = window.__LUMINA_XR__;
      const r = window.VXR.app.renderer.info.render;
      return {
        completed: l.state.completed,
        lockedAll: l.state.screens.every((s) => s.locked),
        popups: [...l.state.popups],
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert(
      "reload-preserves-unfolded-state",
      afterReload.completed === true && afterReload.lockedAll === true && afterReload.popups.every((p) => p >= 0.99),
      JSON.stringify(afterReload)
    );
    assert("reload-draw-calls-stable", afterReload.calls < 75, `calls=${afterReload.calls}`);
    assert("reload-update-alive", afterReload.updateAlive);

    // === 6. VITURE Luma Ultra OST Optical Mode (?display=ost) Verification ===
    console.log("\n=== 6. VITURE Luma Ultra OST Optical Mode (?display=ost) ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    // Unfold all 3 acts in OST mode too so 04_ost_mode.png showcases the complete luminous OST Xuanhe panorama!
    const ostP = await projectObject(cdp, "btn-primary-align");
    for (let i = 0; i < 9; i++) {
      const doneOst = await cdp.eval(`window.__LUMINA_XR__.state.completed`);
      if (doneOst) break;
      await cdp.realClick(ostP.x, ostP.y);
    }
    await cdp.stepFrames(110);
    const ostInfo = await cdp.eval(`(() => {
      const l = window.__LUMINA_XR__;
      const { app } = window.VXR;
      return {
        ostMode: l.ostMode,
        displayKind: l.display.kind,
        backdropVisible: app.backdrop.visible,
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
      };
    })()`);
    assert("ost-mode-detected", ostInfo.ostMode === true && ostInfo.displayKind === "ost", JSON.stringify(ostInfo));
    assert("ost-backdrop-hidden", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));
    await cdp.screenshot("04_ost_mode.png");

    // === 7. Zero Console / Page Errors Gate ===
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
