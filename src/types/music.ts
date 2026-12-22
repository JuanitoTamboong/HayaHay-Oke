export type SongFormat = 'MIDI' | 'AUDIO' | 'VIDEO';

export interface LyricLine {
  time: number;
  text: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  format: SongFormat;
  fileName: string;
  size: number;
  addedAt: number;
  durationSeconds?: number;
  trackCount?: number;
  tempoBpm?: number;
  favorite: boolean;
  midiData?: ArrayBuffer;
  /** Auto-imported lyrics saved with this song */
  lyrics?: LyricLine[];
}