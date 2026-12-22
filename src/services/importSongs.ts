import { db } from './libraryDb';
import { inspectMidi } from './midiService';
import type { LyricLine, Song } from '../types/music';

export interface ImportResult {
  imported: number;
  skipped: number;
  reasons: string[];
}

function parseLrc(text: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
    const time = mins * 60 + secs + ms / 1000;
    const lyric = match[4].trim();
    if (lyric) lines.push({ time, text: lyric });
  }
  return lines.sort((a, b) => a.time - b.time);
}

export async function importMidiFiles(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<ImportResult> {
  const allFiles = Array.from(files);
  const midiFiles = allFiles.filter(file => /\.mid(i)?$/i.test(file.name));
  const lrcFiles = allFiles.filter(file => /\.lrc$/i.test(file.name));

  // 1. Parse all .lrc files into a map keyed by base filename (lowercase)
  const lrcMap = new Map<string, LyricLine[]>();
  for (const lrc of lrcFiles) {
    try {
      const text = await lrc.text();
      const parsed = parseLrc(text);
      const baseName = lrc.name.replace(/\.lrc$/i, '').toLowerCase();
      if (parsed.length) lrcMap.set(baseName, parsed);
    } catch {
      // ignore bad lrc
    }
  }

  // 2. Auto-attach .lrc to already-existing songs in DB if they were previously imported without lyrics
  for (const [baseName, lyricLines] of lrcMap.entries()) {
    const existing = await db.songs.toArray();
    const match = existing.find(
      s =>
        s.fileName.replace(/\.mid(i)?$/i, '').toLowerCase() === baseName ||
        s.title.toLowerCase() === baseName
    );
    if (match && !match.lyrics?.length) {
      await db.songs.update(match.id, { lyrics: lyricLines });
    }
  }

  let imported = 0;
  let skipped = 0;
  const reasons: string[] = [];

  for (let index = 0; index < midiFiles.length; index++) {
    const file = midiFiles[index];
    try {
      const song: Song = await inspectMidi(file);
      const duplicate = await db.songs
        .where('fileName')
        .equals(song.fileName)
        .first();

      if (duplicate) {
        // If duplicate had no lyrics but we now imported an .lrc, update it
        const baseName = file.name.replace(/\.mid(i)?$/i, '').toLowerCase();
        const matchedLyrics = lrcMap.get(baseName);
        if (matchedLyrics?.length && !duplicate.lyrics?.length) {
          await db.songs.update(duplicate.id, { lyrics: matchedLyrics });
        }
        skipped++;
        reasons.push(`${file.name}: already in library`);
      } else {
        const baseName = file.name.replace(/\.mid(i)?$/i, '').toLowerCase();
        const matchedLyrics = lrcMap.get(baseName);

        if (matchedLyrics?.length) {
          song.lyrics = matchedLyrics;
        }

        await db.songs.add(song);
        imported++;
      }
    } catch (err) {
      skipped++;
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`${file.name}: ${msg}`);
      console.error('MIDI import failed:', file.name, err);
    }
    onProgress?.(index + 1, midiFiles.length);
  }

  return { imported, skipped, reasons };
}