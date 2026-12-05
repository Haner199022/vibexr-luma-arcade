// ASTROLABE ZERO — Pure Web Audio API Real-Time Horological & Optical Synth (vibeXR rules U14)
// - Ancient Greek Dorian lyre & soft celestial bells BGM (light, calm, short feedback delay, no convolution)
// - Heavy brass ratchet click with metallic overtones for gear ring rotation
// - Deep stone-and-iron mechanical slide + latch thud for secret drawer deployment
// - Crystalline sapphire refraction chimes for prism rotation & beam lock
// - Grand harmonic star-core resonance chord for Act III awakening

const DORIAN_SCALE = [0, 2, 3, 5, 7, 9, 10, 12]; // D Dorian (Ancient Greek modal astrolabe atmosphere)
const ROOT_HZ = 293.66; // D4

export function createAstrolabeAudio({ isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let delayNode = null;
  let delayFb = null;
  let bgmTimer = null;
  let step = 0;
  let actLevel = 1;
  let disposed = false;

  const noteHz = (semi) => ROOT_HZ * Math.pow(2, semi / 12);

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
        bgmGain.gain.value = isMusicEnabled() ? 0.45 : 0.0001;

        // Lightweight short feedback delay (rules U14 compliant)
        delayNode = ctx.createDelay(0.5);
        delayNode.delayTime.value = 0.34;
        delayFb = ctx.createGain();
        delayFb.gain.value = 0.26;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 2100;

        bgmGain.connect(master);
        bgmGain.connect(delayNode);
        delayNode.connect(lp);
        lp.connect(delayFb);
        delayFb.connect(delayNode);
        lp.connect(master);
      } catch (_) {
        return false;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!bgmTimer && isMusicEnabled()) {
      startBGM();
    }
    return true;
  }

  function tone(type, hz, t, a, d, peak, cutoff = 4200, dest = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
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

  function noiseBurst(t, a, d, peak, bandpassHz = 1200, q = 1.6, dest = null) {
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * (a + d + 0.05)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(bandpassHz, t);
    bp.Q.value = q;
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

  function scheduleBGM() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.04;
    const s = step % 16;

    // Subtle warm bronze pendulum drone every 4 beats
    if (s % 4 === 0) {
      tone("sine", noteHz(-12), t, 0.04, 1.35, 0.13, 520, bgmGain);
    }
    // Sparse Dorian lyre plucks
    if (s % 2 === 0 && s % 8 !== 6) {
      const pattern = [0, 4, 2, 5, 7, 4, 3, 0];
      const semi = DORIAN_SCALE[pattern[(step >> 1) % pattern.length]];
      tone("triangle", noteHz(semi), t, 0.012, 0.72, 0.078, 2800, bgmGain);
    }
    // Act II+: crystalline high celestial harmonic sparkle
    if (actLevel >= 2 && s % 4 === 3) {
      const semi = DORIAN_SCALE[(step + 2) % DORIAN_SCALE.length] + 12;
      tone("sine", noteHz(semi), t, 0.015, 0.85, 0.055, 5600, bgmGain);
    }
    // Act IV Unlocked: shimmering fifth overtone
    if (actLevel >= 4 && s % 2 === 1) {
      tone("sine", noteHz(19), t, 0.02, 0.55, 0.045, 6200, bgmGain);
    }
    step += 1;
  }

  function startBGM() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(scheduleBGM, 460);
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.45 : 0.0001, ctx.currentTime, 0.08);
    if (enabled && !bgmTimer) startBGM();
  }

  function setAct(act) {
    actLevel = act;
  }

  // Heavy brass horological ratchet click + metallic overtone ping
  function playBrassRatchet(ringIndex = 0, aligned = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const base = 170 + ringIndex * 48;
    // Crisp escapement mechanical tooth click
    noiseBurst(t, 0.002, 0.032, 0.24, 2400 + ringIndex * 350, 2.2);
    // Brass body resonance + inharmonic overtone
    tone("triangle", base, t, 0.004, 0.11, 0.20, 1900);
    tone("sine", base * 2.76, t + 0.004, 0.004, 0.09, 0.09, 4600);
    // Soft detent lock settle
    noiseBurst(t + 0.048, 0.003, 0.025, 0.12, 1400, 1.8);

    if (aligned) {
      const semi = [0, 4, 7][ringIndex % 3] + 12;
      tone("sine", noteHz(semi), t + 0.04, 0.01, 0.52, 0.15, 5800);
      tone("triangle", noteHz(semi + 7), t + 0.08, 0.01, 0.46, 0.09, 6400);
    }
  }

  // Heavy stone-iron secret drawer mechanical slide & brass latch release
  function playDrawerOpen() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Latch unlock clunk
    tone("sine", 95, t, 0.008, 0.18, 0.34, 480);
    noiseBurst(t, 0.005, 0.06, 0.22, 1600, 1.5);
    // Heavy sliding rail rumble (0.08s -> 0.72s)
    noiseBurst(t + 0.06, 0.08, 0.62, 0.18, 420, 1.4);
    tone("sawtooth", 76, t + 0.08, 0.06, 0.58, 0.09, 320);
    // Final stop latch click + mystical discovery triad
    noiseBurst(t + 0.68, 0.004, 0.045, 0.20, 1900, 2.0);
    [0, 7, 12, 16].forEach((semi, idx) => {
      tone("triangle", noteHz(semi), t + 0.18 + idx * 0.08, 0.015, 0.65, 0.12, 4800);
    });
  }

  // Sapphire prism pickup / rotation crystal chime + refraction lock
  function playPrismChime(prismIdx = 0, aligned = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const baseSemi = 12 + prismIdx * 2;
    // Subtle brass socket turn click
    noiseBurst(t, 0.003, 0.028, 0.14, 2800, 2.4);
    // High glass-sapphire crystal shimmer
    tone("sine", noteHz(baseSemi), t + 0.01, 0.008, 0.36, 0.13, 7200);
    tone("sine", noteHz(baseSemi + 7), t + 0.025, 0.008, 0.30, 0.075, 8400);

    if (aligned) {
      // Optical beam lock-on harmonic arpeggio!
      [0, 4, 7, 12].forEach((s, i) => {
        tone("sine", noteHz(baseSemi + s), t + 0.05 + i * 0.045, 0.01, 0.52, 0.13, 8600);
      });
    }
  }

  // Core unlock rising resonance chord when all 4 laser segments connect
  function playCoreUnlock() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("sine", noteHz(-12), t, 0.06, 1.4, 0.28, 600);
    [0, 4, 7, 12, 16, 19].forEach((s, i) => {
      tone("triangle", noteHz(s), t + i * 0.07, 0.02, 0.95, 0.13, 6200);
    });
  }

  // Act III Finale: Grand Celestial Star Dome resonance chord!
  function playCelestialFinale() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("sine", noteHz(-12), t, 0.08, 2.2, 0.32, 700);
    tone("sine", noteHz(-5), t + 0.05, 0.08, 2.0, 0.22, 900);
    const chord = [0, 4, 7, 11, 14, 16, 19, 24];
    chord.forEach((s, i) => {
      tone("sine", noteHz(s), t + i * 0.065, 0.025, 1.6, 0.13, 8800);
      tone("triangle", noteHz(s - 12), t + i * 0.065, 0.025, 1.2, 0.07, 3600);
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
    setAct,
    playBrassRatchet,
    playDrawerOpen,
    playPrismChime,
    playCoreUnlock,
    playCelestialFinale,
    dispose,
  };
}
