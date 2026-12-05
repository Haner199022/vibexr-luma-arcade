// PIGMENT. 琉璃弹珠 XR — Pure Web Audio API Pentatonic Glass Chime & Spatial Pinball Sound Engine
// Strictly compliant with vibeXR rule U14:
// - Live synthesized Oriental pentatonic ambience (宫商角徵羽, low level, sparse notes, single short feedback delay)
// - Unlocks cleanly on first user gesture; fades out and closes cleanly in exit(ctx)

import { TABLE_SCALE } from "./config.js";

// C-major Oriental pentatonic (宫 C5, 商 D5, 角 E5, 徵 G5, 羽 A5, 高宫 C6, 高商 D6, 高角 E6)
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
const AMBIENT_HZ = [261.63, 293.66, 329.63, 392.0, 440.0];

export function createPinballAudio({ getTablePosition, isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let bgmTimer = null;
  let step = 0;
  let disposed = false;

  function ensure() {
    if (disposed || !AC) return false;
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch (_) {}

    if (!ctx) {
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.55);
        master.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.34 : 0.0001;

        // Single lightweight short feedback delay (no convolution reverb per U14)
        const delay = ctx.createDelay(0.45);
        delay.delayTime.value = 0.24;
        const fb = ctx.createGain();
        fb.gain.value = 0.22;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 2400;

        bgmGain.connect(master);
        bgmGain.connect(delay);
        delay.connect(lp);
        lp.connect(fb);
        fb.connect(delay);
        lp.connect(master);
      } catch (_) {
        return false;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!bgmTimer && isMusicEnabled()) {
      startAmbientLoop();
    }
    return true;
  }

  function makeSpatialDest(lx, lz) {
    if (!ctx || !master) return null;
    if (typeof lx !== "number" || typeof lz !== "number" || !ctx.createPanner) return master;
    try {
      const panner = ctx.createPanner();
      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 0.35;
      panner.maxDistance = 6.0;
      const base = getTablePosition?.();
      const wx = (base ? base.x : 0) + lx * TABLE_SCALE;
      const wy = (base ? base.y : 1.38) + 0.04;
      const wz = (base ? base.z : -0.64) + lz * TABLE_SCALE;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(wx, ctx.currentTime);
        panner.positionY.setValueAtTime(wy, ctx.currentTime);
        panner.positionZ.setValueAtTime(wz, ctx.currentTime);
      }
      panner.connect(master);
      return panner;
    } catch (_) {
      return master;
    }
  }

  function playTone(type, hz, startT, attack, decay, peak, cutoff = 5200, dest = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(hz, startT);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, startT);
    g.gain.setValueAtTime(0.0001, startT);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), startT + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, startT + attack + decay);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest || master);
    o.start(startT);
    o.stop(startT + attack + decay + 0.04);
  }

  function scheduleAmbientNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.04;
    const s = step % 16;
    if (s % 8 === 0) {
      playTone("sine", AMBIENT_HZ[0] * 0.5, t, 0.04, 1.4, 0.14, 650, bgmGain);
    }
    if (s % 4 === 0 || s === 6 || s === 14) {
      const idx = (step * 3 + (s % 5)) % AMBIENT_HZ.length;
      playTone("triangle", AMBIENT_HZ[idx], t, 0.015, 0.92, 0.095, 2800, bgmGain);
      if (s % 4 === 0) {
        playTone("sine", AMBIENT_HZ[idx] * 2.0, t + 0.02, 0.012, 0.55, 0.038, 4600, bgmGain);
      }
    }
    step += 1;
  }

  function startAmbientLoop() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(scheduleAmbientNote, 360);
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.34 : 0.0001, ctx.currentTime, 0.08);
    if (enabled && !bgmTimer) startAmbientLoop();
  }

  function updateListener(headPos, headQuat, THREE) {
    if (!ctx || ctx.state !== "running" || !ctx.listener) return;
    try {
      const l = ctx.listener;
      if (l.positionX) {
        l.positionX.setValueAtTime(headPos.x, ctx.currentTime);
        l.positionY.setValueAtTime(headPos.y, ctx.currentTime);
        l.positionZ.setValueAtTime(headPos.z, ctx.currentTime);
      }
      if (l.forwardX && headQuat && THREE) {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuat);
        l.forwardX.setValueAtTime(fwd.x, ctx.currentTime);
        l.forwardY.setValueAtTime(fwd.y, ctx.currentTime);
        l.forwardZ.setValueAtTime(fwd.z, ctx.currentTime);
      }
    } catch (_) {}
  }

  // ---- Tactile Mechanical & Glass Chime SFX ----
  function playFlipper(side = -1) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(side < 0 ? -1.0 : 0.65, 2.0);
    // Crisp bronze solenoid clack + low mechanical thump
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(78, t + 0.055);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.065);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.07);
    playTone("sine", 980, t, 0.003, 0.032, 0.09, 4500, dest);
  }

  function playPlungerRelease(power = 0.85) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(1.75, 2.2);
    // Helical spring twang + ascending release swoosh
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(145, t);
    o.frequency.exponentialRampToValueAtTime(420 + power * 240, t + 0.12);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1800;
    g.gain.setValueAtTime(0.20, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(lp).connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.18);
    playTone("triangle", 660, t + 0.02, 0.005, 0.14, 0.12, 5200, dest);
  }

  function playBumper(noteIdx, combo, lx, lz) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(lx, lz);
    const idx = Math.min(PENTATONIC_HZ.length - 1, (noteIdx + Math.min(combo, 4)) % PENTATONIC_HZ.length);
    const base = PENTATONIC_HZ[idx];
    // Crystalline glass-bell fundamental + glassy 2.75x overtone + punchy sub thump
    playTone("sine", base, t, 0.005, 0.48, 0.22, 6800, dest);
    playTone("triangle", base * 2.0, t, 0.004, 0.24, 0.085, 7600, dest);
    playTone("sine", base * 2.756, t + 0.004, 0.004, 0.15, 0.045, 8400, dest);
    playTone("sine", 140, t, 0.004, 0.08, 0.16, 520, dest);
  }

  function playChime(noteIdx, combo, lx, lz) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(lx, lz);
    const idx = Math.min(PENTATONIC_HZ.length - 1, noteIdx + (combo >= 5 ? 1 : 0));
    const base = PENTATONIC_HZ[idx] * 1.0;
    // Resonant bronze-glaze Bianzhong bell partials
    playTone("sine", base, t, 0.006, 0.68, 0.24, 7200, dest);
    playTone("triangle", base * 2.41, t, 0.004, 0.34, 0.075, 8200, dest);
    playTone("sine", base * 3.0, t + 0.008, 0.004, 0.18, 0.045, 9000, dest);
  }

  function playWall(imp, lx, lz) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(lx, lz);
    const peak = Math.min(0.11, Math.max(0.02, imp * 0.018));
    playTone("sine", 260 + Math.random() * 60, t, 0.003, 0.045, peak, 1400, dest);
  }

  function playInkFeverChord() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Sparkling ascending pentatonic guzheng sweep chord!
    PENTATONIC_HZ.forEach((hz, i) => {
      playTone("triangle", hz, t + i * 0.048, 0.008, 0.72, 0.16, 6800);
      playTone("sine", hz * 2.0, t + i * 0.048 + 0.01, 0.006, 0.42, 0.06, 8600);
    });
  }

  function playChimeSweepFanfare() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    [0, 2, 3, 5, 7].forEach((idx, i) => {
      playTone("sine", PENTATONIC_HZ[idx], t + i * 0.06, 0.008, 0.62, 0.18, 7200);
    });
  }

  function playNudge() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    playTone("sine", 118, t, 0.005, 0.12, 0.22, 420);
  }

  function playDrain() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    [392.0, 329.63, 261.63].forEach((hz, i) => {
      playTone("sine", hz, t + i * 0.085, 0.012, 0.35, 0.14, 1600);
    });
  }

  const unlock = () => ensure();
  window.addEventListener("pointerup", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("click", unlock, { passive: true });

  function dispose() {
    disposed = true;
    window.removeEventListener("pointerup", unlock);
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("click", unlock);
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
    if (ctx && master) {
      try {
        master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
        const old = ctx;
        setTimeout(() => { old.close().catch(() => {}); }, 160);
      } catch (_) {}
    }
    ctx = null;
    master = null;
    bgmGain = null;
  }

  return {
    ensure,
    setMusicEnabled,
    updateListener,
    playFlipper,
    playPlungerRelease,
    playBumper,
    playChime,
    playWall,
    playInkFeverChord,
    playChimeSweepFanfare,
    playNudge,
    playDrain,
    dispose,
  };
}
