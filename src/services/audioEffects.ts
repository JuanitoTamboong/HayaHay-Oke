// src/services/audioEffects.ts

export type AudioFxSettings = {
  micEchoEnabled: boolean;
  micEchoDelayMs: number;     // 80–300ms
  micEchoFeedback: number;    // 0–0.7
  micEchoWet: number;         // 0–1
  micPresence: number;        // -6 to +9 dB (2–5kHz)
  micGain: number;            // 0–2

  speakerBass: number;        // -12 to +12 dB (low shelf)
  speakerMid: number;         // -12 to +12 dB (peaking ~1kHz)
  speakerTreble: number;      // -12 to +12 dB (high shelf)
  speakerGain: number;        // 0–1.5
  compressorEnabled: boolean;

  transposeSemitones: number; // -12 to +12
  tempoPercent: number;       // 50–200
};

export const DEFAULT_FX: AudioFxSettings = {
  micEchoEnabled: false,      // OFF by default — hindi masakit sa tenga
  micEchoDelayMs: 180,
  micEchoFeedback: 0.18,
  micEchoWet: 0.14,
  micPresence: 1,
  micGain: 0.85,

  speakerBass: 2,
  speakerMid: 0,
  speakerTreble: 3,
  speakerGain: 1.0,
  compressorEnabled: true,

  transposeSemitones: 0,
  tempoPercent: 100
};

export const FX_STORAGE_KEY = 'hayahay_audio_fx_v1';

const clamp = (v: number, min: number, max: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

function sanitizeFx(raw: Partial<AudioFxSettings>): AudioFxSettings {
  const merged = { ...DEFAULT_FX, ...raw };
  return {
    micEchoEnabled: Boolean(merged.micEchoEnabled),
    micEchoDelayMs: clamp(merged.micEchoDelayMs, 60, 350),
    micEchoFeedback: clamp(merged.micEchoFeedback, 0, 0.7),
    micEchoWet: clamp(merged.micEchoWet, 0, 1),
    micPresence: clamp(merged.micPresence, -6, 9),
    micGain: clamp(merged.micGain, 0, 2),

    speakerBass: clamp(merged.speakerBass, -12, 12),
    speakerMid: clamp(merged.speakerMid, -12, 12),
    speakerTreble: clamp(merged.speakerTreble, -12, 12),
    speakerGain: clamp(merged.speakerGain, 0, 1.5),
    compressorEnabled: Boolean(merged.compressorEnabled),

    transposeSemitones: clamp(merged.transposeSemitones, -12, 12),
    tempoPercent: clamp(merged.tempoPercent, 50, 200)
  };
}

export function loadFxSettings(): AudioFxSettings {
  try {
    const raw = localStorage.getItem(FX_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FX };
    return sanitizeFx(JSON.parse(raw) as Partial<AudioFxSettings>);
  } catch {
    return { ...DEFAULT_FX };
  }
}

export function saveFxSettings(fx: AudioFxSettings) {
  try { localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(sanitizeFx(fx))); } catch {}
}

/** Ibinabalik sa default at binubura ang saved settings. */
export function resetFxSettings(): AudioFxSettings {
  try { localStorage.removeItem(FX_STORAGE_KEY); } catch {}
  return { ...DEFAULT_FX };
}

/** Check kung default pa ang settings (para sa UI indicator). */
export function isDefaultFx(fx: AudioFxSettings): boolean {
  return (Object.keys(DEFAULT_FX) as (keyof AudioFxSettings)[]).every(
    key => fx[key] === DEFAULT_FX[key]
  );
}

/**
 * Master / Speaker chain:
 * source -> bass(low shelf) -> mid(peaking) -> treble(high shelf) -> compressor -> master gain -> destination
 */
export function buildSpeakerChain(ctx: AudioContext, fx: AudioFxSettings) {
  const bass = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 160;

  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1000;
  mid.Q.value = 0.9;

  const treble = ctx.createBiquadFilter();
  treble.type = 'highshelf';
  treble.frequency.value = 4200;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 20;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.2;

  const master = ctx.createGain();

  bass.connect(mid).connect(treble).connect(comp).connect(master).connect(ctx.destination);

  const apply = (s: AudioFxSettings) => {
    const safe = sanitizeFx(s);
    bass.gain.value = safe.speakerBass;
    mid.gain.value = safe.speakerMid;
    treble.gain.value = safe.speakerTreble;
    master.gain.value = safe.speakerGain;

    // Compressor bypass: transparent kapag naka-OFF
    if (safe.compressorEnabled) {
      comp.threshold.value = -18;
      comp.knee.value = 20;
      comp.ratio.value = 4;
    } else {
      comp.threshold.value = 0;
      comp.knee.value = 0;
      comp.ratio.value = 1;
    }
  };
  apply(fx);

  return {
    input: bass,
    output: master,
    nodes: { bass, mid, treble, comp, master },
    apply
  };
}

/**
 * Mic chain:
 * source -> micGain -> presence(peaking) -> [dry] -> output
 *                                       \-> [delay+feedback] -> wet -> output
 * output -> masterMute -> limiter -> destination
 *
 * - setMuted(true)  => zero output talaga (tumitigil ang mic)
 * - micEchoEnabled=false => zero feedback + wet (buhay pa rin ang dry voice)
 * - limiter => hard -12 dB ceiling para hindi masakit sa tenga
 */
export function buildMicChain(ctx: AudioContext, fx: AudioFxSettings) {
  const input = ctx.createGain();
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3200;
  presence.Q.value = 1.0;

  const dry = ctx.createGain();
  const wet = ctx.createGain();

  const delay = ctx.createDelay(1.0);
  const feedback = ctx.createGain();
  const output = ctx.createGain();
  const masterMute = ctx.createGain();

  // Hard limiter — hindi lalampas sa -12 dB ang mic signal
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;

  input.connect(presence);
  presence.connect(dry).connect(output);

  // Echo path
  presence.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet).connect(output);

  // Output -> mute gate -> limiter -> destination
  output.connect(masterMute).connect(limiter).connect(ctx.destination);

  const apply = (s: AudioFxSettings) => {
    const safe = sanitizeFx(s);
    input.gain.value = safe.micGain;
    presence.gain.value = safe.micPresence;
    delay.delayTime.value = Math.max(0.02, Math.min(0.9, safe.micEchoDelayMs / 1000));

    if (safe.micEchoEnabled) {
      feedback.gain.value = safe.micEchoFeedback;
      wet.gain.value = safe.micEchoWet;
    } else {
      feedback.gain.value = 0;
      wet.gain.value = 0;
    }
    dry.gain.value = 1.0;
  };
  apply(fx);

  const setMuted = (muted: boolean) => {
    masterMute.gain.value = muted ? 0 : 1;
  };
  setMuted(false);

  const dispose = () => {
    try {
      input.disconnect();
      presence.disconnect();
      dry.disconnect();
      wet.disconnect();
      delay.disconnect();
      feedback.disconnect();
      output.disconnect();
      masterMute.disconnect();
      limiter.disconnect();
    } catch {}
  };

  return { input, output: limiter, apply, setMuted, dispose };
}