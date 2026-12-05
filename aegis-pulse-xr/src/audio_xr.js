// AEGIS PULSE XR — Pure Web Audio API Dynamic Bullet-Time Sound Engine (vibeXR rules U14 compliant)
// - Master time-dilation lowpass filter dynamically tracks `timeScale` (deep ~380Hz slow-mo -> razor 4800Hz full speed)
// - Lightweight cyber-synth Dorian pulse BGM with short feedback delay (no convolution reverb)
// - Crisp metallic harmonic parry "CLANG!", mech charge alert, crystal shatter, and AEGIS NOVA shockwave

const DORIAN_SCALE = [0, 2, 3, 5, 7, 9, 10]; // D Dorian sci-fi heroic scale
const ROOT_HZ = 146.83; // D3

export function createAegisAudio({ isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let timeFilter = null; // Dynamic lowpass modulated by bullet-time scale!
  let bgmGain = null;
  let sfxGain = null;
  let bgmTimer = null;
  let currentTimeScale = 0.22;
  let waveTier = 1;
  let step = 0;
  let disposed = false;

  const freq = (semi) => ROOT_HZ * Math.pow(2, semi / 12);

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
        master.gain.linearRampToValueAtTime(0.28, ctx.currentTime + 0.5);
        master.connect(ctx.destination);

        // Dynamic Bullet-Time Lowpass Filter on BGM + Ambient bus
        timeFilter = ctx.createBiquadFilter();
        timeFilter.type = "lowpass";
        timeFilter.frequency.value = 460;
        timeFilter.Q.value = 1.6;
        timeFilter.connect(master);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.56 : 0.0001;

        // Short feedback delay (lightweight, U14 compliant)
        const delay = ctx.createDelay(0.45);
        delay.delayTime.value = 0.24;
        const fb = ctx.createGain();
        fb.gain.value = 0.22;
        const dlp = ctx.createBiquadFilter();
        dlp.type = "lowpass";
        dlp.frequency.value = 2200;

        bgmGain.connect(timeFilter);
        bgmGain.connect(delay);
        delay.connect(dlp);
        dlp.connect(fb);
        fb.connect(delay);
        dlp.connect(timeFilter);

        // Direct crisp SFX bus (parries stay ultra-crisp while ambient/charge sweeps respond to timeScale)
        sfxGain = ctx.createGain();
        sfxGain.gain.value = 0.95;
        sfxGain.connect(master);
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

  function tone(type, f, t, a, d, peak, cutoff = 4200, dest = null, fEnd = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(25, f), t);
    if (fEnd !== null) {
      o.frequency.exponentialRampToValueAtTime(Math.max(25, fEnd), t + a + d);
    }
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(lp);
    lp.connect(g);
    g.connect(dest || sfxGain || master);
    o.start(t);
    o.stop(t + a + d + 0.04);
  }

  function noiseBurst(t, a, d, peak, cutoff = 2800, hpHz = 0, dest = null) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.04)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.2);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    let node = src;
    if (hpHz > 0) {
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(hpHz, t);
      node.connect(hp);
      node = hp;
    }
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    node.connect(lp);
    lp.connect(g);
    g.connect(dest || sfxGain || master);
    src.start(t);
    src.stop(t + a + d + 0.04);
  }

  function scheduleBGMNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.03;
    const s = step % 16;
    const pitchShift = currentTimeScale < 0.45 ? -2 : 0; // Subtle deep dilation detune in slow-mo

    // Deep cyber bass pulse
    if (s % 4 === 0) {
      const rootSemi = s === 12 ? -2 : s === 8 ? 3 : 0;
      tone("sawtooth", freq(rootSemi - 12 + pitchShift), t, 0.018, 0.42, 0.16, 1200, bgmGain);
    }
    // Kinetic Dorian arpeggio shimmer
    if (s % 2 === 0) {
      const idx = (s / 2 + waveTier) % DORIAN_SCALE.length;
      tone("triangle", freq(DORIAN_SCALE[idx] + 12 + pitchShift), t, 0.008, 0.24, 0.085, 3600, bgmGain);
    }
    // High crisp cyber hi-hat ticks on higher waves
    if (waveTier >= 2 && s % 4 === 2) {
      noiseBurst(t, 0.004, 0.04, 0.055, 6500, 2400, bgmGain);
    }
    // Boss octave brass-synth tension hit
    if (waveTier >= 3 && (s === 6 || s === 14)) {
      tone("sawtooth", freq(7 + pitchShift), t, 0.012, 0.22, 0.07, 2600, bgmGain);
    }
    step += 1;
  }

  function startBGMLoop() {
    if (bgmTimer) clearInterval(bgmTimer);
    const ms = Math.round(235 - (waveTier - 1) * 20);
    bgmTimer = setInterval(scheduleBGMNote, ms);
  }

  function setTimeScale(ts) {
    currentTimeScale = Math.max(0.15, Math.min(1.2, ts));
    if (!ctx || !timeFilter) return;
    const norm = Math.max(0, Math.min(1, (currentTimeScale - 0.22) / 0.78));
    const cutoff = 380 + norm * norm * 4500;
    const q = 2.1 - norm * 1.1;
    timeFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.045);
    timeFilter.Q.setTargetAtTime(q, ctx.currentTime, 0.06);
  }

  function setWaveTier(tier) {
    waveTier = Math.max(1, Math.min(3, tier | 0 || 1));
    if (bgmTimer && isMusicEnabled()) startBGMLoop();
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.56 : 0.0001, ctx.currentTime, 0.08);
    if (enabled && !bgmTimer) startBGMLoop();
  }

  // ---- High-Craft Combat SFX ----
  function playClick(hz = 640) {
    if (!ensure()) return;
    tone("triangle", hz, ctx.currentTime, 0.005, 0.055, 0.14, 3800);
  }

  /**
   * Signature metallic crystal parry "CLANG—!" with harmonic combo pitch climb.
   */
  function playParry(isPerfect = false, combo = 1) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const semi = DORIAN_SCALE[Math.min(combo, 12) % DORIAN_SCALE.length] + 24;
    const baseF = freq(semi);
    // Razor metallic inharmonic overtones ("锵——!")
    tone("triangle", baseF, t, 0.003, isPerfect ? 0.42 : 0.28, isPerfect ? 0.34 : 0.25, 9200);
    tone("sine", baseF * 2.41, t, 0.002, isPerfect ? 0.38 : 0.22, isPerfect ? 0.22 : 0.15, 11000);
    tone("sine", baseF * 3.85, t + 0.005, 0.002, 0.18, 0.12, 12000);
    noiseBurst(t, 0.002, 0.065, isPerfect ? 0.26 : 0.16, 10000, 3200);
    if (isPerfect) {
      // Sub kinetic shock thump + golden fifth resonance
      tone("sine", 130, t, 0.004, 0.24, 0.36, 520, sfxGain, 52);
      tone("triangle", baseF * 1.5, t + 0.025, 0.006, 0.34, 0.18, 8600);
    }
  }

  function playEnemyCharge(isSniper = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const startF = isSniper ? 420 : 280;
    const endF = isSniper ? 1480 : 760;
    const dur = isSniper ? 0.42 : 0.26;
    tone("sawtooth", startF, t, 0.02, dur, 0.09, 2600, timeFilter, endF);
  }

  function playEnemyFire(isSniper = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    if (isSniper) {
      tone("sawtooth", 1680, t, 0.004, 0.22, 0.18, 6200, sfxGain, 260);
      noiseBurst(t, 0.003, 0.11, 0.14, 5400, 1400);
    } else {
      tone("triangle", 860, t, 0.004, 0.14, 0.14, 4200, sfxGain, 220);
    }
  }

  function playEnemyShatter(isBoss = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Deep kinetic shock + polyhedral crystalline shatter chimes
    tone("sine", isBoss ? 110 : 145, t, 0.008, isBoss ? 0.62 : 0.34, isBoss ? 0.42 : 0.30, 620, sfxGain, 38);
    noiseBurst(t, 0.005, isBoss ? 0.48 : 0.26, isBoss ? 0.32 : 0.22, 4800, 900);
    const shards = isBoss ? [12, 16, 19, 24, 28, 31] : [14, 19, 24, 26];
    shards.forEach((s, i) => {
      tone("sine", freq(s + 12), t + i * 0.026, 0.003, 0.20, 0.12, 9500);
    });
  }

  function playNovaBlast() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Huge resonant AEGIS NOVA pulse wave
    tone("sine", 240, t, 0.01, 0.65, 0.42, 900, sfxGain, 44);
    tone("sawtooth", 180, t, 0.02, 0.52, 0.22, 3400, sfxGain, 880);
    noiseBurst(t, 0.008, 0.44, 0.28, 7200, 1200);
    [0, 7, 12, 19, 24].forEach((s, i) => {
      tone("triangle", freq(s + 12), t + i * 0.035, 0.006, 0.46, 0.16, 8400);
    });
  }

  function playPlayerHit() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("sawtooth", 165, t, 0.008, 0.28, 0.28, 860, sfxGain, 72);
    noiseBurst(t, 0.006, 0.20, 0.22, 1400, 180);
  }

  function playWaveStart(waveNum) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const shift = (waveNum - 1) * 2;
    [0, 5, 7, 12].forEach((s, i) => {
      tone("triangle", freq(s + shift + 5), t + i * 0.07, 0.014, 0.36, 0.14, 3800);
    });
  }

  function playOutcome(victory) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const notes = victory ? [0, 4, 7, 12, 14, 19] : [12, 10, 7, 3, 0];
    notes.forEach((s, i) => {
      tone("triangle", freq(s + 12), t + i * 0.09, 0.014, 0.48, 0.16, 4600);
    });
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
        const old = ctx;
        setTimeout(() => { old.close().catch(() => {}); }, 160);
      } catch (_) {}
    }
    ctx = null;
    master = null;
    timeFilter = null;
    bgmGain = null;
    sfxGain = null;
  }

  return {
    ensure,
    setTimeScale,
    setWaveTier,
    setMusicEnabled,
    playClick,
    playParry,
    playEnemyCharge,
    playEnemyFire,
    playEnemyShatter,
    playNovaBlast,
    playPlayerHit,
    playWaveStart,
    playOutcome,
    dispose,
  };
}
