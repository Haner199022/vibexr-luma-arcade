// Pure Web Audio API Tactical Soundscape (vibeXR U14 compliant)
// - Calm Guzheng x Bronze Chime pentatonic ambient loop (sparse nodes, short feedback delay, no convolution)
// - Tactile porcelain-on-basalt piece drops, heavy shield bash thump, laser arrow whine, gravity bell & molten lava hiss!

import { WORLD_SCALE } from "./config.js";

const SCALE = [0, 2, 5, 7, 9]; // D-major/Shang zen pentatonic
const ROOT = 293.66; // D4

export function createSpatialAudio({ getStageWorldPos, isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let bgmTimer = null;
  let step = 0;
  let disposed = false;

  const freq = (semi) => ROOT * Math.pow(2, semi / 12);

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
        master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.65);
        master.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.48 : 0.0001;

        // Lightweight short feedback delay (strictly U14 compliant)
        const delay = ctx.createDelay(0.6);
        delay.delayTime.value = 0.34;
        const fb = ctx.createGain();
        fb.gain.value = 0.22;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1750;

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
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    if (!bgmTimer && isMusicEnabled()) startBGM();
    return true;
  }

  function makeDest(lx, lz) {
    if (!ctx || !master) return null;
    if (typeof lx !== "number" || typeof lz !== "number" || !ctx.createPanner) return master;
    try {
      const p = ctx.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 0.32;
      p.maxDistance = 6.0;
      const base = getStageWorldPos?.();
      const wx = (base ? base.x : 0) + lx * WORLD_SCALE;
      const wy = (base ? base.y : 1.55) + 0.03;
      const wz = (base ? base.z : -0.62) + lz * WORLD_SCALE;
      if (p.positionX) {
        p.positionX.setValueAtTime(wx, ctx.currentTime);
        p.positionY.setValueAtTime(wy, ctx.currentTime);
        p.positionZ.setValueAtTime(wz, ctx.currentTime);
      }
      p.connect(master);
      return p;
    } catch (_) {
      return master;
    }
  }

  function tone(type, f, t, a, d, peak, cutoff = 4200, dest = null, fEnd = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (fEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t + a + d);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest || master);
    o.start(t);
    o.stop(t + a + d + 0.05);
  }

  function noiseBurst(t, a, d, peak, cutoff = 2200, dest = null, bp = false) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.05)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = bp ? "bandpass" : "lowpass";
    flt.frequency.setValueAtTime(cutoff, t);
    if (bp) flt.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest || master);
    src.start(t);
    src.stop(t + a + d + 0.05);
  }

  function scheduleBGMNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.04;
    const s = step % 16;

    // Deep resonant bronze bell drone every 8 steps
    if (s % 8 === 0) {
      tone("sine", freq(-12), t, 0.04, 2.1, 0.14, 620, bgmGain);
      tone("sine", freq(-12) * 2.756, t, 0.02, 0.9, 0.035, 1600, bgmGain); // subtle bell overtone
    }
    // Sparse contemplative Guzheng pluck
    if (s === 0 || s === 3 || s === 6 || s === 10 || s === 13) {
      const idx = (step * 3 + (s % 5)) % 5;
      const oct = s === 10 ? 12 : 0;
      tone("triangle", freq(SCALE[idx] + oct), t, 0.008, 0.95, 0.085, 2900, bgmGain);
    }
    // Delicate upper stone-chime harmonic
    if (s === 12) {
      tone("sine", freq(SCALE[(step + 1) % 5] + 12), t, 0.015, 1.2, 0.045, 4800, bgmGain);
    }
    step += 1;
  }

  function startBGM() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(scheduleBGMNote, 460); // Calm ~65 BPM tactical thinking cadence
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.48 : 0.0001, ctx.currentTime, 0.08);
    if (enabled && !bgmTimer) startBGM();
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

  // ---- Tactile Ceramic & Combat SFX ----
  function playSelect(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    // Crisp high porcelain tap
    tone("sine", 1480, t, 0.004, 0.09, 0.14, 5200, d);
    tone("triangle", 2220, t, 0.003, 0.055, 0.08, 6400, d);
  }

  function playMoveDrop(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    // Crisp ceramic clack + weighty basalt thud (feels like placing a Go/Shogi masterpiece!)
    tone("triangle", 1120, t, 0.003, 0.075, 0.16, 4600, d, 840);
    tone("sine", 132, t, 0.004, 0.14, 0.26, 480, d, 68);
    noiseBurst(t, 0.003, 0.045, 0.12, 2400, d);
  }

  function playShieldBash(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    tone("sine", 118, t, 0.006, 0.28, 0.38, 420, d, 48);
    tone("triangle", 520, t + 0.01, 0.005, 0.16, 0.18, 2200, d, 290);
    noiseBurst(t, 0.006, 0.18, 0.24, 1100, d);
  }

  function playLaserArrow(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    tone("sawtooth", 1420, t, 0.006, 0.20, 0.16, 5200, d, 420);
    tone("sine", 2150, t, 0.005, 0.18, 0.12, 6800, d, 980);
  }

  function playPulseWave(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    // Resonant golden temple bell gravity wave
    tone("sine", 220, t, 0.012, 0.56, 0.28, 1200, d, 145);
    tone("sine", 608, t, 0.008, 0.42, 0.16, 3200, d);
    tone("triangle", 912, t + 0.02, 0.008, 0.32, 0.10, 4400, d);
  }

  function playCollisionBump(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    tone("sine", 95, t, 0.005, 0.20, 0.30, 520, d, 52);
    noiseBurst(t, 0.004, 0.12, 0.22, 1600, d);
  }

  function playLavaKill(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    // Searing steam hiss + deep magma sub-boom + triumphant gold chime!
    noiseBurst(t, 0.015, 0.48, 0.28, 2900, d, true);
    tone("sine", 88, t + 0.03, 0.01, 0.42, 0.38, 380, d, 38);
    tone("triangle", freq(12), t + 0.10, 0.01, 0.45, 0.14, 4800, d);
    tone("triangle", freq(19), t + 0.16, 0.01, 0.45, 0.12, 5600, d);
  }

  function playSpireHit(lx, lz) {
    if (!ensure()) return;
    const d = makeDest(lx, lz);
    const t = ctx.currentTime;
    tone("sawtooth", 180, t, 0.012, 0.32, 0.24, 900, d, 110);
    tone("sine", 860, t + 0.02, 0.008, 0.28, 0.14, 2400, d, 420);
  }

  function playTurnChime() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    [0, 5, 7].forEach((s, i) => tone("triangle", freq(s), t + i * 0.06, 0.01, 0.36, 0.13, 3800));
  }

  function playOutcome(victory) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const seq = victory ? [0, 2, 5, 7, 12, 14, 19] : [12, 9, 7, 5, 0];
    seq.forEach((s, i) => tone("triangle", freq(s), t + i * 0.095, 0.015, 0.62, 0.16, 4400));
  }

  const unlock = () => ensure();
  window.addEventListener("pointerup", unlock, { passive: true });
  window.addEventListener("touchend", unlock, { passive: true });
  window.addEventListener("click", unlock, { passive: true });

  function dispose() {
    disposed = true;
    window.removeEventListener("pointerup", unlock);
    window.removeEventListener("touchend", unlock);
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
    playSelect,
    playMoveDrop,
    playShieldBash,
    playLaserArrow,
    playPulseWave,
    playCollisionBump,
    playLavaKill,
    playSpireHit,
    playTurnChime,
    playOutcome,
    dispose,
  };
}
