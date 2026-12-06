// Pure Web Audio API Baroque Alchemy Soundscape & Spatial SFX Engine (vibeXR rules U14 compliant)
// - Zero external audio samples, zero heavy convolution reverb (lightweight short delay feedback only)
// - D-minor Baroque Harpsichord ambient score (auto-fades in after first gesture, Music toggleable, clean exit)
// - Crisp parchment/foil card flicks, resonant brass bell strike, rising multiplier harp chimes, heavy 24K gold weight clangs!

import { WORLD_SCALE } from "./config.js";

// D natural/harmonic minor Baroque harpsichord intervals
const HARPSICHORD_SCALE = [0, 2, 3, 5, 7, 8, 11, 12];
const ROOT = 146.83; // D3

export function createAlchemyAudio({ getStageWorldPos, isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let delayNode = null;
  let bgmTimer = null;
  let step = 0;
  let stageIntensity = 1;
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
        master.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 0.55);
        master.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.42 : 0.0001;

        // Short baroque chamber feedback delay (U14 safe: no convolution reverb)
        delayNode = ctx.createDelay(0.45);
        delayNode.delayTime.value = 0.24;
        const fb = ctx.createGain();
        fb.gain.value = 0.22;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 2100;

        bgmGain.connect(master);
        bgmGain.connect(delayNode);
        delayNode.connect(lp);
        lp.connect(fb);
        fb.connect(delayNode);
        lp.connect(master);
      } catch (_) {
        return false;
      }
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    if (!bgmTimer && isMusicEnabled()) startBGM();
    return true;
  }

  function spatialDest(lx, lz) {
    if (!ctx || !master) return null;
    if (typeof lx !== "number" || typeof lz !== "number" || !ctx.createPanner) return master;
    try {
      const p = ctx.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 0.28;
      p.maxDistance = 6.0;
      const base = getStageWorldPos?.();
      const wx = (base ? base.x : 0) + lx * WORLD_SCALE;
      const wy = (base ? base.y : 1.5) + 0.05;
      const wz = (base ? base.z : 0) + lz * WORLD_SCALE;
      if (p.positionX) {
        p.positionX.setValueAtTime(wx, ctx.currentTime);
        p.positionY.setValueAtTime(wy, ctx.currentTime);
        p.positionZ.setValueAtTime(wz, ctx.currentTime);
      } else {
        p.setPosition(wx, wy, wz);
      }
      p.connect(master);
      return p;
    } catch (_) {
      return master;
    }
  }

  function voice(type, f, t, a, d, peak, cutoff = 3800, dest = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    lp.Q.value = 1.1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest || master);
    o.start(t);
    o.stop(t + a + d + 0.05);
  }

  function noise(t, a, d, peak, cutoff = 2600, dest = null) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.04)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(cutoff, t);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest || master);
    src.start(t);
    src.stop(t + a + d + 0.04);
  }

  // Baroque harpsichord plucked pattern (sparse, atmospheric, dark-gold alchemy mood)
  const BASS_SEQ = [0, 0, -4, -5, -2, -2, -5, -7];
  const ARP_SEQ = [0, 4, 7, 12, 7, 4, 3, 7, 2, 5, 8, 12, 11, 7, 4, 0];

  function tickBGM() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.03;
    const s = step % 16;

    // Warm deep lute/cello bass pulse every 4 beats
    if (s % 4 === 0) {
      const b = BASS_SEQ[Math.floor(step / 4) % BASS_SEQ.length];
      voice("triangle", freq(b - 12), t, 0.018, 0.85, 0.14, 620, bgmGain);
    }
    // Crisp plucked Baroque harpsichord arpeggio (sawtooth heavily lowpassed with fast decay)
    if (s % 2 === 0 || stageIntensity >= 2) {
      const semi = ARP_SEQ[s];
      voice("sawtooth", freq(semi + 12), t, 0.005, 0.28, 0.068, 2800, bgmGain);
    }
    // Stage 3 subtle high filigree bell accent
    if (stageIntensity >= 3 && s % 8 === 6) {
      voice("sine", freq(24), t, 0.008, 0.42, 0.055, 5200, bgmGain);
    }
    step += 1;
  }

  function startBGM() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(tickBGM, 260);
  }

  function setMusicEnabled(on) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(on ? 0.42 : 0.0001, ctx.currentTime, 0.08);
    if (on && !bgmTimer) startBGM();
  }

  function setStageIntensity(stageIdx) {
    stageIntensity = Math.max(1, Math.min(3, (stageIdx | 0) + 1));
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

  // ---- Tactile Alchemy SFX ----
  function playCardFlick(pitchBoost = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Crisp parchment/foil slide + golden snap
    noise(t, 0.004, 0.055, 0.16, 3600 + pitchBoost * 240);
    voice("triangle", 520 + pitchBoost * 55, t, 0.004, 0.06, 0.10, 4200);
  }

  function playCardSlam(lx, lz) {
    if (!ensure()) return;
    const dest = spatialDest(lx, lz);
    const t = ctx.currentTime;
    // Heavy walnut table thump + forged brass slot lock chime
    voice("sine", 118, t, 0.005, 0.14, 0.28, 420, dest);
    noise(t, 0.004, 0.06, 0.14, 1800, dest);
    voice("triangle", 740, t + 0.015, 0.006, 0.16, 0.12, 4800, dest);
  }

  function playBellRing(lx, lz) {
    if (!ensure()) return;
    const dest = spatialDest(lx, lz);
    const t = ctx.currentTime;
    // Resonant Baroque brass service bell (fundamental + shimmering inharmonic partials!)
    const partials = [
      [1046.5, 0.22, 1.05],
      [2093.0, 0.12, 0.72],
      [2793.8, 0.09, 0.55],
      [3520.0, 0.05, 0.38],
    ];
    for (const [f, amp, dur] of partials) {
      voice("sine", f, t, 0.004, dur, amp, 7600, dest);
    }
    noise(t, 0.003, 0.03, 0.12, 4500, dest);
  }

  function playComboStep(comboIdx, isMultiplier = false, lx = 0, lz = 0.5) {
    if (!ensure()) return;
    const dest = spatialDest(lx, lz);
    const t = ctx.currentTime;
    const c = Math.max(0, Math.min(10, comboIdx | 0));
    const semi = HARPSICHORD_SCALE[c % HARPSICHORD_SCALE.length] + 12 * Math.floor(c / HARPSICHORD_SCALE.length) + 12;
    voice("triangle", freq(semi), t, 0.005, 0.26, 0.18, 5600, dest);
    if (isMultiplier) {
      // Sparkling Baroque harp chord arpeggio for ×2 / +1× burst!
      voice("sine", freq(semi + 7), t + 0.035, 0.006, 0.34, 0.16, 6800, dest);
      voice("sine", freq(semi + 12), t + 0.070, 0.006, 0.42, 0.14, 7800, dest);
    }
  }

  function playWeightClang(index, toEnemy, lx, lz) {
    if (!ensure()) return;
    const dest = spatialDest(lx, lz);
    const t = ctx.currentTime;
    const climb = Math.min(8, index) * 45;
    // Heavy solid 24K gold weight slamming onto bronze scale pan!
    voice("sine", toEnemy ? 190 + climb * 0.5 : 135, t, 0.004, 0.16, 0.28, 650, dest);
    voice("triangle", (toEnemy ? 1180 : 620) + climb, t, 0.003, 0.28, 0.18, 6400, dest);
    voice("sine", (toEnemy ? 2420 : 1260) + climb * 1.4, t + 0.006, 0.003, 0.22, 0.11, 8000, dest);
    noise(t, 0.003, 0.04, 0.13, 3200, dest);
  }

  function playWarn() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    voice("sawtooth", 195, t, 0.008, 0.12, 0.12, 780);
    voice("sawtooth", 164, t + 0.08, 0.008, 0.14, 0.11, 700);
  }

  function playOutcome(victory) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const notes = victory ? [12, 16, 19, 24, 28, 31] : [12, 11, 8, 5, 0];
    notes.forEach((s, i) => {
      voice("triangle", freq(s), t + i * 0.095, 0.012, 0.55, 0.17, 4800);
    });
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
        setTimeout(() => old.close().catch(() => {}), 150);
      } catch (_) {}
    }
    ctx = null;
    master = null;
    bgmGain = null;
  }

  return {
    ensure,
    setMusicEnabled,
    setStageIntensity,
    updateListener,
    playCardFlick,
    playCardSlam,
    playBellRing,
    playComboStep,
    playWeightClang,
    playWarn,
    playOutcome,
    dispose,
  };
}
