import { Midi } from '@tonejs/midi';
import type { LyricLine, Song } from '../types/music';

function safeId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // ignore insecure context
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reads raw MIDI meta text/lyric events directly from the binary buffer
 * so original spaces/slashes/line breaks are preserved without loss.
 */
function readRawMidiLyrics(bytes: ArrayBuffer): { ticks: number; text: string }[] {
  const data = new Uint8Array(bytes);
  const len = data.length;
  let pos = 0;

  const readVarLen = (): number => {
    let value = 0;
    let byte = 0;
    do {
      if (pos >= len) return 0;
      byte = data[pos++];
      value = (value << 7) | (byte & 0x7f);
    } while (byte & 0x80);
    return value;
  };

  const readStr = (n: number): string => {
    const slice = data.subarray(pos, pos + n);
    pos += n;
    return new TextDecoder('utf-8', { fatal: false }).decode(slice);
  };

  if (pos + 8 > len || readStr(4) !== 'MThd') return [];
  const headerLen =
    ((data[pos] << 24) | (data[pos + 1] << 16) | (data[pos + 2] << 8) | data[pos + 3]) >>> 0;
  pos += 4 + headerLen;

  const events: { ticks: number; text: string }[] = [];

  while (pos + 8 <= len) {
    const chunkId = readStr(4);
    const chunkLen =
      ((data[pos] << 24) | (data[pos + 1] << 16) | (data[pos + 2] << 8) | data[pos + 3]) >>> 0;
    pos += 4;
    const chunkEnd = Math.min(len, pos + chunkLen);

    if (chunkId === 'MTrk') {
      let ticks = 0;
      let runningStatus = 0;

      while (pos < chunkEnd) {
        const delta = readVarLen();
        ticks += delta;
        if (pos >= chunkEnd) break;

        let status = data[pos];
        if (status & 0x80) {
          pos++;
          if (status < 0xf0) runningStatus = status;
        } else {
          status = runningStatus;
        }

        if (status === 0xff) {
          const type = data[pos++];
          const metaLen = readVarLen();
          if (type === 0x05 || type === 0x01) {
            const text = readStr(metaLen);
            // Preserve exact trailing/leading spaces from MIDI karaoke files!
            if (text.trim()) events.push({ ticks, text });
          } else {
            pos += metaLen;
          }
        } else if (status === 0xf0 || status === 0xf7) {
          const sysexLen = readVarLen();
          pos += sysexLen;
        } else {
          const high = status & 0xf0;
          const dataBytes = high === 0xc0 || high === 0xd0 ? 1 : 2;
          pos += dataBytes;
        }
      }
    } else {
      pos = chunkEnd;
    }
  }

  return events;
}

function extractEmbeddedLyrics(midi: Midi, bytes: ArrayBuffer): LyricLine[] {
  const anyMidi = midi as any;
  const lines: LyricLine[] = [];

  const raw = readRawMidiLyrics(bytes);
  if (raw.length) {
    const headerAny = midi.header as any;
    for (const ev of raw) {
      let time = 0;
      if (typeof headerAny.ticksToSeconds === 'function') {
        try {
          time = headerAny.ticksToSeconds(ev.ticks);
        } catch {
          time = 0;
        }
      }
      if (!time && midi.header.tempos[0]) {
        const bpm = midi.header.tempos[0].bpm || 120;
        const ppq = midi.header.ppq || 480;
        time = (ev.ticks / ppq / bpm) * 60;
      }
      lines.push({ time, text: ev.text });
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  if (Array.isArray(anyMidi.lyrics)) {
    const bpm = midi.header.tempos[0]?.bpm || 120;
    const ppq = midi.header.ppq || 480;
    for (const l of anyMidi.lyrics) {
      if (!l?.text) continue;
      const time =
        typeof l.time === 'number'
          ? l.time
          : typeof l.ticks === 'number'
          ? (l.ticks / ppq / bpm) * 60
          : 0;
      lines.push({ time, text: String(l.text) });
    }
  }

  if (!lines.length) {
    const bpm = midi.header.tempos[0]?.bpm || 120;
    const ppq = midi.header.ppq || 480;
    for (const track of midi.tracks) {
      const rawTrack: any = track;
      const lists = [rawTrack.meta, rawTrack.events, rawTrack.lyrics].filter(Array.isArray);
      for (const list of lists) {
        for (const ev of list) {
          if (!ev?.text) continue;
          const time =
            typeof ev.time === 'number'
              ? ev.time
              : typeof ev.ticks === 'number'
              ? (ev.ticks / ppq / bpm) * 60
              : 0;
          lines.push({ time, text: String(ev.text) });
        }
      }
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

export async function inspectMidi(file: File): Promise<Song> {
  const bytes = await file.arrayBuffer();
  const playable = bytes.slice(0);
  const midi = new Midi(bytes);
  const firstTrackName = midi.tracks.find(t => t.name && t.name.trim())?.name;

  const embeddedLyrics = extractEmbeddedLyrics(midi, bytes);
  const id = safeId();

  return {
    id,
    title: file.name.replace(/\.(mid|midi|kar)$/i, ''),
    artist: firstTrackName || 'Unknown artist',
    format: 'MIDI',
    fileName: file.name,
    size: file.size,
    addedAt: Date.now(),
    durationSeconds: midi.duration,
    trackCount: midi.tracks.length,
    tempoBpm: midi.header.tempos[0]?.bpm,
    favorite: false,
    midiData: playable,
    lyrics: embeddedLyrics.length ? embeddedLyrics : undefined
  };
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}