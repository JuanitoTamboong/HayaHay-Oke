import { db } from './libraryDb';
import { inspectMidi } from './midiService';
import type { LyricLine, Song } from '../types/music';

export interface ImportResult {
  imported: number;
  skipped: number;
  reasons: string[];
}

<<<<<<< HEAD
function normalizeBase(name: string): string {
  return name
    .replace(/\.(mid|midi|kar|lrc|srt)$/i, '')
    .trim()
    .toLowerCase();
}

function cleanLyricText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/[\/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseLrc(text: string): LyricLine[] {
=======
function parseLrc(text: string): LyricLine[] {
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
  const lines: LyricLine[] = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
    const time = mins * 60 + secs + ms / 1000;
<<<<<<< HEAD
    const lyric = cleanLyricText(match[4]);
=======
    const lyric = match[4].trim();
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
    if (lyric) lines.push({ time, text: lyric });
  }
  return lines.sort((a, b) => a.time - b.time);
}

<<<<<<< HEAD
export function parseSrt(text: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);

  for (const block of blocks) {
    const rows = block.split('\n').map(r => r.trim()).filter(Boolean);
    if (rows.length < 2) continue;

    const timeRow = rows.find(r => /-->/.test(r));
    if (!timeRow) continue;

    const [startRaw] = timeRow.split('-->');
    const m = startRaw.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
    if (!m) continue;

    const hrs = parseInt(m[1], 10);
    const mins = parseInt(m[2], 10);
    const secs = parseInt(m[3], 10);
    const ms = parseInt(m[4].padEnd(3, '0'), 10);
    const time = hrs * 3600 + mins * 60 + secs + ms / 1000;

    const textStartIndex = rows.indexOf(timeRow) + 1;
    const lyric = cleanLyricText(rows.slice(textStartIndex).join(' '));

    if (lyric) lines.push({ time, text: lyric });
  }

  return lines.sort((a, b) => a.time - b.time);
}

=======
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
export async function importMidiFiles(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<ImportResult> {
  const allFiles = Array.from(files);
<<<<<<< HEAD
  const midiFiles = allFiles.filter(file => /\.(mid|midi|kar)$/i.test(file.name));
  const lyricFiles = allFiles.filter(file => /\.(lrc|srt)$/i.test(file.name));

  const lyricMap = new Map<string, LyricLine[]>();
  for (const lyr of lyricFiles) {
    try {
      const text = await lyr.text();
      const parsed = /\.srt$/i.test(lyr.name) ? parseSrt(text) : parseLrc(text);
      const baseName = normalizeBase(lyr.name);
      if (parsed.length) lyricMap.set(baseName, parsed);
    } catch {
      // ignore bad lyric
    }
  }

  // Attach lyrics to existing songs safely
  if (lyricMap.size) {
    try {
      const existing = await db.songs.toArray();
      for (const song of existing) {
        if (!song?.id) continue;
        const baseFromFile = normalizeBase(song.fileName || '');
        const baseFromTitle = normalizeBase(song.title || '');
        const matched = lyricMap.get(baseFromFile) || lyricMap.get(baseFromTitle);
        if (!matched?.length) continue;

        const externalSpan = matched[matched.length - 1].time - matched[0].time;
        const songDur = song.durationSeconds || 0;
        const isTooShort = songDur > 60 && externalSpan > 0 && externalSpan < songDur * 0.6;

        if (song.lyrics?.length && isTooShort) continue;
        try {
          await db.songs.update(song.id, { lyrics: matched });
        } catch (updErr) {
          console.warn('Failed updating lyrics for existing song:', song.fileName, updErr);
        }
      }
    } catch (err) {
      console.warn('Could not scan existing songs for lyric attach:', err);
=======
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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
    }
  }

  let imported = 0;
  let skipped = 0;
  const reasons: string[] = [];
  const total = midiFiles.length || 1;

  for (let index = 0; index < midiFiles.length; index++) {
    const file = midiFiles[index];
    try {
      const song: Song = await inspectMidi(file);
      if (!song.id || typeof song.id !== 'string') {
        throw new Error('Generated song has invalid id');
      }

      let duplicate: Song | undefined;
      try {
        duplicate = await db.songs.where('fileName').equals(song.fileName).first();
      } catch {
        duplicate = undefined;
      }

      const baseName = normalizeBase(file.name);
      const matchedLyrics = lyricMap.get(baseName);

      if (duplicate) {
<<<<<<< HEAD
        const externalSpan = matchedLyrics?.length
          ? matchedLyrics[matchedLyrics.length - 1].time - matchedLyrics[0].time
          : 0;
        const songDur = song.durationSeconds || duplicate.durationSeconds || 0;
        const isTooShort = songDur > 60 && externalSpan > 0 && externalSpan < songDur * 0.6;

        if (matchedLyrics?.length && !isTooShort) {
          await db.songs.update(duplicate.id, { lyrics: matchedLyrics });
        } else if (!duplicate.lyrics?.length && song.lyrics?.length) {
          await db.songs.update(duplicate.id, { lyrics: song.lyrics });
=======
        // If duplicate had no lyrics but we now imported an .lrc, update it
        const baseName = file.name.replace(/\.mid(i)?$/i, '').toLowerCase();
        const matchedLyrics = lrcMap.get(baseName);
        if (matchedLyrics?.length && !duplicate.lyrics?.length) {
          await db.songs.update(duplicate.id, { lyrics: matchedLyrics });
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
        }
        skipped++;
        reasons.push(`${file.name}: already in library`);
      } else {
<<<<<<< HEAD
        if (matchedLyrics?.length) {
          const externalSpan =
            matchedLyrics[matchedLyrics.length - 1].time - matchedLyrics[0].time;
          const songDur = song.durationSeconds || 0;
          const isTooShort = songDur > 60 && externalSpan < songDur * 0.6;
          if (!song.lyrics?.length || !isTooShort) {
            song.lyrics = matchedLyrics;
          }
        }

        // Safe add: fall back to put/update if ConstraintError or DataError occurs
        try {
          await db.songs.add(song);
          imported++;
        } catch (addErr: any) {
          console.warn('add() failed, attempting safe fallback:', addErr);
          if (addErr?.name === 'ConstraintError' || addErr?.name === 'DataError') {
            const existing = await db.songs.where('fileName').equals(song.fileName).first();
            if (existing) {
              await db.songs.update(existing.id, {
                lyrics: song.lyrics || existing.lyrics
              });
              skipped++;
              reasons.push(`${file.name}: updated existing record`);
            } else {
              // Generate fresh id and try put
              const retrySong: Song = { ...song, id: `${song.id}-${Date.now()}` };
              await db.songs.put(retrySong);
              imported++;
            }
          } else {
            throw addErr;
          }
        }
=======
        const baseName = file.name.replace(/\.mid(i)?$/i, '').toLowerCase();
        const matchedLyrics = lrcMap.get(baseName);

        if (matchedLyrics?.length) {
          song.lyrics = matchedLyrics;
        }

        await db.songs.add(song);
        imported++;
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
      }
    } catch (err) {
      skipped++;
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`${file.name}: ${msg}`);
      console.error('MIDI import failed:', file.name, err);
    }
<<<<<<< HEAD
    onProgress?.(index + 1, total);
  }

  if (!midiFiles.length) {
    onProgress?.(1, 1);
=======
    onProgress?.(index + 1, midiFiles.length);
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
  }

  return { imported, skipped, reasons };
}