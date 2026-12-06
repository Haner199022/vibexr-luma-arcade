/**
 * Gilded Scales XR (金秤密牌) — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Preferred CDP port: 9232 (auto-fallbacks to free port if busy).
 * Drives REAL mouse clicks & keyboard events per vibeXR SKILL.md rules U18/U19.
 */
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/gilded-scales-xr";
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

function findAvailablePort(preferred = 9232) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", () => {
      const fb = net.createServer();
      fb.unref();
      fb.listen(0, "127.0.0.1", () => {
        const p = fb.address().port;
        fb.close(() => resolve(p));
      });
    });
    srv.listen(preferred, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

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
  const userDataDir = `/tmp/gilded-chrome-${Date.now()}`;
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
  async realHover(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(8);
  }
  async realClick(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(3);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await this.stepFrames(2);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await this.stepFrames(4);
  }
  async realKey(key, code, vk) {
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk || key.charCodeAt(0) });
    await this.stepFrames(2);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk || key.charCodeAt(0) });
    await this.stepFrames(4);
  }
  async stepFrames(n = 1, dtMs = 33) {
    return this.eval(`(() => {
      const { app } = window.VXR;
      for (let i = 0; i < ${n}; i++) {
        app.last = performance.now() - ${dtMs};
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
      `Boolean(window.VXR && window.VXR.app && window.__GILDED_XR__ && window.VXR.app.worlds.current?.id === "gilded-scales-xr")`
    );
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(8);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for GildedScalesXR world to initialize");
}

async function projectObject(cdp, name) {
  return cdp.eval(`(() => {
    const { app, THREE: T } = window.VXR;
    const root = app.worlds.ctx.root;
    const obj = root.getObjectByName(${JSON.stringify(name)});
    if (!obj) return { found: false };
    obj.updateWorldMatrix(true, true);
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
  const debugPort = await findAvailablePort(9232);
  console.log(`Using Chrome CDP port: ${debugPort}`);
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
    console.log(`\n=== 1. Desktop Boot, UI Layout & 3D Interpenetration Gate (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const g = window.__GILDED_XR__;
      const errEl = document.getElementById("error");
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        handLen: g.state.hand.length,
        hasBeam: Boolean(g.sim.beamArm),
        hasPanL: Boolean(g.sim.panLeft),
        hasPanR: Boolean(g.sim.panRight),
      };
    })()`);
    assert("boot-world-id", boot.worldId === "gilded-scales-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("boot-scales-articulated-nodes", boot.hasBeam && boot.hasPanL && boot.hasPanR, JSON.stringify(boot));
    assert("boot-5-cards-in-hand", boot.handLen === 5, `hand=${boot.handLen}`);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Strict UI Gate: Button local Box3 zero-overlap, ALL 4 CORNERS of every button inside 1280x720,
    // zero overlap with left Entry Card, and ZERO 3D Box3 interpenetration between table and UI panel!
    const layoutCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui, tableModel, stageGroup } = window.__GILDED_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
      stageGroup.updateWorldMatrix(true, true);

      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();
      const boxes = [];
      const cornerOut = [];
      const cardOverlap = [];

      for (const b of ui.allButtons) {
        b.base.geometry.computeBoundingBox();
        const lb = b.base.geometry.boundingBox.clone();
        boxes.push({ name: b.root.name, box: lb.clone().translate(b.root.position) });

        // Test all 4 front corners of each button in screen space!
        const corners = [
          new T.Vector3(lb.min.x, lb.min.y, lb.max.z),
          new T.Vector3(lb.max.x, lb.min.y, lb.max.z),
          new T.Vector3(lb.min.x, lb.max.y, lb.max.z),
          new T.Vector3(lb.max.x, lb.max.y, lb.max.z),
        ];
        b.base.updateWorldMatrix(true, false);
        for (const c of corners) {
          c.applyMatrix4(b.base.matrixWorld).project(app.camera);
          const cx = r.left + (c.x + 1) * 0.5 * r.width;
          const cy = r.top + (1 - c.y) * 0.5 * r.height;
          if (cx < 0 || cx > r.width || cy < 0 || cy > r.height) {
            cornerOut.push({ name: b.root.name, cx: +cx.toFixed(1), cy: +cy.toFixed(1) });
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

      // Check 3D table footprint vs UI panel Box3 interpenetration
      const tableBox = new T.Box3().setFromObject(tableModel);
      const panelBox = new T.Box3().setFromObject(panel);
      const interpenetrate = tableBox.intersectsBox(panelBox);

      return {
        buttonCount: boxes.length,
        overlaps,
        cornerOut,
        cardOverlap: [...new Set(cardOverlap)],
        interpenetrate,
        tableMaxX: +tableBox.max.x.toFixed(3),
        panelMinX: +panelBox.min.x.toFixed(3),
      };
    })()`);

    assert("ui-buttons-zero-overlap", layoutCheck.overlaps.length === 0, JSON.stringify(layoutCheck.overlaps));
    assert("ui-buttons-all-4-corners-in-viewport", layoutCheck.cornerOut.length === 0, JSON.stringify(layoutCheck.cornerOut));
    assert("ui-buttons-clear-of-entry-card", layoutCheck.cardOverlap.length === 0, JSON.stringify(layoutCheck.cardOverlap));
    assert(
      "table-and-panel-zero-interpenetration",
      layoutCheck.interpenetrate === false,
      `tableMaxX=${layoutCheck.tableMaxX}, panelMinX=${layoutCheck.panelMinX}`
    );

    await cdp.screenshot("01_initial.png");

    // 2. Real Mouse & Keyboard Gameplay: Play Combo Cards (Golem + Quicksilver + Astral Prism + Surge)
    console.log("\n=== 2. Real Input: Parallax Foil Card Play & Multiplier Combo ===");
    // Click hand-card-0 (Iron Golem) -> Click player-slot-1
    const pCard0 = await projectObject(cdp, "hand-card-0");
    assert("hand-card-0-visible", pCard0.found && pCard0.inside, `(${pCard0.x?.toFixed(0)}, ${pCard0.y?.toFixed(0)})`);
    await cdp.realHover(pCard0.x, pCard0.y);
    await cdp.realClick(pCard0.x, pCard0.y);
    const pSlot1 = await projectObject(cdp, "player-slot-1");
    assert("player-slot-1-visible", pSlot1.found && pSlot1.inside, `(${pSlot1.x?.toFixed(0)}, ${pSlot1.y?.toFixed(0)})`);
    await cdp.realClick(pSlot1.x, pSlot1.y);

    // Play remaining synergy cards via real keyboard keys (1 twice = smart-place Quicksilver next to Golem; then Astral Prism; then 0-cost Aether Surge!)
    await cdp.realKey("1", "Digit1", 49);
    await cdp.realKey("1", "Digit1", 49);
    await cdp.realKey("1", "Digit1", 49);
    await cdp.realKey("1", "Digit1", 49);
    // Also check if 0-cost Aether Surge is in hand and play it via real keys
    const surgeIdx = await cdp.eval(`window.__GILDED_XR__.state.hand.findIndex(h => h.cardId === "alchemical_surge")`);
    if (surgeIdx >= 0 && surgeIdx < 5) {
      const k = String(surgeIdx + 1);
      await cdp.realKey(k, `Digit${k}`, 49 + surgeIdx);
      await cdp.realKey(k, `Digit${k}`, 49 + surgeIdx);
    }

    await cdp.stepFrames(20);
    const placedInfo = await cdp.eval(`(() => {
      const s = window.__GILDED_XR__.state;
      return {
        placed: s.playerSlots.filter(Boolean).map(c => c.cardId),
        aether: s.aether,
        calls: window.VXR.app.renderer.info.render.calls,
        tris: window.VXR.app.renderer.info.render.triangles,
      };
    })()`);
    assert("real-input-placed-synergy-cards", placedInfo.placed.length >= 2, JSON.stringify(placedInfo));
    await cdp.screenshot("02_cards_and_combo.png");

    // 3. Real Click on Brass Settlement Bell -> Combo Explosion & Articulated Scales Tipping!
    console.log("\n=== 3. Real Click Brass Bell -> Multiplier Explosion, Gold Weights & Reward Draft ===");
    const pBell = await projectObject(cdp, "alchemy-bell-hit");
    assert("brass-bell-visible", pBell.found && pBell.inside, `(${pBell.x?.toFixed(0)}, ${pBell.y?.toFixed(0)})`);
    await cdp.realClick(pBell.x, pBell.y);

    // Step frames through beat-by-beat combo explosion + flying gold weights landing in pan_right (dt=33ms -> 68 steps = 2.2s)
    // Move mouse slightly clear of bell so the hover outline doesn't stay painted over the brass bell during reward shot
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 10, button: "none", buttons: 0 });
    await cdp.stepFrames(68, 33);

    const afterBell = await cdp.eval(`(() => {
      const g = window.__GILDED_XR__;
      const s = g.state;
      const beamRotZ = g.sim.beamArm ? g.sim.beamArm.rotation.z : 0;
      const panRPool = g.sim.panRight ? g.sim.panRight.getObjectByName("pan-right-weights") : null;
      const panRWeights = panRPool ? panRPool.count : 0;
      const r = window.VXR.app.renderer.info.render;
      return {
        phase: s.phase,
        lastBaseDamage: s.lastBaseDamage,
        lastMultiplier: s.lastMultiplier,
        lastComboScore: s.lastComboScore,
        scaleBalance: s.scaleBalance,
        totalWeightsTipped: s.totalWeightsTipped,
        beamRotZ: +beamRotZ.toFixed(4),
        panRWeights,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);

    assert("combo-score-positive", afterBell.lastComboScore > 0, JSON.stringify(afterBell));
    assert("scales-tipped-toward-enemy", afterBell.scaleBalance > 0 && afterBell.totalWeightsTipped > 0 && afterBell.panRWeights > 0, JSON.stringify(afterBell));
    assert("beam-arm-physically-rotated", Math.abs(afterBell.beamRotZ) > 0.05, `beamRotZ=${afterBell.beamRotZ}`);
    assert("perf-draw-calls-combat", afterBell.calls < 75, `calls=${afterBell.calls}`);
    assert("perf-triangles-combat", afterBell.tris < 140000, `tris=${afterBell.tris}`);
    assert("update-alive-after-combo", afterBell.updateAlive);

    // If Stage 1 not yet cleared to +5 on turn 1, play one more quick turn via real keyboard to trigger Reward Draft!
    let curPhase = afterBell.phase;
    for (let extraTurn = 0; extraTurn < 3 && curPhase === "play"; extraTurn++) {
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey("1", "Digit1", 49);
      await cdp.realKey(" ", "Space", 32);
      await cdp.stepFrames(68, 33);
      curPhase = await cdp.eval(`window.__GILDED_XR__.state.phase`);
    }

    const rewardCheck = await cdp.eval(`(() => {
      const g = window.__GILDED_XR__;
      return {
        phase: g.state.phase,
        scaleBalance: g.state.scaleBalance,
        beamRotZ: +(g.sim.beamArm?.rotation.z || 0).toFixed(4),
        rewardCount: g.state.rewardChoices.length,
        stageIndex: g.state.stageIndex,
      };
    })()`);
    assert("stage-1-cleared-into-reward-draft", rewardCheck.phase === "reward" && rewardCheck.rewardCount === 3, JSON.stringify(rewardCheck));
    await cdp.screenshot("03_scales_tipped_reward.png");

    // Claim 3D Reward Draft card #1 via REAL click to advance to Stage 2 (Mithril Alchemist)!
    const pRew0 = await projectObject(cdp, "reward-card-0");
    assert("reward-card-0-visible", pRew0.found && pRew0.inside, `(${pRew0.x?.toFixed(0)}, ${pRew0.y?.toFixed(0)})`);
    await cdp.realClick(pRew0.x, pRew0.y);
    await cdp.stepFrames(12);

    const stage2Info = await cdp.eval(`({
      stageIndex: window.__GILDED_XR__.state.stageIndex,
      phase: window.__GILDED_XR__.state.phase,
      rewardsClaimed: window.__GILDED_XR__.state.rewardsClaimed,
      deckSize: window.__GILDED_XR__.state.deck.length,
      relics: window.__GILDED_XR__.state.relics,
    })`);
    assert("advanced-to-stage-2-after-reward", stage2Info.stageIndex === 1 && stage2Info.rewardsClaimed === 1, JSON.stringify(stage2Info));

    // 4. Idempotent Reload Test (app.worlds.reload() preserves roguelike progression!)
    console.log("\n=== 4. Idempotent Reload Verification ===");
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const afterReload = await cdp.eval(`({
      stageIndex: window.__GILDED_XR__.state.stageIndex,
      rewardsClaimed: window.__GILDED_XR__.state.rewardsClaimed,
      deckSize: window.__GILDED_XR__.state.deck.length,
      relicsCount: window.__GILDED_XR__.state.relics.length,
      calls: window.VXR.app.renderer.info.render.calls,
      tris: window.VXR.app.renderer.info.render.triangles,
      updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
    })`);
    assert(
      "reload-preserves-roguelike-state",
      afterReload.stageIndex === stage2Info.stageIndex &&
        afterReload.rewardsClaimed === stage2Info.rewardsClaimed &&
        afterReload.deckSize === stage2Info.deckSize &&
        afterReload.relicsCount === stage2Info.relics.length,
      JSON.stringify({ stage2Info, afterReload })
    );
    assert("reload-perf-within-budget", afterReload.calls < 75 && afterReload.tris < 140000, JSON.stringify(afterReload));
    assert("reload-update-alive", afterReload.updateAlive);

    // 5. VITURE Luma Ultra OST Optical Mode (?display=ost)
    console.log("\n=== 5. VITURE Luma Ultra OST Optical Mode Verification ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    const ostInfo = await cdp.eval(`(() => {
      const g = window.__GILDED_XR__;
      const { app } = window.VXR;
      return {
        ostMode: g.ostMode,
        displayKind: g.display.kind,
        backdropVisible: app.backdrop.visible,
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
      };
    })()`);
    assert("ost-mode-detected", ostInfo.ostMode === true && ostInfo.displayKind === "ost", JSON.stringify(ostInfo));
    assert("ost-backdrop-disabled", ostInfo.backdropVisible === false, `backdropVisible=${ostInfo.backdropVisible}`);
    assert("ost-perf-within-budget", ostInfo.calls < 75 && ostInfo.tris < 140000, JSON.stringify(ostInfo));
    await cdp.screenshot("04_ost_mode.png");

    // 6. Zero Console & Page Errors Gate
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
