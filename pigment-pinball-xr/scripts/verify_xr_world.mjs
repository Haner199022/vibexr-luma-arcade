/**
 * PIGMENT. 琉璃弹珠 XR — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP on port 9222).
 * Drives REAL keyboard & mouse input events (per vibeXR SKILL.md rules U18/U19).
 */
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/pigment-pinball-xr";
const ARTIFACT_OUT = path.join(PROJ_DIR, "test-artifacts");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PREFERRED_DEBUG_PORT = 9222;

function pickDebugPort(preferred = PREFERRED_DEBUG_PORT) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once("error", () => {
      const fallback = net.createServer();
      fallback.listen(0, "127.0.0.1", () => {
        const port = fallback.address().port;
        fallback.close(() => {
          console.log(`INFO port ${preferred} occupied by external host Chrome; using isolated CDP port ${port}`);
          resolve(port);
        });
      });
    });
    tester.once("listening", () => {
      tester.close(() => resolve(preferred));
    });
    tester.listen(preferred, "127.0.0.1");
  });
}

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
  const userDataDir = `/tmp/pinball-chrome-${Date.now()}`;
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
  async realKeyHold(key, code, vk, holdFrames = 6) {
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
    await this.stepFrames(holdFrames);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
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
    const ready = await cdp.eval(
      `Boolean(window.VXR && window.VXR.app && window.__PINBALL_XR__ && window.VXR.app.worlds.current?.id === "pigment-pinball-xr")`
    );
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(6);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for PigmentPinballXR world to initialize");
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
    return { found: true, x, y, inside: x >= 0 && x <= r.width && y >= 0 && y <= r.height };
  })()`);
}

async function main() {
  verifyFrameworkByteIdentical();
  const { server, port: httpPort } = await startStaticServer();
  const debugPort = await pickDebugPort(PREFERRED_DEBUG_PORT);
  const { proc, targetWs, userDataDir } = await launchChrome(debugPort);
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
    console.log(`\n=== 1. Desktop Mode Boot & UI Zero-Overlap Audit (${baseUrl}) ===`);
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
        ballsLeft: window.__PINBALL_XR__.state.ballsLeft,
        score: window.__PINBALL_XR__.state.score,
      };
    })()`);
    assert("boot-world-id", boot.worldId === "pigment-pinball-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Local Box3 zero-overlap check on all House UI buttons + screen bounds + entry card clearance
    const uiCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui } = window.__PINBALL_XR__;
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
        // Check BOTH left and right corners of each button to guarantee zero right-edge clipping!
        for (const corner of [
          new T.Vector3(box.min.x, box.min.y, 0.002),
          new T.Vector3(box.max.x, box.max.y, 0.002),
        ]) {
          const wp = corner.applyMatrix4(panel.matrixWorld).project(app.camera);
          const cx = r.left + (wp.x + 1) * 0.5 * r.width;
          const cy = r.top + (1 - wp.y) * 0.5 * r.height;
          if (cx < 0 || cx > r.width || cy < 0 || cy > r.height) {
            offscreen.push({ name: b.root.name, cx: Math.round(cx), cy: Math.round(cy) });
          }
          if (card && cx >= card.left && cx <= card.right && cy >= card.top && cy <= card.bottom) {
            cardOverlap.push(b.root.name);
          }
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

    // 2. Real Keyboard Space Launch + Multi-frame Physics & Watercolor Ink Blossoming
    console.log("\n=== 2. Real Keyboard Space Launch, Bumper/Chime Collisions & Ink Splats ===");
    await cdp.realKeyHold(" ", "Space", 32, 16); // Charge spring plunger & release!
    const afterLaunch = await cdp.eval(`(() => {
      const s = window.__PINBALL_XR__.state;
      const b = s.balls[0];
      return { launches: s.launches, state: b?.state, vz: b?.vz };
    })()`);
    assert("real-space-launch-ball", afterLaunch.launches >= 1 && afterLaunch.state === "live" && afterLaunch.vz < -4.0, JSON.stringify(afterLaunch));

    // Step ~128 frames (~2.1s) with active real keyboard flipper plays so ball strikes chimes & bumpers!
    let maxScore = 0;
    let outOfBounds = false;
    for (let cycle = 0; cycle < 8; cycle++) {
      await cdp.stepFrames(16);
      const snap = await cdp.eval(`(() => {
        const s = window.__PINBALL_XR__.state;
        const b = s.balls[0];
        const oob = s.balls.some(ball => Math.abs(ball.x) > 2.05 || ball.z < -2.85 || ball.z > 3.1);
        return {
          score: s.score,
          splats: s.inkSplats.length,
          bumperHits: s.bumperHits,
          ballX: b?.x ?? 0,
          ballZ: b?.z ?? 0,
          ballState: b?.state ?? "none",
          oob,
        };
      })()`);
      if (snap.oob) outOfBounds = true;
      maxScore = Math.max(maxScore, snap.score);

      // If ball dropped into ready lane, relaunch via real Space; if near bottom, hit real A/D flippers!
      if (snap.ballState === "ready") {
        await cdp.realKeyHold(" ", "Space", 32, 14);
      } else if (snap.ballZ > 1.35) {
        if (snap.ballX <= -0.15) await cdp.realKeyHold("a", "KeyA", 65, 8);
        else await cdp.realKeyHold("d", "KeyD", 68, 8);
      }
    }

    const midStats = await cdp.eval(`(() => {
      const s = window.__PINBALL_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        score: s.score,
        inkSplats: s.inkSplats.length,
        bumperHits: s.bumperHits,
        chimesLit: s.chimeLit.filter(Boolean).length,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("physics-zero-tunneling-oob", !outOfBounds);
    assert("physics-bumper-chime-scored", midStats.score > 0 && midStats.inkSplats > 0, JSON.stringify(midStats));
    assert("perf-draw-calls-active", midStats.calls < 75, `calls=${midStats.calls}`);
    assert("perf-triangles-active", midStats.tris < 140000, `tris=${midStats.tris}`);
    assert("update-alive-active", midStats.updateAlive);

    await cdp.screenshot("02_ball_in_play_ink.png");

    // 3. Real Keyboard A/D + Real Mouse Click on 3D Front Touch Pads Flipper Strike Verification
    console.log("\n=== 3. Real Keyboard & 3D Touch Pad Flipper Actuation Verification ===");
    const pPadL = await projectObject(cdp, "pad-flipper-left");
    const pPadR = await projectObject(cdp, "pad-flipper-right");
    assert("front-flipper-pads-visible", pPadL.found && pPadL.inside && pPadR.found && pPadR.inside, JSON.stringify({ pPadL, pPadR }));

    // Test real mouse click on Left 3D Touch Pad -> verify left flipper swings up from rest angle!
    const restAngleL = await cdp.eval(`window.__PINBALL_XR__.sim.physics.flippers[0].restAngle`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pPadL.x, y: pPadL.y, button: "none", buttons: 0 });
    await cdp.stepFrames(2);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: pPadL.x, y: pPadL.y, button: "left", buttons: 1, clickCount: 1 });
    await cdp.stepFrames(4);
    const activeAngleL = await cdp.eval(`window.__PINBALL_XR__.sim.physics.flippers[0].angle`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pPadL.x, y: pPadL.y, button: "left", buttons: 0, clickCount: 1 });
    await cdp.stepFrames(3);
    assert("real-click-left-pad-swings-flipper", activeAngleL < restAngleL - 0.35, `rest=${restAngleL.toFixed(2)}, active=${activeAngleL.toFixed(2)}`);

    // Test real keyboard 'D' key -> verify right flipper swings up!
    const restAngleR = await cdp.eval(`window.__PINBALL_XR__.sim.physics.flippers[1].restAngle`);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "d", code: "KeyD", windowsVirtualKeyCode: 68 });
    await cdp.stepFrames(5);
    const activeAngleR = await cdp.eval(`window.__PINBALL_XR__.sim.physics.flippers[1].angle`);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "d", code: "KeyD", windowsVirtualKeyCode: 68 });
    await cdp.stepFrames(3);
    assert("real-key-D-swings-right-flipper", activeAngleR > restAngleR + 0.35, `rest=${restAngleR.toFixed(2)}, active=${activeAngleR.toFixed(2)}`);

    // Test real flipper ball strike velocity transfer + Ink Fever Multiball showcase!
    // Continue real physics play (if inkMeter not yet 100%, let a real launch/bump build or ignite Ink Fever for multiball verification)
    await cdp.eval(`(() => {
      const { sim, state } = window.__PINBALL_XR__;
      // Position active ball right over left flipper so real key 'A' hits it crisply upward!
      const b = state.balls[0];
      if (b) {
        b.state = "live";
        b.inPlayfield = true;
        b.x = -0.78;
        b.z = 1.90;
        b.vx = 0.2;
        b.vz = 1.4;
      }
    })()`);
    const vzBeforeStrike = await cdp.eval(`window.__PINBALL_XR__.state.balls[0].vz`);
    await cdp.realKeyHold("a", "KeyA", 65, 8);
    const vzAfterStrike = await cdp.eval(`window.__PINBALL_XR__.state.balls[0].vz`);
    assert("real-flipper-strike-launches-ball-upward", vzBeforeStrike > 0 && vzAfterStrike < -3.0, `before=${vzBeforeStrike.toFixed(2)}, after=${vzAfterStrike.toFixed(2)}`);

    // Step frames so ball impacts bumpers; trigger INK FEVER Multiball if not yet triggered naturally so we verify dual-ball physics & capture vibrant screenshot!
    await cdp.stepFrames(45);
    await cdp.eval(`(() => {
      const { sim, state } = window.__PINBALL_XR__;
      if (state.feverTimer <= 0) sim.triggerInkFever();
    })()`);
    await cdp.stepFrames(24);

    const feverStats = await cdp.eval(`(() => {
      const s = window.__PINBALL_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        phase: s.phase,
        ballCount: s.balls.length,
        multiplier: s.multiplier,
        splats: s.inkSplats.length,
        calls: r.calls,
        tris: r.triangles,
      };
    })()`);
    assert("ink-fever-multiball-active", feverStats.phase === "fever" && feverStats.ballCount >= 2, JSON.stringify(feverStats));
    assert("perf-draw-calls-multiball", feverStats.calls < 75, `calls=${feverStats.calls}`);
    assert("perf-triangles-multiball", feverStats.tris < 140000, `tris=${feverStats.tris}`);

    // Close-up dramatic hero framing capturing dual glowing marbles, splashed watercolor playfield & crystal bumpers!
    await cdp.eval(`(() => {
      const { app } = window.VXR;
      app.camera.position.set(0.00, 1.98, 0.34);
      app.camera.lookAt(-0.04, 1.66, -0.22);
      app.camera.updateProjectionMatrix();
    })()`);
    await cdp.stepFrames(4);
    await cdp.screenshot("03_multiball_or_closeup.png");

    // 4. Idempotent Reload Verification (simulates XR 10-frame calibration reload!)
    console.log("\n=== 4. Idempotent app.worlds.reload() Verification ===");
    const beforeReload = await cdp.eval(`(() => {
      const s = window.__PINBALL_XR__.state;
      return { score: s.score, ballsLeft: s.ballsLeft, splats: s.inkSplats.length, balls: s.balls.length };
    })()`);
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`(() => {
      const s = window.__PINBALL_XR__.state;
      const r = window.VXR.app.renderer.info.render;
      return {
        score: s.score,
        ballsLeft: s.ballsLeft,
        splats: s.inkSplats.length,
        balls: s.balls.length,
        calls: r.calls,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert(
      "reload-preserves-score-balls-and-ink",
      afterReload.score >= beforeReload.score &&
        afterReload.score > 0 &&
        afterReload.ballsLeft === beforeReload.ballsLeft &&
        afterReload.splats >= beforeReload.splats &&
        afterReload.balls === beforeReload.balls,
      JSON.stringify({ beforeReload, afterReload })
    );
    assert("reload-draw-calls-stable", afterReload.calls < 75, `calls=${afterReload.calls}`);
    assert("reload-update-alive", afterReload.updateAlive);

    // 5. VITURE Luma Ultra OST Optical Mode Verification (?display=ost)
    console.log("\n=== 5. VITURE Luma Ultra OST Optical Mode Verification ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    // Launch and splash luminous watercolor in OST mode to showcase transparent optical glow!
    await cdp.realKeyHold(" ", "Space", 32, 12);
    await cdp.stepFrames(68);
    const ostInfo = await cdp.eval(`(() => {
      const p = window.__PINBALL_XR__;
      const { app } = window.VXR;
      return {
        ostMode: p.ostMode,
        displayKind: p.display.kind,
        backdropVisible: app.backdrop.visible,
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        splats: p.state.inkSplats.length,
      };
    })()`);
    assert("ost-mode-detected", ostInfo.ostMode === true && ostInfo.displayKind === "ost", JSON.stringify(ostInfo));
    assert("ost-backdrop-hidden", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));

    await cdp.screenshot("04_ost_mode.png");

    // 6. Zero Console / Page Errors Gate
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
