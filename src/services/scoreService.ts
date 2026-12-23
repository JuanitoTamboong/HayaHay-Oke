// Karaoke scoring tracker — accurate voice-based score.
// No points are awarded if the mic is off or no voice is detected.

export type WordHit = { text: string; hit: boolean };
export type ScoreSummary = {
  score: number;
  wordsHit: number;
  wordsTotal: number;
  micUsed: boolean;
  voiceDetected: boolean;
};

export interface ScoreTracker {
  setTimeline(words: Array<{ text: string; time: number; endTime: number }>): void;
  update(currentTime: number): void;
  getScore(): number;
  getWordHits(): WordHit[];
  getSummary(): ScoreSummary;
  finalize(): ScoreSummary;
  reset(): void;
  attachMicStream(stream: MediaStream): Promise<void>;
  detachMic(): void;
  setMicActive(active: boolean): void;
  dispose(): void;
}

type TimedWord = { text: string; time: number; endTime: number };

export function createScoreTracker(): ScoreTracker {
  let words: TimedWord[] = [];
  let hits: WordHit[] = [];
  let score = 0;
  let scoredCount = 0;
  let finalized = false;
  let micUsed = false;
  let voiceDetected = false;

  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let dataArray: Uint8Array<ArrayBuffer> | null = null;
  let freqArray: Uint8Array<ArrayBuffer> | null = null;
  let micActive = false;
  let lastSampleTime = 0;

  const MIN_VOLUME = 0.025;     // must actually be singing
  const MIN_TONE_HZ = 90;       // below human voice
  const MAX_TONE_HZ = 1100;     // above human voice
  const MIN_TONE_STRENGTH = 70; // FFT peak threshold

  function computeRms(): number {
    if (!analyser || !dataArray) return 0;
    analyser.getByteTimeDomainData(dataArray);
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const v = (dataArray[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / dataArray.length);
  }

  function hasVocalTone(): boolean {
    if (!analyser || !freqArray || !audioCtx) return false;
    analyser.getByteFrequencyData(freqArray);
    const binHz = audioCtx.sampleRate / analyser.fftSize;
    const minBin = Math.max(1, Math.floor(MIN_TONE_HZ / binHz));
    const maxBin = Math.min(freqArray.length - 1, Math.ceil(MAX_TONE_HZ / binHz));
    let peak = 0;
    for (let i = minBin; i <= maxBin; i++) {
      if (freqArray[i] > peak) peak = freqArray[i];
    }
    return peak >= MIN_TONE_STRENGTH;
  }

  function setTimeline(next: Array<{ text: string; time: number; endTime: number }>) {
    words = [...next];
    hits = words.map(w => ({ text: w.text, hit: false }));
    score = 0;
    scoredCount = 0;
    finalized = false;
    voiceDetected = false;
  }

  function update(currentTime: number) {
    if (finalized || !words.length) return;
    if (currentTime - lastSampleTime < 0.08) return;
    lastSampleTime = currentTime;

    const activeIndex = words.findIndex(
      w => currentTime >= w.time && currentTime < w.endTime
    );
    if (activeIndex < 0) return;
    if (hits[activeIndex]?.hit) return;

    // ── CRITICAL: walang mic → walang puntos ──
    if (!micActive || !analyser) return;

    const rms = computeRms();
    if (rms < MIN_VOLUME) return;

    if (!hasVocalTone()) return;

    // Voice detected inside an active word → hit
    voiceDetected = true;
    hits[activeIndex] = { text: words[activeIndex].text, hit: true };
    scoredCount++;
    score = Math.min(100, Math.round((scoredCount / Math.max(1, words.length)) * 100));
  }

  function getScore() { return score; }
  function getWordHits() { return hits; }

  function getSummary(): ScoreSummary {
    return {
      score,
      wordsHit: scoredCount,
      wordsTotal: words.length,
      micUsed,
      voiceDetected
    };
  }

  function finalize(): ScoreSummary {
    finalized = true;
    if (!voiceDetected) {
      // Walang narinig na boses → zero talaga
      score = 0;
    }
    return getSummary();
  }

  function reset() {
    words = [];
    hits = [];
    score = 0;
    scoredCount = 0;
    finalized = false;
    voiceDetected = false;
  }

  async function attachMicStream(stream: MediaStream) {
    try {
      audioCtx = new AudioContext();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);
      dataArray = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      freqArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      micActive = true;
      micUsed = true;
    } catch (err) {
      console.warn('Score mic attach failed:', err);
    }
  }

  function detachMic() {
    try { source?.disconnect(); audioCtx?.close(); } catch {}
    source = null;
    analyser = null;
    audioCtx = null;
    dataArray = null;
    freqArray = null;
    micActive = false;
  }

  function setMicActive(active: boolean) {
    micActive = active;
    if (active) micUsed = true;
  }

  function dispose() { detachMic(); }

  return {
    setTimeline, update,
    getScore, getWordHits, getSummary, finalize,
    reset,
    attachMicStream, detachMic, setMicActive, dispose
  };
}