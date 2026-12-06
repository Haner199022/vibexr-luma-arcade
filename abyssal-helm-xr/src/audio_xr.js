// Pure Web Audio API Abyssal Submarine Sound Engine (vibeXR rules U14 compliant)
// - Zero external audio samples, zero heavy convolution reverb (short feedback delay only)
// - Features:
//   1. Ethereal deep-sea sonar "Ping——" echo with resonant feedback tail
//   2. Pressurized submarine low-frequency thruster hum smoothly scaled to 3 throttle notches
//   3. Crisp mechanical ratchet detent click for the titanium thrust lever
//   4. Ascending harmonic bio-scanner beam tone
//   5. Haunting synthesized abyssal whale-song chord resonance on sample completion
//   6. Calm sparse deep-ocean crystalline BGM (Music toggleable, cleanly faded out in exit)

const DORIAN_ABYSS = [0, 2, 3, 7, 9, 12, 14]; // Deep D-Dorian aquatic scale
const BASE_HZ = 146.83; // D3

export function createAbyssalAudio({ isMusicEnabled }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let master = null;
  let bgmGain = null;
  let delayNode = null;
  let delayFb = null;
  let humOsc = null;
  let humSub = null;
  let humGain = null;
  let humFilter = null;
  let bgmTimer = null;
  let step = 0;
  let disposed = false;
  let targetThrottle = 0;

  const freq = (semi) => BASE_HZ * Math.pow(2, semi / 12);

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
        master.gain.linearRampToValueAtTime(0.26, ctx.currentTime + 0.7);
        master.connect(ctx.destination);

        // Short oceanic feedback delay (U14 compliant: lightweight echo, no convolver)
        delayNode = ctx.createDelay(0.8);
        delayNode.delayTime.value = 0.36;
        delayFb = ctx.createGain();
        delayFb.gain.value = 0.34;
        const delayLp = ctx.createBiquadFilter();
        delayLp.type = "lowpass";
        delayLp.frequency.value = 1650;

        delayNode.connect(delayLp);
        delayLp.connect(delayFb);
        delayFb.connect(delayNode);
        delayLp.connect(master);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = isMusicEnabled() ? 0.48 : 0.0001;
        bgmGain.connect(master);
        bgmGain.connect(delayNode);

        // Continuous pressurized submarine underwater thruster hum
        humOsc = ctx.createOscillator();
        humSub = ctx.createOscillator();
        humFilter = ctx.createBiquadFilter();
        humGain = ctx.createGain();
        humOsc.type = "triangle";
        humSub.type = "sine";
        humOsc.frequency.value = 54;
        humSub.frequency.value = 36;
        humFilter.type = "lowpass";
        humFilter.frequency.value = 140;
        humGain.gain.value = isMusicEnabled() ? 0.14 : 0.0001;
        humOsc.connect(humFilter);
        humSub.connect(humFilter);
        humFilter.connect(humGain);
        humGain.connect(master);
        humOsc.start();
        humSub.start();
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
    applyThrottleHum();
    return true;
  }

  function applyThrottleHum() {
    if (!ctx || !humOsc || !humGain || !humFilter) return;
    const t = ctx.currentTime;
    const baseF = [52, 68, 86][targetThrottle] || 52;
    const subF = [35, 44, 56][targetThrottle] || 35;
    const cut = [130, 210, 320][targetThrottle] || 130;
    const amp = isMusicEnabled() ? [0.11, 0.17, 0.23][targetThrottle] : 0.0001;
    humOsc.frequency.setTargetAtTime(baseF, t, 0.25);
    humSub.frequency.setTargetAtTime(subF, t, 0.25);
    humFilter.frequency.setTargetAtTime(cut, t, 0.25);
    humGain.gain.setTargetAtTime(amp, t, 0.20);
  }

  function tone(type, hz, startT, atk, rel, peak, cutoff = 3600, sendEcho = false) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(hz, startT);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, startT);
    g.gain.setValueAtTime(0.0001, startT);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startT + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, startT + atk + rel);
    o.connect(lp);
    lp.connect(g);
    g.connect(master);
    if (sendEcho && delayNode) g.connect(delayNode);
    o.start(startT);
    o.stop(startT + atk + rel + 0.06);
  }

  function scheduleBGMNote() {
    if (disposed || !ctx || ctx.state !== "running" || !isMusicEnabled()) return;
    const t = ctx.currentTime + 0.05;
    const s = step % 16;
    if (s === 0 || s === 8) {
      tone("sine", freq(-12), t, 0.18, 2.4, 0.09, 420, true);
    }
    if (s % 4 === 2) {
      const n = DORIAN_ABYSS[(step + 1) % DORIAN_ABYSS.length];
      tone("sine", freq(n + 12), t, 0.04, 1.35, 0.055, 2200, true);
    }
    if (s === 6 || s === 14) {
      const n = DORIAN_ABYSS[(step * 2) % DORIAN_ABYSS.length];
      tone("triangle", freq(n + 24), t, 0.025, 0.9, 0.032, 3200, true);
    }
    step += 1;
  }

  function startBGMLoop() {
    if (bgmTimer) clearInterval(bgmTimer);
    bgmTimer = setInterval(scheduleBGMNote, 680);
  }

  function setMusicEnabled(enabled) {
    if (!ctx || !bgmGain) return;
    bgmGain.gain.setTargetAtTime(enabled ? 0.48 : 0.0001, ctx.currentTime, 0.1);
    applyThrottleHum();
    if (enabled && !bgmTimer) startBGMLoop();
  }

  function setThrottleLevel(level) {
    targetThrottle = Math.max(0, Math.min(2, level | 0));
    applyThrottleHum();
  }

  // Signature Mechanical Ratchet Detent Lock Sound
  function playLeverRatchet(level) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const pitch = 420 + level * 165;
    tone("square", pitch, t, 0.004, 0.035, 0.11, 2200, false);
    tone("triangle", pitch * 1.48, t + 0.03, 0.005, 0.055, 0.13, 3200, false);
  }

  // Signature Deep-Sea Sonar "Ping——" with resonant oceanic echo!
  function playSonarPing() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(1340, t);
    o.frequency.exponentialRampToValueAtTime(1285, t + 0.95);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    o.connect(g);
    g.connect(master);
    if (delayNode) g.connect(delayNode);
    o.start(t);
    o.stop(t + 1.2);
    // Warm sub-ping harmonic
    tone("sine", 670, t + 0.01, 0.02, 0.85, 0.12, 1800, true);
  }

  // Ascending Bio-Scanner Harmonic Tick
  function playScanPulse(progress) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const base = 520 + progress * 640;
    tone("sine", base, t, 0.012, 0.16, 0.10, 4200, true);
    tone("triangle", base * 1.5, t + 0.02, 0.01, 0.11, 0.05, 4800, false);
  }

  // Haunting Synthesized Abyssal Whale-Song Chord Resonance on 100% Sample Capture!
  function playWhaleChord(allComplete = false) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    // Gliding whale song voice
    const w = ctx.createOscillator();
    const wf = ctx.createBiquadFilter();
    const wg = ctx.createGain();
    w.type = "sawtooth";
    w.frequency.setValueAtTime(165, t);
    w.frequency.exponentialRampToValueAtTime(255, t + 0.55);
    w.frequency.exponentialRampToValueAtTime(192, t + 1.45);
    wf.type = "bandpass";
    wf.frequency.setValueAtTime(340, t);
    wf.Q.value = 3.2;
    wg.gain.setValueAtTime(0.0001, t);
    wg.gain.exponentialRampToValueAtTime(0.20, t + 0.18);
    wg.gain.exponentialRampToValueAtTime(0.0001, t + 1.65);
    w.connect(wf);
    wf.connect(wg);
    wg.connect(master);
    if (delayNode) wg.connect(delayNode);
    w.start(t);
    w.stop(t + 1.72);

    // Shimmering D-Dorian celebration arpeggio
    const chord = allComplete ? [0, 3, 7, 12, 14, 19, 24] : [0, 7, 12, 14, 19];
    chord.forEach((semi, idx) => {
      tone("sine", freq(semi + 12), t + idx * 0.085, 0.02, 0.95, 0.12, 4600, true);
    });
  }

  // Gentle Hydrothermal Plume Warning Tone
  function playThermalAlert() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone("triangle", 220, t, 0.015, 0.22, 0.11, 900, false);
    tone("triangle", 185, t + 0.14, 0.015, 0.24, 0.09, 800, false);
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
    bgmGain = null;
    humOsc = null;
    humSub = null;
  }

  return {
    ensure,
    setMusicEnabled,
    setThrottleLevel,
    playLeverRatchet,
    playSonarPing,
    playScanPulse,
    playWhaleChord,
    playThermalAlert,
    dispose,
  };
}
