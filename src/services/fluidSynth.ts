import { Capacitor, registerPlugin } from '@capacitor/core';

export interface FluidSynthPlugin {
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  loadSoundFont(options: { path: string }): Promise<{ loaded: boolean }>;
  loadMidi(options: { path: string }): Promise<{ loaded: boolean }>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  setTempo(options: { multiplier: number }): Promise<void>;
  setTranspose(options: { semitones: number }): Promise<void>;
  setMasterGain(options: { gain: number }): Promise<void>;
  setTrackMute(options: { track: number; muted: boolean }): Promise<void>;
}

export const FluidSynth = registerPlugin<FluidSynthPlugin>('FluidSynth');

export async function checkFluidSynth(): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    return 'MIDI metadata import is available in the browser. SoundFont playback requires the Android FluidSynth plugin.';
  }

  try {
    const status = await FluidSynth.isAvailable();
    return status.available
      ? 'FluidSynth engine is ready.'
      : status.reason || 'FluidSynth native engine has not been added to this starter project yet.';
  } catch {
    return 'FluidSynth native bridge is not installed yet. The UI is ready for integration.';
  }
}