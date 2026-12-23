// Reward sound synthesizer — pure Web Audio API (no audio files needed)
// Plays different tones for GOOD / GREAT / PERFECT / NO VOICE.

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext();
  if (sharedCtx.state === 'suspended') void sharedCtx.resume();
  return sharedCtx;
}

type Note = { freq: number; start: number; duration: number; gain?: number; type?: OscillatorType };

function playSequence(notes: Note[], masterGain = 0.25): void {
  try {
    const ctx = getCtx();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = masterGain;
    master.connect(ctx.destination);

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = n.type || 'sine';
      osc.frequency.value = n.freq;

      const start = now + n.start;
      const end = start + n.duration;
      const peak = n.gain ?? 1;

      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, end);

      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(end + 0.05);
    }
  } catch (err) {
    console.warn('Reward sound failed:', err);
  }
}

// Gentle "ding-dong" for GOOD / OKAY
function playGood(): void {
  playSequence([
    { freq: 660, start: 0.00, duration: 0.18, type: 'triangle' },
    { freq: 880, start: 0.14, duration: 0.22, type: 'triangle' },
    { freq: 1100, start: 0.30, duration: 0.25, type: 'triangle' },
  ], 0.22);
}

// Upbeat sparkle for GREAT!
function playGreat(): void {
  playSequence([
    { freq: 880,  start: 0.00, duration: 0.14, type: 'triangle' },
    { freq: 1100, start: 0.12, duration: 0.14, type: 'triangle' },
    { freq: 1320, start: 0.24, duration: 0.16, type: 'triangle' },
    { freq: 1760, start: 0.40, duration: 0.32, type: 'sine', gain: 0.9 },
  ], 0.24);
}

// Big celebratory fanfare for PERFECT!
function playPerfect(): void {
  const seq: Note[] = [
    { freq: 523.25, start: 0.00, duration: 0.18, type: 'square', gain: 0.8 },
    { freq: 659.25, start: 0.14, duration: 0.18, type: 'square', gain: 0.8 },
    { freq: 783.99, start: 0.28, duration: 0.18, type: 'square', gain: 0.8 },
    { freq: 1046.5, start: 0.42, duration: 0.24, type: 'square', gain: 0.9 },
    { freq: 1318.5, start: 0.60, duration: 0.30, type: 'triangle', gain: 1 },
    { freq: 1568.0, start: 0.80, duration: 0.45, type: 'sine', gain: 1 },
    // Sparkle overlay
    { freq: 2093.0, start: 0.85, duration: 0.22, type: 'sine', gain: 0.6 },
    { freq: 2637.0, start: 1.00, duration: 0.30, type: 'sine', gain: 0.5 },
  ];
  playSequence(seq, 0.26);
}

// Soft "thud" when no voice detected
function playNoVoice(): void {
  playSequence([
    { freq: 220, start: 0.00, duration: 0.20, type: 'sine', gain: 0.7 },
    { freq: 180, start: 0.18, duration: 0.30, type: 'sine', gain: 0.6 },
  ], 0.20);
}

export function playRewardForScore(score: number, voiceDetected: boolean): void {
  if (!voiceDetected || score === 0) { playNoVoice(); return; }
  if (score >= 95) { playPerfect(); return; }
  if (score >= 85) { playGreat(); return; }
  playGood();
}