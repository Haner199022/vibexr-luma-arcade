// 3D Spatialized Live-Synthesized Web Audio Engine (vibeXR rules U14 compliant)
// - A-minor pentatonic Song-dynasty palette (guqin pluck + bronze chime + war drum)
// - Lightweight short feedback delay (no heavy convolution reverb)
// - 3D HRTF PannerNode for spatial combat SFX anchored to miniature cliff coordinates
// - Unlocks on pointerup/click/touchend + iOS audioSession playback hint; cleanly fades out in exit()

import { WORLD_SCALE } from "./config.js";

const SCALE = [0, 2, 4, 7, 9]; // A minor pentatonic (羽调式五声)
const ROOT = 220; // A3
const TIER_BPM = [84, 98, 114, 130];

export function createSpatialAudio({ getStageWorldTransform, isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let delayNode = null;
  let delayFb = null;
  let bgmTimer = null;
  let tier = 1;
  let step = 0;
  let disposed = false;

  const freq = (semi) => ROOT * Math.pow(2, semi / 12);

  function setIOSAudioSession() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch (_) {}
  }

  function ensure() {
    if (disposed || !AC) return false;
    setIOSAudioSession();
    if (!ctx) {
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.6);
        master.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.55 : 0.0001;

        // Cheap, lush short feedback delay (U14 compliant: no convolution reverb)
        delayNode = ctx.createDelay(0.5);
        delayNode.delayTime.value = 0.28;
        delayFb = ctx.createGain();
        delayFb.gain.value = 0.24;
        const delayLp = ctx.createBiquadFilter();
        delayLp.type = "lowpass";
        delayLp.frequency.value = 1800;

        bgmGain.connect(master);
        bgmGain.connect(delayNode);
        delayNode.connect(delayLp);
        delayLp.connect(delayFb);
        delayFb.connect(delayNode);
        delayLp.connect(master);
      } catch (_) {
        return false;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!bgmTimer && isMusicEnabled()) {
      startBGMLoop();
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
      panner.maxDistance = 8.0;
      panner.rolloffFactor = 1.1;
      const base = getStageWorldTransform?.();
      const wx = (base ? base.x : 0) + lx * WORLD_SCALE;
      const wy = (base ? base.y : 1.45) + 0.04;
      const wz = (base ? base.z : -0.75) + lz * WORLD_SCALE;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(wx, ctx.currentTime);
        panner.positionY.setValueAtTime(wy, ctx.currentTime);
        panner.positionZ.setValueAtTime(wz, ctx.currentTime);
      } else {
        panner.setPosition(wx, wy, wz);
      }
      panner.connect(master);
      return panner;
    } catch (_) {
      return master;
    }
  }

  function tone(type, f, t, a, d, peak, cutoff = 4200, dest = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    lp.Q.value = 0.8;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest || master);
    o.start(t);
    o.stop(t + a + d + 0.05);
  }

  function noiseBurst(t, a, d, peak, cutoff = 2000, dest = null) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.04)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    src.connect(lp);
    lp.connect(g);
    g.connect(dest || master);
    src.start(t);
    src.stop(t + a + d + 0.04);
  }

  function scheduleBGMNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.04;
    const bpm = TIER_BPM[Math.max(0, Math.min(3, tier - 1))];
    const spb = 60 / bpm / 2;
    const s = step % 16;

    // Gentle low bronze drone / war-drum pulse on downbeats
    if (s % 4 === 0) {
      tone("sine", freq(-12), t, 0.025, spb * 1.9, 0.16, 480, bgmGain);
    }
    // Sparse guqin pentatonic melody
    if (s % 2 === 0 && (s % 6 !== 4 || tier >= 2)) {
      const idx = (Math.floor(step / 2) + (s % 4)) % 5;
      tone("triangle", freq(SCALE[idx]), t, 0.012, spb * 1.2, 0.095, 2600, bgmGain);
    }
    // Tier 2+: crisp woodblock / percussion pulse
    if (tier >= 2 && s % 4 === 2) {
      noiseBurst(t, 0.006, 0.045, 0.055, 3600, bgmGain);
    }
    // Tier 3+: upper chime harmonics
    if (tier >= 3 && s % 4 === 3) {
      const idx = (step + 2) % 5;
      tone("sine", freq(SCALE[idx] + 12), t, 0.01, spb * 1.1, 0.065, 5200, bgmGain);
    }
    // Tier 4 Boss tension pulse
    if (tier >= 4 && s % 8 === 6) {
      tone("triangle", freq(19), t, 0.008, 0.12, 0.055, 4200, bgmGain);
    }
    step += 1;
  }

  function startBGMLoop() {
    if (bgmTimer) clearInterval(bgmTimer);
    const bpm = TIER_BPM[Math.max(0, Math.min(3, tier - 1))];
    const ms = Math.round((60 / bpm / 2) * 1000);
    bgmTimer = setInterval(scheduleBGMNote, ms);
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.55 : 0.0001, ctx.currentTime, 0.08);
    if (enabled && !bgmTimer) startBGMLoop();
  }

  function setTier(newTier) {
    tier = Math.max(1, Math.min(4, newTier | 0 || 1));
    if (bgmTimer && isMusicEnabled()) startBGMLoop();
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

  // ---- Spatial Combat SFX ----
  function playClick(hz = 580) {
    if (!ensure()) return;
    tone("triangle", hz, ctx.currentTime, 0.006, 0.06, 0.14, 3400);
  }

  function playWarn() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("sawtooth", 210, t, 0.01, 0.14, 0.14, 900);
    tone("sawtooth", 175, t + 0.09, 0.01, 0.16, 0.12, 800);
  }

  function playBuild(lx, lz, isUpgrade = false) {
    if (!ensure()) return;
    const dest = makeSpatialDest(lx, lz);
    const t = ctx.currentTime;
    const notes = isUpgrade ? [0, 4, 7, 12, 16] : [0, 7, 12];
    notes.forEach((s, i) => tone("triangle", freq(s), t + i * 0.045, 0.01, 0.34, 0.16, 4000, dest));
  }

  function playFire(type, lx, lz) {
    if (!ensure()) return;
    const dest = makeSpatialDest(lx, lz);
    const t = ctx.currentTime;
    if (type === "cannon") {
      tone("sine", 115, t, 0.008, 0.24, 0.34, 650, dest);
      noiseBurst(t, 0.008, 0.18, 0.18, 1200, dest);
    } else if (type === "frost") {
      tone("sine", 1240, t, 0.01, 0.16, 0.12, 6000, dest);
      tone("triangle", 1860, t + 0.015, 0.01, 0.12, 0.08, 7000, dest);
    } else {
      tone("triangle", 980, t, 0.005, 0.075, 0.12, 4800, dest);
    }
  }

  function playImpact(type, lx, lz) {
    if (!ensure()) return;
    const dest = makeSpatialDest(lx, lz);
    const t = ctx.currentTime;
    if (type === "cannon") {
      tone("sine", 78, t, 0.01, 0.34, 0.36, 520, dest);
      noiseBurst(t, 0.01, 0.28, 0.22, 950, dest);
    } else if (type === "frost") {
      tone("sine", 1680, t, 0.006, 0.14, 0.1, 6800, dest);
    }
  }

  function playCoin(combo, lx, lz) {
    if (!ensure()) return;
    const dest = makeSpatialDest(lx, lz);
    const c = Math.max(0, Math.min(12, combo | 0));
    const semi = SCALE[c % 5] + 12 * Math.floor(c / 5) + 12;
    const t = ctx.currentTime;
    tone("triangle", freq(semi), t, 0.006, 0.15, 0.16, 7200, dest);
    tone("sine", freq(semi + 12), t + 0.02, 0.006, 0.12, 0.08, 8400, dest);
  }

  function playWaveHorn(tierN) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const base = (tierN - 1) * 2;
    [0, 7, 12].forEach((s, i) => tone("sawtooth", freq(s + base - 5), t + i * 0.09, 0.025, 0.45, 0.13, 1800));
  }

  function playWaveClear() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    [0, 4, 7, 12, 14].forEach((s, i) => tone("triangle", freq(s), t + i * 0.06, 0.012, 0.45, 0.16, 4800));
  }

  function playCoreAlert() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("sawtooth", 150, t, 0.015, 0.38, 0.24, 760);
    tone("sawtooth", 158, t + 0.06, 0.015, 0.34, 0.18, 760);
  }

  function playLanternBarrage(lx, lz) {
    if (!ensure()) return;
    const dest = makeSpatialDest(lx, lz);
    const t = ctx.currentTime;
    [0, 4, 7, 12, 16, 19].forEach((s, i) => {
      tone("triangle", freq(s + 5), t + i * 0.055, 0.012, 0.42, 0.16, 5600, dest);
    });
    tone("sine", 86, t + 0.22, 0.015, 0.52, 0.36, 520, dest);
    noiseBurst(t + 0.22, 0.015, 0.45, 0.24, 1400, dest);
  }

  function playOutcome(victory) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const seq = victory ? [0, 4, 7, 12, 16, 19] : [12, 7, 4, 0, -5];
    seq.forEach((s, i) => tone("triangle", freq(s), t + i * 0.11, 0.02, 0.55, 0.18, 3600));
  }

  // Unlock listeners on tap release (rules U14 + mobile/Safari requirement)
  const unlockHandler = () => ensure();
  window.addEventListener("pointerup", unlockHandler, { passive: true });
  window.addEventListener("touchend", unlockHandler, { passive: true });
  window.addEventListener("click", unlockHandler, { passive: true });

  function dispose() {
    disposed = true;
    window.removeEventListener("pointerup", unlockHandler);
    window.removeEventListener("touchend", unlockHandler);
    window.removeEventListener("click", unlockHandler);
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
    if (ctx && master) {
      try {
        master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
        const oldCtx = ctx;
        setTimeout(() => { oldCtx.close().catch(() => {}); }, 160);
      } catch (_) {}
    }
    ctx = null;
    master = null;
    bgmGain = null;
  }

  return {
    ensure,
    setMusicEnabled,
    setTier,
    updateListener,
    playClick,
    playWarn,
    playBuild,
    playFire,
    playImpact,
    playCoin,
    playWaveHorn,
    playWaveClear,
    playCoreAlert,
    playLanternBarrage,
    playOutcome,
    dispose,
  };
}
