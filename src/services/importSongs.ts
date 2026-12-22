import { db } from './libraryDb';
import { inspectMidi } from './midiService';
import type { LyricLine, Song } from '../types/music';

export interface ImportResult {
  imported: number;
  skipped: number;
  reasons: string[];
}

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
  const lines: LyricLine[] = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
    const time = mins * 60 + secs + ms / 1000;
    const lyric = cleanLyricText(match[4]);
    if (lyric) lines.push({ time, text: lyric });
  }
  return lines.sort((a, b) => a.time - b.time);
}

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

export async function importMidiFiles(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<ImportResult> {
  const allFiles = Array.from(files);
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
        const externalSpan = matchedLyrics?.length
          ? matchedLyrics[matchedLyrics.length - 1].time - matchedLyrics[0].time
          : 0;
        const songDur = song.durationSeconds || duplicate.durationSeconds || 0;
        const isTooShort = songDur > 60 && externalSpan > 0 && externalSpan < songDur * 0.6;

        if (matchedLyrics?.length && !isTooShort) {
          await db.songs.update(duplicate.id, { lyrics: matchedLyrics });
        } else if (!duplicate.lyrics?.length && song.lyrics?.length) {
          await db.songs.update(duplicate.id, { lyrics: song.lyrics });
        }
        skipped++;
        reasons.push(`${file.name}: already in library`);
      } else {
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
      }
    } catch (err) {
      skipped++;
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`${file.name}: ${msg}`);
      console.error('MIDI import failed:', file.name, err);
    }
    onProgress?.(index + 1, total);
  }

  if (!midiFiles.length) {
    onProgress?.(1, 1);
  }

  return { imported, skipped, reasons };
}