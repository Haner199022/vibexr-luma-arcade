// Pure Web Audio API Song-Dynasty Soundscape & Tactile Foley Engine (vibeXR rules U14 compliant)
// - Zero external samples, zero heavy convolution reverb (lightweight short feedback delay only)
// - Rosewood track slide friction, axis click, pop-up paper unfold "shhh-clack", Guqin harmonics & Xiao flute drone
// - Gently fades in on first user gesture; completely fades out and closes cleanly in exit()

import { WORLD_SCALE } from "./config.js";

// Pentatonic D-Gong / Qing-Shang Song dynasty scale (宫商角徵羽)
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const BASE_HZ = 293.66; // D4

export function createSongAudio({ getStageWorldTransform, isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let delayNode = null;
  let delayFb = null;
  let bgmTimer = null;
  let step = 0;
  let disposed = false;

  const noteHz = (semi) => BASE_HZ * Math.pow(2, semi / 12);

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
        master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.8);
        master.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.50 : 0.0001;

        // Single light short feedback delay for poetic Guqin / Xiao mountain resonance
        delayNode = ctx.createDelay(0.6);
        delayNode.delayTime.value = 0.34;
        delayFb = ctx.createGain();
        delayFb.gain.value = 0.26;
        const delayLp = ctx.createBiquadFilter();
        delayLp.type = "lowpass";
        delayLp.frequency.value = 1650;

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

  function makeSpatialDest(lx = 0, ly = 1.5, lz = 0) {
    if (!ctx || !master) return null;
    if (!ctx.createPanner) return master;
    try {
      const panner = ctx.createPanner();
      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 0.28;
      panner.maxDistance = 6.0;
      panner.rolloffFactor = 1.0;
      const base = getStageWorldTransform?.();
      const wx = (base ? base.x : 0) + lx * WORLD_SCALE;
      const wy = (base ? base.y : 1.45) + ly * WORLD_SCALE;
      const wz = (base ? base.z : -0.58) + lz * WORLD_SCALE;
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

  // Guqin plucked string / harmonic tone
  function playGuqinNote(semi, t, dur = 1.4, peak = 0.14, dest = null, harmonic = false) {
    if (!ctx) return;
    const f = noteHz(semi);
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    o.type = harmonic ? "sine" : "triangle";
    o2.type = "sine";
    o.frequency.setValueAtTime(f, t);
    o2.frequency.setValueAtTime(f * 2.0, t);

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(harmonic ? 4600 : 2800, t);
    lp.frequency.exponentialRampToValueAtTime(680, t + dur);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const g2 = ctx.createGain();
    g2.gain.value = harmonic ? 0.42 : 0.22;

    o.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    g.connect(dest || master);

    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  // Distant Song bamboo Xiao flute breathy tone
  function playXiaoTone(semi, t, dur = 2.4, peak = 0.065, dest = null) {
    if (!ctx) return;
    const f = noteHz(semi);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const bp = ctx.createBiquadFilter();

    o.type = "sine";
    o.frequency.setValueAtTime(f * 0.994, t);
    o.frequency.linearRampToValueAtTime(f, t + 0.25);

    bp.type = "bandpass";
    bp.frequency.setValueAtTime(f, t);
    bp.Q.value = 3.2;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    o.connect(bp);
    bp.connect(g);
    g.connect(dest || bgmGain || master);

    o.start(t);
    o.stop(t + dur + 0.08);
  }

  function filteredNoise(t, a, d, peak, type, fStart, fEnd, q = 1.2, dest = null) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.05)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(fStart, t);
    if (fEnd !== fStart) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t + a + d);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);

    src.connect(filt);
    filt.connect(g);
    g.connect(dest || master);
    src.start(t);
    src.stop(t + a + d + 0.04);
  }

  // Calm, sparse Song chamber ambient BGM (Guqin harmonics + occasional distant Xiao)
  const PHRASE = [0, 4, 7, 9, 12, 9, 7, 4, 2, 7, 4, 0, -3, 0, 4, 7];
  function scheduleBGMNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.05;
    const s = step % PHRASE.length;

    // Sparse Guqin pluck every other step
    if (s % 2 === 0 || s % 7 === 3) {
      playGuqinNote(PHRASE[s] - 12, t, 1.9, 0.085, bgmGain, s % 4 === 2);
    }
    // High ethereal Guqin harmonic shimmer
    if (s % 4 === 0) {
      playGuqinNote(PHRASE[s] + 12, t + 0.14, 1.6, 0.045, bgmGain, true);
    }
    // Distant bamboo Xiao breath every 8 beats
    if (s % 8 === 0) {
      playXiaoTone(PHRASE[s], t + 0.08, 2.8, 0.055, bgmGain);
    }
    step += 1;
  }

  function startBGMLoop() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(scheduleBGMNote, 860);
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.50 : 0.0001, ctx.currentTime, 0.09);
    if (enabled && !bgmTimer) startBGMLoop();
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

  // ---- Tactile Rosewood & Pop-up Book Foley SFX ----

  // Rosewood sliding smoothly in wooden groove (紫檀滑轨轻磨声)
  function playSlideWood(lx = 0, lz = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(lx, 1.4, lz);
    filteredNoise(t, 0.012, 0.11, 0.11, "bandpass", 520, 780, 2.2, dest);
    // Warm hollow rosewood knock
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(240, t);
    o.frequency.exponentialRampToValueAtTime(145, t + 0.055);
    g.gain.setValueAtTime(0.085, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g);
    g.connect(dest || master);
    o.start(t);
    o.stop(t + 0.07);
  }

  // Brass/Jade screen pivot turning (旋轴轻转声)
  function playTurnAxis(lx = 0, lz = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(lx, 1.5, lz);
    filteredNoise(t, 0.008, 0.07, 0.08, "bandpass", 1200, 1850, 3.0, dest);
    playGuqinNote(12, t, 0.16, 0.055, dest, true);
  }

  // Pop-up book unfolding: Paper rustle "Shhh..." -> wooden mortise "Clack!" -> Guqin pentatonic harmonic chord!
  function playPopupUnfold(actIndex, lz = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(0, 1.2, lz);

    // 1. Paper-cardboard pop-up sweep ("刷——")
    filteredNoise(t, 0.06, 0.34, 0.17, "bandpass", 820, 2400, 1.4, dest);

    // 2. Crisp mortise-and-tenon wooden lock ("咔哒!") at t + 0.22s
    filteredNoise(t + 0.22, 0.004, 0.04, 0.22, "bandpass", 1900, 1100, 2.5, dest);
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = "triangle";
    clickOsc.frequency.setValueAtTime(420, t + 0.22);
    clickOsc.frequency.exponentialRampToValueAtTime(160, t + 0.265);
    clickGain.gain.setValueAtTime(0.18, t + 0.22);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
    clickOsc.connect(clickGain);
    clickGain.connect(dest || master);
    clickOsc.start(t + 0.22);
    clickOsc.stop(t + 0.28);

    // 3. Ascending Guqin harmonic resonance chord (rising by act!)
    const baseOffset = actIndex * 2;
    const chord = [0, 4, 7, 12];
    chord.forEach((semi, idx) => {
      playGuqinNote(semi + baseOffset, t + 0.24 + idx * 0.085, 2.1, 0.13, dest, idx >= 2);
    });
  }

  // Grand Finale: Xuanhe Panorama — Xiao flute + Guqin sweeping pentatonic arpeggio
  function playGrandFinale() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const dest = makeSpatialDest(0, 1.6, -0.6);
    const arp = [0, 4, 7, 9, 12, 16, 19];
    arp.forEach((semi, i) => {
      playGuqinNote(semi, t + i * 0.095, 2.8, 0.13, dest, i >= 3);
    });
    playXiaoTone(12, t + 0.35, 3.6, 0.11, dest);
    playXiaoTone(7, t + 0.80, 3.4, 0.085, dest);
  }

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
    updateListener,
    playSlideWood,
    playTurnAxis,
    playPopupUnfold,
    playGrandFinale,
    dispose,
  };
}
