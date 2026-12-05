/**
 * Lantern Guard XR — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (uses Node 22 native WebSocket + macOS Chrome CDP).
 * Drives REAL mouse & keyboard input events (per vibeXR SKILL.md rules U18/U19).
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lantern-guard-xr";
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
  const userDataDir = `/tmp/lantern-xr-chrome-${Date.now()}`;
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

  // Wait for DevTools HTTP endpoint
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
    this.events = [];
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
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: key.charCodeAt(0) });
    await this.stepFrames(1);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: key.charCodeAt(0) });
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
    const ready = await cdp.eval(`Boolean(window.VXR && window.VXR.app && window.__LANTERN_XR__ && window.VXR.app.worlds.current?.id === "lantern-guard-xr")`);
    if (ready) {
      // Stop auto RAF so we step frames deterministically (per SKILL.md)
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(6);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for LanternGuardXR world to initialize");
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
  const debugPort = 9222 + Math.floor(Math.random() * 500);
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
    console.log(`\n=== 1. Desktop Mode Verification (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    // Check boot state & metrics
    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        gold: window.__LANTERN_XR__.state.gold,
        lives: window.__LANTERN_XR__.state.lives,
      };
    })()`);
    assert("boot-world-id", boot.worldId === "lantern-guard-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Check 3D UI zero-overlap & on-screen visibility (rules U18)
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__LANTERN_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
      const invPanel = panel.matrixWorld.clone().invert();
      const boxes = [];
      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();
      let offscreen = [];
      let cardOverlap = [];
      for (const b of ui.allButtons) {
        // Use exact button local geometry bounds placed at button.root.position in panel-local space
        // (avoids rotated world AABB inflation when panel.root.lookAt turns toward camera)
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

    await cdp.screenshot("01_desktop_initial.png");

    // 2. Real Mouse Gameplay Loop: Build Lantern (pad 0), select Frost (btn), build Frost (pad 3), Start Wave 1
    console.log("\n=== 2. Real-Input Gameplay & Combat Verification ===");
    const pPad0 = await projectObject(cdp, "pad-hit-0");
    assert("pad-0-visible", pPad0.found && pPad0.inside, `(${pPad0.x?.toFixed(0)}, ${pPad0.y?.toFixed(0)})`);
    await cdp.realClick(pPad0.x, pPad0.y);
    const afterBuild1 = await cdp.eval(`({ gold: window.__LANTERN_XR__.state.gold, t0: window.__LANTERN_XR__.state.towers[0]?.type })`);
    assert("real-click-build-lantern", afterBuild1.t0 === "arrow" && afterBuild1.gold === 170, JSON.stringify(afterBuild1));

    const pBtnFrost = await projectObject(cdp, "btn-build-frost");
    await cdp.realClick(pBtnFrost.x, pBtnFrost.y);
    const pPad3 = await projectObject(cdp, "pad-hit-3");
    await cdp.realClick(pPad3.x, pPad3.y);
    const afterBuild2 = await cdp.eval(`({ gold: window.__LANTERN_XR__.state.gold, t3: window.__LANTERN_XR__.state.towers[3]?.type })`);
    assert("real-click-build-frost", afterBuild2.t3 === "frost" && afterBuild2.gold === 70, JSON.stringify(afterBuild2));

    // Also build a Cannon tower via shortcut + pad 6 after awarding test gold check? No—let's earn gold naturally from Wave 1 combat!
    const pBtnWave = await projectObject(cdp, "btn-primary-wave");
    await cdp.realClick(pBtnWave.x, pBtnWave.y);
    const afterWave = await cdp.eval(`window.__LANTERN_XR__.state.phase`);
    assert("real-click-start-wave", afterWave === "wave", afterWave);

    // Step 260 frames (~4.3s of combat) so enemies enter range and towers fire + kill
    await cdp.stepFrames(260);
    await cdp.screenshot("02_desktop_combat.png");

    // Trigger Sky Lantern Barrage via real click on btn-sky-lantern
    const pBtnSky = await projectObject(cdp, "btn-sky-lantern");
    await cdp.realClick(pBtnSky.x, pBtnSky.y);
    await cdp.stepFrames(28);
    await cdp.screenshot("03_desktop_sky_lantern_barrage.png");

    // Step more frames to finish wave & accumulate kill gold
    await cdp.stepFrames(260);
    const combatStats = await cdp.eval(`(() => {
      const s = window.__LANTERN_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        kills: s.killsTotal,
        score: s.score,
        gold: s.gold,
        lanternDrops: s.lanternDrops,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("combat-kills-scored", combatStats.kills > 0 && combatStats.score > 0, JSON.stringify(combatStats));
    assert("sky-lantern-triggered", combatStats.lanternDrops >= 1, `drops=${combatStats.lanternDrops}`);
    assert("perf-draw-calls-combat", combatStats.calls < 75, `calls=${combatStats.calls}`);
    assert("perf-triangles-combat", combatStats.tris < 140000, `tris=${combatStats.tris}`);
    assert("update-still-alive-after-combat", combatStats.updateAlive);

    // Upgrade tower on pad 0 via real click on pad 0 -> real click on btn-upgrade
    await cdp.realClick(pPad0.x, pPad0.y);
    const pBtnUp = await projectObject(cdp, "btn-upgrade");
    await cdp.realClick(pBtnUp.x, pBtnUp.y);
    const afterUp = await cdp.eval(`({ lv0: window.__LANTERN_XR__.state.towers[0]?.level, gold: window.__LANTERN_XR__.state.gold })`);
    assert("real-click-upgrade-tower", afterUp.lv0 === 2, JSON.stringify(afterUp));

    // Build Cannon tower on pad 6 if affordable (or sell pad 3 first to test both Sell + Cannon build!)
    await cdp.realClick(pPad3.x, pPad3.y);
    const goldBeforeSell = await cdp.eval(`window.__LANTERN_XR__.state.gold`);
    const pBtnSell = await projectObject(cdp, "btn-sell");
    await cdp.realClick(pBtnSell.x, pBtnSell.y);
    const afterSell = await cdp.eval(`({ t3: window.__LANTERN_XR__.state.towers[3], gold: window.__LANTERN_XR__.state.gold })`);
    assert("real-click-sell-refund", afterSell.t3 === null && afterSell.gold === goldBeforeSell + 70, JSON.stringify(afterSell));

    // Select Cannon (140G) & build on pad 6 to verify custom sculpted cannon_tower.glb with turret_yaw!
    const pBtnCannon = await projectObject(cdp, "btn-build-cannon");
    await cdp.realClick(pBtnCannon.x, pBtnCannon.y);
    const pPad6 = await projectObject(cdp, "pad-hit-6");
    await cdp.realClick(pPad6.x, pPad6.y);
    const afterCannon = await cdp.eval(`({
      t6: window.__LANTERN_XR__.state.towers[6]?.type,
      hasTurret: Boolean(window.VXR.app.worlds.ctx.root.getObjectByName("turret_yaw")),
    })`);
    assert("real-click-build-cannon-with-turret", afterCannon.t6 === "cannon" && afterCannon.hasTurret, JSON.stringify(afterCannon));

    // Take close-up diorama showcase screenshot with Arrow Lv.2 + Gilded Cannon + Sanctum Core
    await cdp.eval(`(() => {
      const { app } = window.VXR;
      app.camera.position.set(0.06, 1.78, 0.24);
      app.camera.lookAt(-0.02, 1.50, -0.20);
      app.camera.updateProjectionMatrix();
    })()`);
    await cdp.stepFrames(4);
    await cdp.screenshot("05_closeup_hero_towers.png");

    // 3. Idempotent Reload Test (simulates XR session start / 10-frame calibration reload!)
    console.log("\n=== 3. Idempotent Reload & Memory Stability Verification ===");
    const beforeReload = await cdp.eval(`({
      gold: window.__LANTERN_XR__.state.gold,
      score: window.__LANTERN_XR__.state.score,
      towers: window.__LANTERN_XR__.state.towers.filter(Boolean).length,
    })`);
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`({
      gold: window.__LANTERN_XR__.state.gold,
      score: window.__LANTERN_XR__.state.score,
      towers: window.__LANTERN_XR__.state.towers.filter(Boolean).length,
      calls: window.VXR.app.renderer.info.render.calls,
      updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
    })`);
    assert("reload-preserves-game-state",
      afterReload.gold === beforeReload.gold &&
      afterReload.score === beforeReload.score &&
      afterReload.towers === beforeReload.towers,
      JSON.stringify({ beforeReload, afterReload })
    );
    assert("reload-draw-calls-stable", afterReload.calls < 75, `calls=${afterReload.calls}`);
    assert("reload-update-alive", afterReload.updateAlive);

    // 4. VITURE Luma Ultra OST Mode Simulation (?display=ost & ?ost=46x26)
    console.log("\n=== 4. VITURE Luma Ultra OST Optical Mode Verification ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    const ostInfo = await cdp.eval(`(() => {
      const l = window.__LANTERN_XR__;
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
    assert("ost-backdrop-disabled", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));
    await cdp.screenshot("04_viture_ost_mode.png");

    // 5. Console & Page Errors Gate
    assert("zero-console-errors", cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors));
    assert("zero-page-errors", cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));

    console.log(`\n=== SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    cdp.close();
    try { proc.kill("SIGKILL"); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error("FATAL TEST ERROR:", err);
  process.exit(1);
});
