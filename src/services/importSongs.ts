import { db } from './libraryDb';
import { inspectMidi } from './midiService';
import type { Song } from '../types/music';

export interface ImportResult {
  imported: number;
  skipped: number;
  reasons: string[];
}

export async function importMidiFiles(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<ImportResult> {
  const list = Array.from(files).filter(file => /\.mid(i)?$/i.test(file.name));
  let imported = 0;
  let skipped = 0;
  const reasons: string[] = [];

  for (let index = 0; index < list.length; index++) {
    const file = list[index];
    try {
      const song: Song = await inspectMidi(file);
      const duplicate = await db.songs
        .where('fileName')
        .equals(song.fileName)
        .first();

      if (duplicate) {
        skipped++;
        reasons.push(`${file.name}: already in library`);
      } else {
        await db.songs.add(song);
        imported++;
      }
    } catch (err) {
      skipped++;
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`${file.name}: ${msg}`);
      console.error('MIDI import failed:', file.name, err);
    }
    onProgress?.(index + 1, list.length);
  }

  return { imported, skipped, reasons };
}