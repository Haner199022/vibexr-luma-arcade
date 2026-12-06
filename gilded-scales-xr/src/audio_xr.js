// Gilded Scales V2 Flagship — Occult Baroque Live Web Audio Engine (vibeXR Rule U14 Compliant)
// Pure synthesized Web Audio (zero external audio files, zero convolution reverb; one short feedback delay):
// - Haunting cello low drone + slightly detuned antique harpsichord + slow brass metronome tick
// - Escalating Balatro-style semitone pitch ladder on every card & 3D Relic Statuette trigger
// - Witchfire brazier whoosh, blood amber thunder, glass shatter chime, brass bell toll & obsidian monolith shatter!

export function createAlchemyAudio() {
  let ctx = null;
  let masterGain = null;
  let musicGain = null;
  let delayNode = null;
  let delayFeedback = null;
  let musicTimer = null;
  let musicEnabled = true;
  let stepIdx = 0;
  let disposed = false;

  // D Harmonic Minor (occult Baroque cadence with occasional uncanny tritone/detune)
  const SCALE = [146.83, 164.81, 174.61, 220.0, 233.08, 277.18, 293.66, 349.23, 440.0, 554.37];
  const ARP = [0, 3, 5, 6, 4, 3, 1, 5, 0, 4, 6, 8, 5, 3, 2, 1];

  function ensure() {
    if (disposed) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        if (navigator.audioSession) navigator.audioSession.type = "playback";
      } catch (_) {}
      ctx = new AC();

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.62;
      masterGain.connect(ctx.destination);

      musicGain = ctx.createGain();
      musicGain.gain.value = musicEnabled ? 0.16 : 0.0001;
      musicGain.connect(masterGain);

      // Single short occult chamber feedback delay (U14 compliant — no convolution reverb!)
      delayNode = ctx.createDelay(0.5);
      delayNode.delayTime.value = 0.24;
      delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.28;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(wet);
      wet.connect(masterGain);

      startMusicLoop();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function startMusicLoop() {
    if (musicTimer || disposed) return;
    musicTimer = setInterval(() => {
      if (!ctx || ctx.state !== "running" || !musicEnabled || disposed) return;
      const now = ctx.currentTime;
      const noteFreq = SCALE[ARP[stepIdx % ARP.length]];
      const isDownbeat = stepIdx % 4 === 0;
      const detuneCents = stepIdx % 7 === 0 ? -9 : 0; // Uncanny antique harpsichord micro-detune

      // 1. Antique Harpsichord pluck
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(noteFreq, now);
      osc.detune.setValueAtTime(detuneCents, now);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2100, now);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.55);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.11, now + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

      osc.connect(filter);
      filter.connect(env);
      env.connect(musicGain);
      env.connect(delayNode);
      osc.start(now);
      osc.stop(now + 0.75);

      // 2. Occult Cello Low Drone on every 4th beat
      if (isDownbeat) {
        const sub = ctx.createOscillator();
        const subF = ctx.createBiquadFilter();
        const subE = ctx.createGain();
        sub.type = "triangle";
        sub.frequency.setValueAtTime(stepIdx % 8 === 0 ? 73.42 : 87.31, now);
        subF.type = "lowpass";
        subF.frequency.value = 220;
        subE.gain.setValueAtTime(0.0001, now);
        subE.gain.linearRampToValueAtTime(0.14, now + 0.35);
        subE.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
        sub.connect(subF);
        subF.connect(subE);
        subE.connect(musicGain);
        sub.start(now);
        sub.stop(now + 2.35);
      }

      // 3. Soft Clockwork Metronome Tick
      const tick = ctx.createOscillator();
      const te = ctx.createGain();
      tick.type = "square";
      tick.frequency.setValueAtTime(stepIdx % 2 === 0 ? 1580 : 1220, now);
      te.gain.setValueAtTime(0.018, now);
      te.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
      tick.connect(te);
      te.connect(musicGain);
      tick.start(now);
      tick.stop(now + 0.03);

      stepIdx++;
    }, 560);
  }

  function setMusicEnabled(v) {
    musicEnabled = Boolean(v);
    if (ctx && musicGain) {
      musicGain.gain.setTargetAtTime(musicEnabled ? 0.16 : 0.0001, ctx.currentTime, 0.08);
    }
  }

  function playCardFlick(idx = 0) {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(520 + idx * 45, now);
    o.frequency.exponentialRampToValueAtTime(860 + idx * 55, now + 0.06);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    o.connect(g);
    g.connect(masterGain);
    o.start(now);
    o.stop(now + 0.08);
  }

  function playCardSlam() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(195, now);
    o.frequency.exponentialRampToValueAtTime(62, now + 0.11);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    o.connect(g);
    g.connect(masterGain);
    o.start(now);
    o.stop(now + 0.14);
  }

  function playBrazierBurn() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    // Filtered noise whoosh + eerie rising ember shimmer
    const bufLen = Math.floor(ac.sampleRate * 0.38);
    const buf = ac.createBuffer(1, bufLen, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(600, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.34);
    bp.Q.value = 2.4;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.30, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    g.connect(delayNode);
    src.start(now);
  }

  function playBloodPact() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    // Deep ominous bronze gong + crimson sub drop
    for (const [freq, dur, vol] of [[110, 0.85, 0.30], [155.56, 0.72, 0.20], [311.13, 0.55, 0.12]]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sawtooth";
      const f = ac.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(920, now);
      f.frequency.exponentialRampToValueAtTime(140, now + dur);
      o.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(f);
      f.connect(g);
      g.connect(masterGain);
      g.connect(delayNode);
      o.start(now);
      o.stop(now + dur + 0.04);
    }
  }

  function playBellRing() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    // Authentic inharmonic forged brass handbell partials
    for (const [ratio, gainVal, dur] of [
      [1.0, 0.24, 1.15],
      [2.01, 0.14, 0.88],
      [2.76, 0.09, 0.65],
      [4.12, 0.05, 0.45],
    ]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(587.33 * ratio, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gainVal, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g);
      g.connect(masterGain);
      g.connect(delayNode);
      o.start(now);
      o.stop(now + dur + 0.03);
    }
  }

  function playComboStep(step, isMult = false) {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    // Balatro semitone pitch-climb ladder!
    const baseFreq = (isMult ? 392.0 : 293.66) * Math.pow(1.059463, Math.min(18, step));
    const o = ac.createOscillator();
    const o2 = ac.createOscillator();
    const g = ac.createGain();
    o.type = isMult ? "triangle" : "sine";
    o2.type = "sine";
    o.frequency.setValueAtTime(baseFreq, now);
    o2.frequency.setValueAtTime(baseFreq * (isMult ? 1.5 : 2.0), now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isMult ? 0.24 : 0.17, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (isMult ? 0.34 : 0.22));
    o.connect(g);
    o2.connect(g);
    g.connect(masterGain);
    g.connect(delayNode);
    o.start(now);
    o2.start(now);
    o.stop(now + 0.36);
    o2.stop(now + 0.36);
  }

  function playGlassShatter() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    for (let i = 0; i < 5; i++) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(2200 + i * 680 + Math.random() * 300, now + i * 0.025);
      g.gain.setValueAtTime(0.11, now + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.025 + 0.14);
      o.connect(g);
      g.connect(masterGain);
      o.start(now + i * 0.025);
      o.stop(now + i * 0.025 + 0.15);
    }
  }

  function playWeightClang(heavy = false) {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const base = heavy ? 280 : 620;
    for (const [r, v] of [[1.0, 0.24], [1.62, 0.14], [2.87, 0.08]]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(base * r, now);
      o.frequency.exponentialRampToValueAtTime(base * r * 0.92, now + 0.24);
      g.gain.setValueAtTime(v, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.38 : 0.22));
      o.connect(g);
      g.connect(masterGain);
      o.start(now);
      o.stop(now + 0.40);
    }
  }

  function playObsidianBreak() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    // Dramatic booming shatter + triumphant golden major chord!
    playWeightClang(true);
    for (const [f, delay] of [[293.66, 0.05], [369.99, 0.12], [440.0, 0.19], [587.33, 0.27]]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(f, now + delay);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(0.18, now + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.85);
      o.connect(g);
      g.connect(masterGain);
      g.connect(delayNode);
      o.start(now + delay);
      o.stop(now + delay + 0.90);
    }
  }

  function playWarn() {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(160, now);
    o.frequency.linearRampToValueAtTime(125, now + 0.16);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    o.connect(g);
    g.connect(masterGain);
    o.start(now);
    o.stop(now + 0.20);
  }

  function dispose() {
    disposed = true;
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    ensure,
    setMusicEnabled,
    playCardFlick,
    playCardSlam,
    playBrazierBurn,
    playBloodPact,
    playBellRing,
    playComboStep,
    playGlassShatter,
    playWeightClang,
    playObsidianBreak,
    playWarn,
    dispose,
  };
}
