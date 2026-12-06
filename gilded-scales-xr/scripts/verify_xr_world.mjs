/**
 * Gilded Scales V2 Flagship — Gate 2 Real-Browser & VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Drives REAL mouse & keyboard input across the full Alchemical Balatro V2 loop:
 *   1. Framework SHA-256 byte-identical check + boot metrics + House UI 4-corner & zero-overlap check
 *   2. Real mouse click on Occult Brazier Urn (burn card) & Blood Amber Wager (+25% target -> draw 2 & x2)
 *   3. Real click Auto Best & Ring Brass Bell -> Balatro domino combo -> Obsidian Monolith shatter -> Workshop
 *   4. Real click Workshop Offer #1 (mount new 3D Relic Statuette!) -> Enter Ante 2 Iron Shackle (curse_chain visible!)
 *   5. Rule 66a Quality HIGH/LOW toggle check + app.worlds.reload() idempotence + ?display=ost optical mode
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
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
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function pickDebugPort(preferred = 9232) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => {
      const s2 = net.createServer();
      s2.listen(0, "127.0.0.1", () => {
        const p = s2.address().port;
        s2.close(() => resolve(p));
      });
    });
    s.listen(preferred, "127.0.0.1", () => s.close(() => resolve(preferred)));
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
  const userDataDir = `/tmp/gilded-v2-chrome-${Date.now()}`;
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
        } else if (msg.method === "Runtime.exceptionThrown") {
          const d = msg.params.exceptionDetails;
          this.pageErrors.push(d.exception?.description || d.text);
        } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
          const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
          if (!txt.includes("favicon-64.png")) this.consoleErrors.push(txt);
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
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("Eval exception: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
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
  async realClick(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(2, 16);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await this.stepFrames(2, 16);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await this.stepFrames(3, 25);
  }
  async realKey(key, code, vk = null) {
    const keyCode = vk ?? key.toUpperCase().charCodeAt(0);
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode });
    await this.stepFrames(2, 20);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
    await this.stepFrames(3, 25);
  }
  async screenshot(outFile) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outFile, Buffer.from(res.data, "base64"));
    console.log(`  [Screenshot] ${outFile}`);
  }
  close() { try { this.ws?.close(); } catch (_) {} }
}

let passed = 0, failed = 0;
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS ${name}${detail ? " — " + detail : ""}`); }
  else { failed++; console.error(`FAIL ${name}${detail ? " — " + detail : ""}`); }
}

async function waitForWorldReady(cdp) {
  for (let i = 0; i < 80; i++) {
    const ok = await cdp.eval(`Boolean(window.VXR?.app?.worlds?.current?.id === "gilded-scales-xr" && window.__GILDED_SCALES__?.getState)`);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

async function projectObjectByName(cdp, name) {
  return cdp.eval(`(() => {
    const { app, THREE: T } = window.VXR;
    const obj = app.worlds.ctx.root.getObjectByName(${JSON.stringify(name)});
    if (!obj) return null;
    obj.updateWorldMatrix(true, false);
    const v = obj.getWorldPosition(new T.Vector3()).project(app.camera);
    const r = app.renderer.domElement.getBoundingClientRect();
    return { x: Math.round(r.left + (v.x + 1) * 0.5 * r.width), y: Math.round(r.top + (1 - v.y) * 0.5 * r.height) };
  })()`);
}

async function main() {
  verifyFrameworkByteIdentical();
  const { server, port: httpPort } = await startStaticServer();
  const cdpPort = await pickDebugPort(9232);
  console.log(`Launching headless Chrome on CDP port ${cdpPort}, HTTP port ${httpPort}...`);
  const { proc, targetWs, userDataDir } = await launchChrome(cdpPort);
  const cdp = new CDPClient(targetWs);

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const baseUrl = `http://127.0.0.1:${httpPort}/`;
    console.log(`\n=== 1. Boot, Metrics & House UI Geometry Gate (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    const ready = await waitForWorldReady(cdp);
    check("boot-world-ready", ready);
    await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
    await cdp.stepFrames(8, 33);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      return {
        worldId: app.worlds.current?.id,
        updateAlive: typeof app.worlds.current?.update === "function",
        errHidden: !errEl || getComputedStyle(errEl).display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        state: window.__GILDED_SCALES__.getState(),
      };
    })()`);
    check("boot-world-id", boot.worldId === "gilded-scales-xr", boot.worldId);
    check("boot-update-alive", boot.updateAlive);
    check("boot-error-hidden", boot.errHidden);
    check("boot-perf-calls", boot.calls <= 85, `calls=${boot.calls}`);
    check("boot-perf-tris", boot.tris < 140000, `tris=${boot.tris}`);
    check("boot-7-hand-cards", boot.state.handCount === 7, `hand=${boot.state.handCount}`);
    check("boot-starter-relic-statue", boot.state.relicStatuesCount === 1, JSON.stringify(boot.state.relics));
    check("boot-scales-tilted-toward-obsidian", boot.state.beamRotZ < -0.25, `beamRotZ=${boot.state.beamRotZ}`);

    // House UI zero overlap + all 4 corners strictly inside 1280x720 + zero interpenetration with table
    const uiAudit = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const btns = window.__GILDED_SCALES__.getUIButtons();
      const panel = window.__GILDED_SCALES__.getPanel();
      const stage = window.__GILDED_SCALES__.getStage();
      panel.root.updateMatrixWorld(true);
      stage.updateMatrixWorld(true);

      const localBoxes = btns.map((b) => {
        b.base.geometry.computeBoundingBox();
        const bb = b.base.geometry.boundingBox.clone();
        bb.translate(b.root.position);
        return { name: b.root.name, box: bb };
      });
      const overlaps = [];
      for (let i = 0; i < localBoxes.length; i++) {
        for (let j = i + 1; j < localBoxes.length; j++) {
          const a = localBoxes[i].box, b = localBoxes[j].box;
          const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
          const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
          if (ox > 0.001 && oy > 0.001) overlaps.push([localBoxes[i].name, localBoxes[j].name]);
        }
      }

      const r = app.renderer.domElement.getBoundingClientRect();
      const cardEl = document.querySelector(".card, #card");
      const cardRect = cardEl ? cardEl.getBoundingClientRect() : { left: 0, right: 0, top: 0, bottom: 0 };
      const outOfView = [];
      const cardHits = [];
      for (const b of btns) {
        b.base.geometry.computeBoundingBox();
        const bb = b.base.geometry.boundingBox;
        const corners = [
          new T.Vector3(bb.min.x, bb.min.y, 0),
          new T.Vector3(bb.max.x, bb.min.y, 0),
          new T.Vector3(bb.max.x, bb.max.y, 0),
          new T.Vector3(bb.min.x, bb.max.y, 0),
        ];
        for (const c of corners) {
          c.applyMatrix4(b.root.matrixWorld).project(app.camera);
          const px = r.left + (c.x + 1) * 0.5 * r.width;
          const py = r.top + (1 - c.y) * 0.5 * r.height;
          if (px < 2 || px > r.width - 2 || py < 2 || py > r.height - 2) {
            outOfView.push({ name: b.root.name, px: Math.round(px), py: Math.round(py) });
          }
          if (cardRect.right > 0 && px >= cardRect.left && px <= cardRect.right && py >= cardRect.top && py <= cardRect.bottom) {
            cardHits.push(b.root.name);
          }
        }
      }

      const tableBox = new T.Box3().setFromObject(stage);
      const panelBox = new T.Box3().setFromObject(panel.root);
      const interpenetrate = tableBox.intersectsBox(panelBox);
      return {
        overlaps,
        outOfView,
        cardHits,
        interpenetrate,
        tableMaxX: Number(tableBox.max.x.toFixed(3)),
        panelMinX: Number(panelBox.min.x.toFixed(3)),
      };
    })()`);
    check("ui-buttons-zero-overlap", uiAudit.overlaps.length === 0, JSON.stringify(uiAudit.overlaps));
    check("ui-buttons-4-corners-in-viewport", uiAudit.outOfView.length === 0, JSON.stringify(uiAudit.outOfView));
    check("ui-clear-of-entry-card", uiAudit.cardHits.length === 0, JSON.stringify(uiAudit.cardHits));
    check("table-panel-zero-interpenetration", !uiAudit.interpenetrate, `tableMaxX=${uiAudit.tableMaxX} panelMinX=${uiAudit.panelMinX}`);

    await cdp.screenshot(path.join(ARTIFACT_OUT, "01_initial.png"));

    console.log("\n=== 2. Real-Input Occult Brazier Burn, Blood Amber Wager & Balatro Combo ===");
    // Burn 1 card in Occult Brazier Urn via real click on brazier-urn-hit
    const brazierPt = await projectObjectByName(cdp, "brazier-urn-hit");
    check("brazier-projected", Boolean(brazierPt), JSON.stringify(brazierPt));
    await cdp.realClick(brazierPt.x, brazierPt.y);
    const afterBurn = await cdp.eval(`window.__GILDED_SCALES__.getState()`);
    check("real-brazier-burn-card", afterBurn.totalBurned === 1 && afterBurn.discardsLeft === 1, `burned=${afterBurn.totalBurned} discards=${afterBurn.discardsLeft}`);

    // Trigger Crimson Blood-Amber Wager via real click on blood-amber-hit (+25% target -> draw + final x2!)
    const pactPt = await projectObjectByName(cdp, "blood-amber-hit");
    check("blood-amber-projected", Boolean(pactPt), JSON.stringify(pactPt));
    await cdp.realClick(pactPt.x, pactPt.y);
    await cdp.stepFrames(18, 33);
    const afterPact = await cdp.eval(`window.__GILDED_SCALES__.getState()`);
    check("real-blood-pact-active", afterPact.bloodPactActiveThisHand === true && afterPact.targetScore > 350, `target=${afterPact.targetScore}`);

    // Click Auto Best button to play optimal Balatro hand onto central 4 alchemy slots!
    const autoPt = await projectObjectByName(cdp, "btn-auto-best");
    await cdp.realClick(autoPt.x, autoPt.y);
    await cdp.stepFrames(6, 33);
    const afterPlay = await cdp.eval(`(() => ({
      state: window.__GILDED_SCALES__.getState(),
      calls: window.VXR.app.renderer.info.render.calls,
      tris: window.VXR.app.renderer.info.render.triangles,
    }))()`);
    check("real-cards-slotted", afterPlay.state.playedCount >= 2, `played=${afterPlay.state.playedCount}`);
    check("combat-perf-within-budget", afterPlay.calls <= 90 && afterPlay.tris < 140000, `calls=${afterPlay.calls} tris=${afterPlay.tris}`);
    await cdp.screenshot(path.join(ARTIFACT_OUT, "02_cards_and_combo.png"));

    // Real click on Brass Bell to trigger Balatro domino combo -> shatter Obsidian Counterweight!
    const bellPt = await projectObjectByName(cdp, "alchemy-bell-hit");
    check("bell-projected", Boolean(bellPt), JSON.stringify(bellPt));
    await cdp.realClick(bellPt.x, bellPt.y);
    await cdp.stepFrames(85, 33);

    // If first hand didn't break Ante 1 target yet (rare with x2 blood pact), play one more best hand + Space
    let postSettle = await cdp.eval(`window.__GILDED_SCALES__.getState()`);
    if (postSettle.phase === "play") {
      await cdp.realClick(autoPt.x, autoPt.y);
      await cdp.stepFrames(5, 33);
      await cdp.realKey(" ", "Space", 32);
      await cdp.stepFrames(85, 33);
      postSettle = await cdp.eval(`window.__GILDED_SCALES__.getState()`);
    }
    check("balatro-combo-scored", postSettle.lastComboScore > 0, `score=${postSettle.lastComboScore} formula=${postSettle.lastFormulaName}`);
    check("obsidian-shattered-into-workshop", postSettle.obsidianShattered === true && postSettle.phase === "workshop", `phase=${postSettle.phase} round=${postSettle.roundScore}/${postSettle.targetScore}`);
    check("scales-tipped-to-player-victory", postSettle.beamRotZ > 0.20 && postSettle.goldIngotsOnPan >= 2, `beamRotZ=${postSettle.beamRotZ} ingots=${postSettle.goldIngotsOnPan}`);
    await cdp.screenshot(path.join(ARTIFACT_OUT, "03_scales_tipped_workshop.png"));

    console.log("\n=== 3. Workshop 3D Relic Claim -> Ante 2 Iron Shackle Boss Blind ===");
    const offer0Pt = await projectObjectByName(cdp, "workshop-offer-0");
    check("workshop-offer-0-projected", Boolean(offer0Pt), JSON.stringify(offer0Pt));
    await cdp.realClick(offer0Pt.x, offer0Pt.y);
    await cdp.stepFrames(14, 33);
    const ante2 = await cdp.eval(`window.__GILDED_SCALES__.getState()`);
    check("ante2-entered-with-2nd-relic", ante2.ante === 2 && ante2.relicStatuesCount === 2, `ante=${ante2.ante} relics=${JSON.stringify(ante2.relics)}`);
    check("ante2-physical-curse-chain-locks-slot4", ante2.lockedSlot === 3 && ante2.curseChainVisible === true, `lockedSlot=${ante2.lockedSlot}`);
    await cdp.screenshot(path.join(ARTIFACT_OUT, "04_ante2_curse_chain.png"));

    console.log("\n=== 4. Rule 66a Quality Toggle & Idempotent app.worlds.reload() ===");
    const qualPt = await projectObjectByName(cdp, "btn-quality");
    await cdp.realClick(qualPt.x, qualPt.y);
    const afterQual = await cdp.eval(`({ q: window.__GILDED_SCALES__.getState().qualityMode, shadow: window.VXR.app.renderer.shadowMap.enabled })`);
    check("rule66a-quality-low-toggled", afterQual.q === "low" && afterQual.shadow === false, JSON.stringify(afterQual));

    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
    await cdp.stepFrames(6, 33);
    const afterReload = await cdp.eval(`({ state: window.__GILDED_SCALES__.getState(), alive: typeof window.VXR.app.worlds.current?.update === "function" })`);
    check("reload-preserves-ante2-and-relics", afterReload.state.ante === 2 && afterReload.state.relicStatuesCount === 2 && afterReload.state.curseChainVisible === true, JSON.stringify(afterReload.state.relics));
    check("reload-update-alive", afterReload.alive);

    console.log("\n=== 5. VITURE Luma Ultra OST Optical Mode (?display=ost) ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
    await cdp.stepFrames(8, 33);
    const ost = await cdp.eval(`(() => ({
      disp: window.__GILDED_SCALES__.getDisplay(),
      shadow: window.VXR.app.renderer.shadowMap.enabled,
      calls: window.VXR.app.renderer.info.render.calls,
      tris: window.VXR.app.renderer.info.render.triangles,
    }))()`);
    check("ost-mode-active", ost.disp.ostMode === true && ost.disp.backdropVisible === false && ost.shadow === false, JSON.stringify(ost));
    await cdp.screenshot(path.join(ARTIFACT_OUT, "05_ost_mode.png"));

    check("zero-console-errors", cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors));
    check("zero-page-errors", cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors));
  } finally {
    cdp.close();
    proc.kill("SIGKILL");
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    server.closeAllConnections?.();
    server.close();
  }

  console.log(`\n=== GATE 2 SUMMARY: ${passed} PASSED, ${failed} FAILED ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
