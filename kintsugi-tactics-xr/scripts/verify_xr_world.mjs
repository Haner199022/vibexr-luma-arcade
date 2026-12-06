/**
 * Kintsugi Tactics XR (金缮棋阵) — Gate 2 Automated Real-Browser + VITURE OST Verification Suite
 * Zero external npm dependencies (Node 22 native WebSocket + macOS Chrome CDP).
 * Drives REAL mouse moves/clicks & keyboard events per vibeXR SKILL.md U18/U19.
 */
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PROJ_DIR = "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/kintsugi-tactics-xr";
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
      resolve({ server, port: server.address().port });
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, "127.0.0.1");
  });
}

async function pickDebugPort(preferred = 9231) {
  for (let p = preferred; p < preferred + 40; p++) {
    if (await isPortFree(p)) return p;
  }
  return preferred + Math.floor(Math.random() * 400);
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
  const userDataDir = `/tmp/kintsugi-chrome-${Date.now()}`;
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
  async realMove(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await this.stepFrames(4);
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
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
    await this.stepFrames(2);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
    await this.stepFrames(3);
  }
  async stepFrames(n = 1) {
    return this.eval(`(() => {
      const { app } = window.VXR;
      for (let i = 0; i < ${n}; i++) {
        app.last = performance.now() - 1000 / 30;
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
    const ready = await cdp.eval(`Boolean(window.VXR && window.VXR.app && window.__KINTSUGI_XR__ && window.VXR.app.worlds.current?.id === "kintsugi-tactics-xr")`);
    if (ready) {
      await cdp.eval(`window.VXR.app.renderer.setAnimationLoop(null);`);
      await cdp.stepFrames(8);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for KintsugiTacticsXR world to initialize");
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
  const debugPort = await pickDebugPort(9231);
  console.log(`Launching headless Chrome on CDP port ${debugPort} (HTTP :${httpPort})...`);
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
    console.log(`\n=== 1. Initial Scene, Geometry Separation & UI Contract (${baseUrl}) ===`);
    await cdp.send("Page.navigate", { url: baseUrl });
    await waitForWorldReady(cdp);

    const boot = await cdp.eval(`(() => {
      const { app } = window.VXR;
      const errEl = document.getElementById("error");
      const k = window.__KINTSUGI_XR__;
      return {
        worldId: app.worlds.current?.id,
        hasUpdate: typeof app.worlds.current?.update === "function",
        errorHidden: !errEl || errEl.hidden || errEl.style.display === "none",
        calls: app.renderer.info.render.calls,
        tris: app.renderer.info.render.triangles,
        turn: k.state.turn,
        gridHp: k.state.gridHp,
        intentNodes: k.engine.getIntentChildCount(),
      };
    })()`);
    assert("boot-world-id", boot.worldId === "kintsugi-tactics-xr", boot.worldId);
    assert("boot-update-alive", boot.hasUpdate);
    assert("boot-error-hidden", boot.errorHidden);
    assert("boot-enemy-telegraphs-visible", boot.intentNodes >= 3, `intentNodes=${boot.intentNodes}`);
    assert("perf-draw-calls-boot", boot.calls < 75, `calls=${boot.calls}`);
    assert("perf-triangles-boot", boot.tris < 140000, `tris=${boot.tris}`);

    // Rigorous Spatial Layout & UI Contract Checks (Local Box3 zero-overlap, all 4 corners inside 1280x720, zero board-panel intersection!)
    const layoutCheck = await cdp.eval(`(() => {
      const { app, THREE: T } = window.VXR;
      const { ui, stageGroup } = window.__KINTSUGI_XR__;
      const panel = ui.panel.root;
      panel.updateWorldMatrix(true, true);
      stageGroup.updateWorldMatrix(true, true);

      const r = app.renderer.domElement.getBoundingClientRect();
      const card = document.querySelector("#overlay .card")?.getBoundingClientRect();
      const boxes = [];
      const offscreenButtons = [];
      const cardOverlaps = [];

      for (const b of ui.allButtons) {
        b.base.geometry.computeBoundingBox();
        const box = b.base.geometry.boundingBox.clone().translate(b.root.position);
        boxes.push({ name: b.root.name, box });
        const wp = b.root.getWorldPosition(new T.Vector3()).project(app.camera);
        const cx = r.left + (wp.x + 1) * 0.5 * r.width;
        const cy = r.top + (1 - wp.y) * 0.5 * r.height;
        if (cx < 0 || cx > r.width || cy < 0 || cy > r.height) offscreenButtons.push({ name: b.root.name, cx, cy });
        if (card && cx >= card.left && cx <= card.right && cy >= card.top && cy <= card.bottom) {
          cardOverlaps.push(b.root.name);
        }
      }

      const btnOverlaps = [];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].box, b = boxes[j].box;
          const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
          const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
          if (ox > 0.0005 && oy > 0.0005) btnOverlaps.push(boxes[i].name + " <-> " + boxes[j].name);
        }
      }

      // Check all 4 outer corners of the UI panel project strictly inside 1280x720 viewport & clear of Entry Card
      const blocker = panel.getObjectByName("console-ray-blocker");
      blocker.geometry.computeBoundingBox();
      const pb = blocker.geometry.boundingBox;
      const cornersLocal = [
        new T.Vector3(pb.min.x, pb.min.y, 0),
        new T.Vector3(pb.max.x, pb.min.y, 0),
        new T.Vector3(pb.max.x, pb.max.y, 0),
        new T.Vector3(pb.min.x, pb.max.y, 0),
      ];
      const cornersScreen = cornersLocal.map((pt) => {
        const w = pt.clone().applyMatrix4(panel.matrixWorld).project(app.camera);
        const sx = r.left + (w.x + 1) * 0.5 * r.width;
        const sy = r.top + (1 - w.y) * 0.5 * r.height;
        return { sx: Math.round(sx), sy: Math.round(sy), inView: sx >= 0 && sx <= r.width && sy >= 0 && sy <= r.height };
      });

      // Check 3D world-space non-intersection between Tactics Board mesh and Tactical Console Panel
      const boardObj = stageGroup.getObjectByName("tactics-board-mesh");
      const boardBox = new T.Box3().setFromObject(boardObj);
      const panelBox = new T.Box3().setFromObject(panel);
      const boardPanelIntersect = boardBox.intersectsBox(panelBox);
      const gapX = panelBox.min.x - boardBox.max.x;

      return {
        buttonCount: boxes.length,
        btnOverlaps,
        offscreenButtons,
        cardOverlaps,
        cornersScreen,
        allCornersInView: cornersScreen.every((c) => c.inView),
        boardPanelIntersect,
        gapX: Number(gapX.toFixed(4)),
      };
    })()`);

    assert("ui-buttons-zero-overlap", layoutCheck.btnOverlaps.length === 0, JSON.stringify(layoutCheck.btnOverlaps));
    assert("ui-buttons-all-onscreen", layoutCheck.offscreenButtons.length === 0, JSON.stringify(layoutCheck.offscreenButtons));
    assert("ui-panel-4-corners-in-viewport", layoutCheck.allCornersInView, JSON.stringify(layoutCheck.cornersScreen));
    assert("ui-panel-clear-of-entry-card", layoutCheck.cardOverlaps.length === 0, JSON.stringify(layoutCheck.cardOverlaps));
    assert("3d-board-panel-zero-intersection", layoutCheck.boardPanelIntersect === false, `gapX=${layoutCheck.gapX}m`);

    await cdp.screenshot("01_initial.png");

    // 2. Real Keyboard + Mouse Tactical Loop (Select -> Move -> Undo -> Re-move -> Hover Knockback Preview -> Lava Kill -> Artillery Redirect!)
    console.log("\n=== 2. Real-Input Tactical Move, Knockback Preview & Lava-Kill Chain ===");

    // Press keyboard '1' to select Kintsugi Warden
    await cdp.realKey("1", "Digit1");
    await cdp.stepFrames(12);
    const afterSelect1 = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      const wObj = window.VXR.app.worlds.ctx.root.getObjectByName("unit-warden");
      return {
        selected: k.state.selectedUnitId,
        moveCount: k.engine.getActiveMoveSet().length,
        wardenY: Number((wObj?.position.y || 0).toFixed(3)),
      };
    })()`);
    assert("real-key-1-select-warden", afterSelect1.selected === "warden" && afterSelect1.moveCount > 0, JSON.stringify(afterSelect1));
    assert("selected-unit-graceful-levitation", afterSelect1.wardenY > 0.22, `y=${afterSelect1.wardenY}`);

    // Real mouse click on tile (4, 1) to move Warden adjacent to Obsidian Beetle at (3, 1)
    const pTile41 = await projectObject(cdp, "tile-hit-4-1");
    assert("tile-4-1-visible", pTile41.found && pTile41.inside, `(${pTile41.x?.toFixed(0)}, ${pTile41.y?.toFixed(0)})`);
    await cdp.realClick(pTile41.x, pTile41.y);
    await cdp.stepFrames(12);
    const afterMove = await cdp.eval(`(() => {
      const u = window.__KINTSUGI_XR__.state.units.find(x => x.id === "warden");
      return { col: u.col, row: u.row, moved: u.moved, canUndo: Boolean(u.moveOrigin) };
    })()`);
    assert("real-click-move-warden-to-4-1", afterMove.col === 4 && afterMove.row === 1 && afterMove.canUndo, JSON.stringify(afterMove));

    // Verify Undo Move via real click on btn-undo-move, then re-move to (4, 1)
    const pBtnUndo = await projectObject(cdp, "btn-undo-move");
    await cdp.realClick(pBtnUndo.x, pBtnUndo.y);
    await cdp.stepFrames(10);
    const afterUndo = await cdp.eval(`(() => {
      const u = window.__KINTSUGI_XR__.state.units.find(x => x.id === "warden");
      return { col: u.col, row: u.row, moved: u.moved };
    })()`);
    assert("real-click-undo-move", afterUndo.col === 4 && afterUndo.row === 0 && afterUndo.moved === false, JSON.stringify(afterUndo));

    // Move back to (4, 1) cleanly via real click
    await cdp.realClick(pTile41.x, pTile41.y);
    await cdp.stepFrames(12);

    // Real mouse HOVER over Obsidian Beetle e1 at (3, 1) to trigger 3D Golden Knockback + Lava Kill Preview!
    const pEnemy1 = await projectObject(cdp, "unit-hit-e1");
    assert("enemy-e1-visible", pEnemy1.found && pEnemy1.inside, `(${pEnemy1.x?.toFixed(0)}, ${pEnemy1.y?.toFixed(0)})`);
    await cdp.realMove(pEnemy1.x, pEnemy1.y);
    await cdp.stepFrames(6);
    const previewInfo = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      return {
        previewChildren: k.engine.getPreviewChildCount(),
        banner: k.state.bannerText,
      };
    })()`);
    assert("hover-3d-knockback-preview-active", previewInfo.previewChildren >= 3 && previewInfo.banner.includes("LAVA KILL"), JSON.stringify(previewInfo));
    await cdp.screenshot("02_aim_knockback.png");

    // Real mouse CLICK on Obsidian Beetle e1 to execute Shield Ram -> knock into Lava (2, 1) Instant Kill!
    await cdp.realClick(pEnemy1.x, pEnemy1.y);
    await cdp.stepFrames(8);

    // Command Archer ('2' at (0,0)) -> fire piercing laser arrow straight into Artillery e2 (1,0), pushing it to (2,0) & redirecting red arc off West Spire!
    await cdp.realKey("2", "Digit2");
    await cdp.stepFrames(5);
    const pEnemy2 = await projectObject(cdp, "unit-hit-e2");
    await cdp.realClick(pEnemy2.x, pEnemy2.y);
    await cdp.stepFrames(10); // laser hits & pushes Artillery to (2,0)!

    const afterCombat = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      const e1 = k.state.units.find(x => x.id === "e1");
      const e2 = k.state.units.find(x => x.id === "e2");
      const r = window.VXR.app.renderer.info.render;
      return {
        e1Alive: e1.alive,
        e2Col: e2.col,
        e2Row: e2.row,
        e2NewTargetCol: e2.col + e2.intent.dx,
        e2NewTargetRow: e2.row + e2.intent.dz,
        lavaKills: k.state.lavaKills,
        score: k.state.score,
        calls: r.calls,
        tris: r.triangles,
      };
    })()`);
    assert("lava-instant-kill-verified", afterCombat.e1Alive === false && afterCombat.lavaKills >= 1 && afterCombat.score >= 300, JSON.stringify(afterCombat));
    assert("archer-knockback-redirected-artillery", afterCombat.e2Col === 2 && afterCombat.e2NewTargetCol === 2, JSON.stringify(afterCombat));
    assert("perf-draw-calls-combat", afterCombat.calls < 75, `calls=${afterCombat.calls}`);
    assert("perf-triangles-combat", afterCombat.tris < 140000, `tris=${afterCombat.tris}`);

    await cdp.screenshot("03_combat_impact.png");

    // 3. End Turn via real Space key -> resolve enemy phase & advance to Turn 2
    console.log("\n=== 3. End Turn (Space) & Turn 2 Progression ===");
    await cdp.realKey(" ", "Space");
    await cdp.stepFrames(56); // ~1.85s deterministic enemy animations + Turn 2 reinforcements (at 30Hz step)
    const turn2 = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      const r = window.VXR.app.renderer.info.render;
      return {
        turn: k.state.turn,
        phase: k.state.phase,
        score: k.state.score,
        gridHp: k.state.gridHp,
        aliveEnemies: k.state.units.filter(u => u.team === "enemy" && u.alive).length,
        intentNodes: k.engine.getIntentChildCount(),
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert("end-turn-advanced-to-turn-2", turn2.turn === 2 && turn2.phase === "player", JSON.stringify(turn2));
    assert("turn-2-telegraphs-refreshed", turn2.intentNodes >= 2 && turn2.aliveEnemies >= 2, JSON.stringify(turn2));
    assert("turn-2-update-alive-and-perf-ok", turn2.updateAlive && turn2.calls < 75 && turn2.tris < 140000, JSON.stringify(turn2));

    // 4. Idempotent Reload Test (app.worlds.reload() simulates XR session calibration!)
    console.log("\n=== 4. Idempotent Reload Persistence Verification ===");
    const preReload = { turn: turn2.turn, score: turn2.score, gridHp: turn2.gridHp, aliveEnemies: turn2.aliveEnemies };
    await cdp.eval(`window.VXR.app.worlds.reload()`);
    await waitForWorldReady(cdp);
    const postReload = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      const r = window.VXR.app.renderer.info.render;
      return {
        turn: k.state.turn,
        score: k.state.score,
        gridHp: k.state.gridHp,
        aliveEnemies: k.state.units.filter(u => u.team === "enemy" && u.alive).length,
        calls: r.calls,
        tris: r.triangles,
        updateAlive: typeof window.VXR.app.worlds.current?.update === "function",
      };
    })()`);
    assert(
      "reload-preserves-tactical-state",
      postReload.turn === preReload.turn &&
        postReload.score === preReload.score &&
        postReload.gridHp === preReload.gridHp &&
        postReload.aliveEnemies === preReload.aliveEnemies,
      JSON.stringify({ preReload, postReload })
    );
    assert("reload-perf-and-update-ok", postReload.updateAlive && postReload.calls < 75 && postReload.tris < 140000, JSON.stringify(postReload));

    // 5. VITURE Luma Ultra OST Optical Mode (?display=ost)
    console.log("\n=== 5. VITURE Luma Ultra OST Mode (?display=ost) ===");
    await cdp.send("Page.navigate", { url: `${baseUrl}?display=ost` });
    await waitForWorldReady(cdp);
    const ostInfo = await cdp.eval(`(() => {
      const k = window.__KINTSUGI_XR__;
      const { app } = window.VXR;
      return {
        ostMode: k.ostMode,
        displayKind: k.display.kind,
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
