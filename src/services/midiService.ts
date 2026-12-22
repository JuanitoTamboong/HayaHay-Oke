import { Midi } from '@tonejs/midi';
import type { Song } from '../types/music';

function safeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function inspectMidi(file: File): Promise<Song> {
  const bytes = await file.arrayBuffer();
  const playable = bytes.slice(0);
  const midi = new Midi(bytes);
  const firstTrackName = midi.tracks.find(t => t.name && t.name.trim())?.name;

  return {
    id: safeId(),
    title: file.name.replace(/\.mid(i)?$/i, ''),
    artist: firstTrackName || 'Unknown artist',
    format: 'MIDI',
    fileName: file.name,
    size: file.size,
    addedAt: Date.now(),
    durationSeconds: midi.duration,
    trackCount: midi.tracks.length,
    tempoBpm: midi.header.tempos[0]?.bpm,
    favorite: false,
    midiData: playable
  };
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '--:--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}