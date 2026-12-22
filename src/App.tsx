import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AudioLines, CheckCircle2, Disc3, FolderOpen, Headphones, Home, ListMusic,
  Loader2, Maximize2, Minimize2, Music2, Pause, Play, Plus, Search, Settings,
  SlidersHorizontal, Square, Star, Tv2, Upload, Volume2, VolumeX, WandSparkles, X
} from 'lucide-react';
import JSZip from 'jszip';
import { Midi } from '@tonejs/midi';
import { WorkletSynthesizer, Sequencer } from 'spessasynth_lib';
import { db } from './services/libraryDb';
import { importMidiFiles } from './services/importSongs';
import { checkFluidSynth } from './services/fluidSynth';
import { formatDuration } from './services/midiService';
import type { Song } from './types/music';

type Page = 'Home' | 'My Songs' | 'Karaoke' | 'MIDI Studio' | 'Backgrounds' | 'Settings';

type ImportProgress = {
  stage: 'scanning' | 'importing' | 'saving' | 'done';
  done: number;
  total: number;
};

type BackgroundItem = {
  id: string;
  url: string;
  type: 'image' | 'video';
  name: string;
};

type SoundFontOption = {
  id: string;
  name: string;
  url: string;
  description?: string;
};

type TimedWord = {
  text: string;
  time: number;
  endTime: number;
};

type TimedLine = {
  time: number;
  endTime: number;
  text: string;
  words: TimedWord[];
};

type RawLyricEvent = {
  time: number;
  text: string;
  rawText: string;
};

const nav = [
  { name: 'Home' as Page, icon: Home },
  { name: 'My Songs' as Page, icon: Music2 },
  { name: 'Karaoke' as Page, icon: Tv2 },
  { name: 'MIDI Studio' as Page, icon: SlidersHorizontal },
  { name: 'Backgrounds' as Page, icon: WandSparkles },
  { name: 'Settings' as Page, icon: Settings }
];

const BG_STORAGE_KEY = 'hayahay_bgs_v1';
const BG_SHUFFLE_KEY = 'hayahay_bg_shuffle';
const SF_STORAGE_KEY = 'hayahay_soundfont_v1';
const SF_CUSTOM_URL_KEY = 'hayahay_sf_custom_url_v1';
const SF_CUSTOM_NAME_KEY = 'hayahay_sf_custom_name_v1';
const QUEUE_STORAGE_KEY = 'hayahay_queue_v1';
const VOLUME_STORAGE_KEY = 'hayahay_volume_v1';

const SOUNDFONT_OPTIONS: SoundFontOption[] = [
  {
    id: 'default',
    name: 'Default SoundFont (default.sf2)',
    url: '/soundfonts/default.sf2',
    description: 'Built-in General MIDI SoundFont'
  },
  {
    id: 'fluidr3',
    name: 'FluidR3_GM.sf2',
    url: '/soundfonts/FluidR3_GM.sf2',
    description: 'High quality GM SoundFont'
  },
  {
    id: 'timgm6mb',
    name: 'TimGM6mb.sf2',
    url: '/soundfonts/TimGM6mb.sf2',
    description: 'Lightweight 6MB GM SoundFont'
  },
  {
    id: 'generaluser',
    name: 'GeneralUser GS.sf2',
    url: '/soundfonts/GeneralUserGS.sf2',
    description: 'Balanced GM SoundFont'
  }
];

/* ============================================================
   GENERIC MIDI/KAR LYRICS PARSER
   Uses spacing & slash markers from the MIDI file as the
   primary source of truth — no hardcoded word lists.
   ============================================================ */

function fixPunctuationSpacing(text: string): string {
  return text
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\.\s*/g, '. ')
    .replace(/\s*\?\s*/g, '? ')
    .replace(/\s*!\s*/g, '! ')
    .replace(/\s+([,.\?!])/g, '$1')
    .replace(/([,.\?!])(?=[A-Za-z])/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isVowelChar(c: string) {
  return /[aeiouAEIOU]/.test(c);
}
function isConsonantChar(c: string) {
  return /[bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ]/.test(c);
}

/**
 * Convert raw MIDI/KAR lyric events into words for one line.
 */
function buildWordsFromSyllables(
  syllables: { rawText: string; time: number }[]
): { text: string; time: number }[] {
  if (!syllables.length) return [];

  const hasAnySpaceMarker = syllables.some(s => /^\s|\s$/.test(s.rawText));

  // Case 1: MIDI provides spacing markers => trust them completely
  if (hasAnySpaceMarker) {
    const words: { text: string; time: number }[] = [];
    let current = '';
    let currentStart = 0;

    const flush = () => {
      const cleaned = current.replace(/\s+/g, ' ').trim();
      if (cleaned) words.push({ text: cleaned, time: currentStart });
      current = '';
    };

    for (const s of syllables) {
      const raw = s.rawText;
      const normalized = raw
        .replace(/[\r\n]/g, ' ')
        .replace(/\//g, ' ')
        .replace(/\\|_/g, '');

      const hasLeadingSpace = /^\s/.test(normalized);
      const hasTrailingSpace = /\s$/.test(normalized);
      const trimmed = normalized.trim();
      if (!trimmed) continue;

      const continueHyphen = /-$/.test(trimmed) || /^-/.test(trimmed);

      if (!current) {
        current = trimmed;
        currentStart = s.time;
      } else if (hasLeadingSpace && !continueHyphen) {
        flush();
        current = trimmed;
        currentStart = s.time;
      } else {
        current += trimmed;
      }

      if (hasTrailingSpace && !continueHyphen) {
        flush();
      }
    }
    flush();

    return words.map(w => ({ ...w, text: fixPunctuationSpacing(w.text) }));
  }

  // Case 2: No spacing metadata => safe timing/phonetic fallback
  const prepared = syllables
    .map(s => {
      const trimmed = s.rawText
        .replace(/[\r\n\\/_]+/g, ' ')
        .trim();
      if (!trimmed) return null;
      return {
        text: trimmed,
        time: s.time,
        isFragment: trimmed.length <= 3
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const tokens: { text: string; time: number }[] = [];

  for (let i = 0; i < prepared.length; i++) {
    const cur = prepared[i];
    const next = prepared[i + 1];
    const prev = tokens[tokens.length - 1];

    const gapToNext = next ? next.time - cur.time : 999;
    const gapFromPrev = prev ? cur.time - prev.time : 999;

    if (cur.isFragment && next && gapToNext <= 0.45) {
      tokens.push({ text: `${cur.text}${next.text}`, time: cur.time });
      i++;
      continue;
    }

    if (
      cur.isFragment &&
      prev &&
      gapFromPrev <= 0.45 &&
      (isConsonantChar(prev.text.slice(-1)) || isVowelChar(cur.text.charAt(0)))
    ) {
      prev.text = `${prev.text}${cur.text}`;
      continue;
    }

    tokens.push({ text: cur.text, time: cur.time });
  }

  return tokens.map(t => ({ ...t, text: fixPunctuationSpacing(t.text) }));
}

function assignWordEndTimes(
  tokens: { text: string; time: number }[],
  lineStart: number,
  lineEnd: number
): TimedWord[] {
  const words: TimedWord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const nextTime = tokens[i + 1]?.time;
    const wStart = Math.max(lineStart, cur.time);

    let wEnd: number;
    if (nextTime !== undefined && nextTime > wStart) {
      wEnd = Math.min(lineEnd, nextTime);
    } else {
      const remaining = Math.max(0.2, lineEnd - wStart);
      wEnd = wStart + Math.min(remaining, Math.max(0.45, cur.text.length * 0.12));
    }

    const text = fixPunctuationSpacing(cur.text);
    if (text) {
      words.push({ text, time: wStart, endTime: Math.max(wStart + 0.12, wEnd) });
    }
  }
  return words;
}

function buildTimedLinesFromRaw(
  rawEvents: RawLyricEvent[],
  songDuration = 0
): TimedLine[] {
  const sorted = [...rawEvents]
    .map(ev => ({
      time: Math.max(0, ev.time),
      rawText: ev.rawText ?? ev.text,
      text: (ev.text ?? '').trim()
    }))
    .filter(ev => ev.rawText.replace(/[\r\n\\/_]+/g, '').trim().length > 0)
    .sort((a, b) => a.time - b.time);

  if (!sorted.length) return [];

  const avgLen =
    sorted.reduce((sum, e) => sum + e.text.length, 0) / sorted.length;
  const isSyllableStream = sorted.length > 30 || avgLen <= 6;

  // Syllable stream (MIDI KAR)
  if (isSyllableStream) {
    const groups: { syllables: { rawText: string; time: number }[] }[] = [];
    let current: { rawText: string; time: number }[] = [];

    const pushGroup = () => {
      if (current.length) {
        groups.push({ syllables: current });
        current = [];
      }
    };

    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      const nextTime = sorted[i + 1]?.time;
      const raw = ev.rawText;

      const hasExplicitBreak =
        /[\r\n]/.test(raw) ||
        /\/\s*$/.test(raw) ||
        /\\\s*$/.test(raw);

      current.push({ rawText: raw, time: ev.time });

      const gap = nextTime !== undefined ? nextTime - ev.time : 99;
      const longGap = gap > 1.4;

      if (hasExplicitBreak || longGap || current.length >= 16) {
        pushGroup();
      }
    }
    pushGroup();

    const lines: TimedLine[] = [];
    for (let g = 0; g < groups.length; g++) {
      const syls = groups[g].syllables;
      if (!syls.length) continue;

      const lineStart = syls[0].time;
      const nextGroupStart = groups[g + 1]?.syllables[0]?.time;
      const lastSyl = syls[syls.length - 1];
      const lineEnd =
        nextGroupStart !== undefined && nextGroupStart > lastSyl.time
          ? nextGroupStart
          : Math.max(
              lastSyl.time + 1.2,
              songDuration && songDuration > lastSyl.time ? songDuration : lastSyl.time + 2.5
            );

      const tokens = buildWordsFromSyllables(syls);
      const words = assignWordEndTimes(tokens, lineStart, lineEnd);
      if (!words.length) continue;

      const joined = fixPunctuationSpacing(words.map(w => w.text).join(' '));
      if (!joined) continue;

      lines.push({ time: lineStart, endTime: lineEnd, text: joined, words });
    }
    return lines;
  }

  // Normal line events
  return sorted
    .map((ev, i) => {
      const text = fixPunctuationSpacing(ev.rawText.replace(/[\r\n\\/]+/g, ' '));
      if (!text) return null;
      const nextTime = sorted[i + 1]?.time;
      const endTime =
        nextTime !== undefined && nextTime > ev.time
          ? nextTime
          : Math.max(ev.time + 2.5, songDuration || ev.time + 2.5);

      const rawWords = text.split(/\s+/).filter(Boolean);
      const words: TimedWord[] = [];
      const wChars = rawWords.reduce((s, w) => s + w.length + 1, 0);
      let wCursor = ev.time;
      rawWords.forEach((w, idx) => {
        const wDur =
          idx === rawWords.length - 1
            ? Math.max(0.12, endTime - wCursor)
            : Math.max(0.1, (endTime - ev.time) * ((w.length + 1) / wChars));
        words.push({ text: w, time: wCursor, endTime: wCursor + wDur });
        wCursor += wDur;
      });

      return { time: ev.time, endTime, text, words };
    })
    .filter((x): x is TimedLine => x !== null);
}

export default function App() {
  const [page, setPage] = useState<Page>('Home');
  const [songs, setSongs] = useState<Song[]>([]);
  const [selected, setSelected] = useState<Song | null>(null);
  const [playingSong, setPlayingSong] = useState<Song | null>(null);
  const [query, setQuery] = useState('');
  const [karaokeQuery, setKaraokeQuery] = useState('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [engineStatus, setEngineStatus] = useState('Checking MIDI engine…');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [prevVolume, setPrevVolume] = useState(0.8);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [timedLines, setTimedLines] = useState<TimedLine[]>([]);
  const [syncOffset, setSyncOffset] = useState(0);

  const [countdown, setCountdown] = useState<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const [backgrounds, setBackgrounds] = useState<BackgroundItem[]>([]);
  const [shuffleBg, setShuffleBg] = useState<boolean>(true);
  const [activeBgIndex, setActiveBgIndex] = useState<number>(0);

  const [soundfonts, setSoundfonts] = useState<SoundFontOption[]>(SOUNDFONT_OPTIONS);
  const [selectedSoundfontId, setSelectedSoundfontId] = useState<string>('default');
  const [customSoundfontUrl, setCustomSoundfontUrl] = useState<string | null>(null);
  const [customSoundfontName, setCustomSoundfontName] = useState<string>('');
  const [soundfontError, setSoundfontError] = useState<string | null>(null);

  const [queue, setQueue] = useState<Song[]>([]);
  const [autoNext, setAutoNext] = useState<boolean>(true);
  const [showReservePicker, setShowReservePicker] = useState<boolean>(false);
  const [reserveSearch, setReserveSearch] = useState<string>('');

  const synthRef = useRef<WorkletSynthesizer | null>(null);
  const seqRef = useRef<Sequencer | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const loadedSongIdRef = useRef<string | null>(null);
  const importLockRef = useRef(false);
  const beepCtxRef = useRef<AudioContext | null>(null);
  const loadedSoundfontIdRef = useRef<string | null>(null);
  const songEndedRef = useRef<boolean>(false);
  const volumeRef = useRef<number>(0.8);
  const stageRef = useRef<HTMLDivElement | null>(null);

  function applySynthVolume(v: number) {
    const clamped = Math.min(1, Math.max(0, v));
    // Apply master GainNode (controls actual loudness including boost)
    if (masterGainRef.current) {
      try {
        masterGainRef.current.gain.value = clamped * 1.6;
      } catch {
        // ignore
      }
    }
    // Also send MIDI CC7 + CC11 for compatibility
    const synth = synthRef.current;
    if (synth) {
      const cc = Math.round(clamped * 127);
      try {
        (synth as any).controllerChange?.(7, cc);
        (synth as any).controllerChange?.(11, cc);
        if (typeof (synth as any).setMasterVolume === 'function') {
          (synth as any).setMasterVolume(clamped);
        }
      } catch {
        // ignore
      }
    }
  }

  useEffect(() => {
    volumeRef.current = volume;
    applySynthVolume(volume);
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // ignore
    }
  }, [volume]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  async function refreshSongs() {
    try {
      const all = await db.songs.orderBy('addedAt').reverse().toArray();
      setSongs(all);
    } catch (err) {
      console.warn('Dexie read failed — resetting database:', err);
      try {
        await db.delete();
        await db.open();
        setSongs([]);
      } catch (resetErr) {
        console.error('Failed to reset Dexie database:', resetErr);
        setSongs([]);
      }
    }
  }

  function clearCountdownIntervalOnly() {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }

  function clearCountdown() {
    clearCountdownIntervalOnly();
    setCountdown(null);
  }

  function getBeepContext(): AudioContext | null {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!beepCtxRef.current) {
        beepCtxRef.current = new AudioCtx();
      }
      if (beepCtxRef.current.state === 'suspended') {
        void beepCtxRef.current.resume();
      }
      return beepCtxRef.current;
    } catch {
      return null;
    }
  }

  function playCountdownBeep(count: number) {
    const ctx = getBeepContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const makeTone = (freq: number, offset: number, duration: number, peak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(peak, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    };

    if (count > 0) {
      makeTone(660, 0, 0.16, 0.28);
    } else {
      makeTone(990, 0, 0.14, 0.32);
      makeTone(1320, 0.16, 0.22, 0.34);
    }
  }

  function getActiveSoundfont(): SoundFontOption {
    if (selectedSoundfontId === 'custom' && customSoundfontUrl) {
      return {
        id: 'custom',
        name: customSoundfontName || 'Custom SoundFont',
        url: customSoundfontUrl
      };
    }
    return (
      soundfonts.find(sf => sf.id === selectedSoundfontId) ||
      SOUNDFONT_OPTIONS[0]
    );
  }

  function handleSelectSoundfont(id: string) {
    setSoundfontError(null);
    setSelectedSoundfontId(id);
    loadedSoundfontIdRef.current = null;
    try {
      localStorage.setItem(SF_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }

  function handleUploadSoundfont(file: File | null) {
    if (!file) return;
    if (!/\.sf2$/i.test(file.name)) {
      alert('Please choose a .sf2 SoundFont file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const customOpt: SoundFontOption = {
        id: 'custom',
        name: file.name,
        url: dataUrl,
        description: 'Uploaded custom SoundFont'
      };
      setSoundfonts(prev => [...prev.filter(sf => sf.id !== 'custom'), customOpt]);
      setCustomSoundfontUrl(dataUrl);
      setCustomSoundfontName(file.name);
      try {
        localStorage.setItem(SF_CUSTOM_URL_KEY, dataUrl);
        localStorage.setItem(SF_CUSTOM_NAME_KEY, file.name);
      } catch {
        // ignore quota
      }
      handleSelectSoundfont('custom');
    };
    reader.onerror = () => {
      setSoundfontError('Failed to read the .sf2 file.');
    };
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    void refreshSongs();
    void checkFluidSynth().then(setEngineStatus);

    try {
      const raw = localStorage.getItem(BG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BackgroundItem[];
        if (Array.isArray(parsed)) setBackgrounds(parsed);
      }
      const shuffle = localStorage.getItem(BG_SHUFFLE_KEY);
      if (shuffle !== null) setShuffleBg(shuffle === '1');

      const savedSf = localStorage.getItem(SF_STORAGE_KEY);
      const savedCustomUrl = localStorage.getItem(SF_CUSTOM_URL_KEY);
      const savedCustomName = localStorage.getItem(SF_CUSTOM_NAME_KEY);

      if (savedCustomUrl && savedCustomName) {
        const customOpt: SoundFontOption = {
          id: 'custom',
          name: savedCustomName,
          url: savedCustomUrl,
          description: 'Uploaded custom SoundFont'
        };
        setSoundfonts(prev => [...prev.filter(sf => sf.id !== 'custom'), customOpt]);
        setCustomSoundfontUrl(savedCustomUrl);
        setCustomSoundfontName(savedCustomName);
      }

      if (savedSf && savedSf !== 'custom') {
        setSelectedSoundfontId(savedSf);
      } else if (savedSf === 'custom' && savedCustomUrl) {
        setSelectedSoundfontId('custom');
      } else if (savedSf === 'custom') {
        setSelectedSoundfontId('default');
      }

      const savedQueue = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (savedQueue) {
        const parsedQ = JSON.parse(savedQueue) as Song[];
        if (Array.isArray(parsedQ)) setQueue(parsedQ);
      }

      const savedVol = localStorage.getItem(VOLUME_STORAGE_KEY);
      if (savedVol !== null) {
        const v = Number(savedVol);
        if (!Number.isNaN(v)) {
          const clamped = Math.min(1, Math.max(0, v));
          setVolume(clamped);
          setPrevVolume(clamped || 0.8);
          volumeRef.current = clamped;
        }
      }
    } catch {
      // ignore corrupt storage
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      try {
        seqRef.current?.pause();
        audioCtxRef.current?.close();
        beepCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  useEffect(() => {
    if (page !== 'Karaoke' || !playingSong) return;
    if (!shuffleBg || backgrounds.length <= 1) return;

    const timer = setInterval(() => {
      setActiveBgIndex(prev => (prev + 1) % backgrounds.length);
    }, 12000);

    return () => clearInterval(timer);
  }, [page, playingSong, shuffleBg, backgrounds.length]);

  const filtered = useMemo(() => songs.filter(song =>
    `${song.title} ${song.artist}`.toLowerCase().includes(query.toLowerCase())
  ), [songs, query]);

  const karaokeFiltered = useMemo(() => songs.filter(song =>
    `${song.title} ${song.artist}`.toLowerCase().includes(karaokeQuery.toLowerCase())
  ), [songs, karaokeQuery]);

  const reserveFiltered = useMemo(() => songs.filter(song =>
    `${song.title} ${song.artist}`.toLowerCase().includes(reserveSearch.toLowerCase())
  ), [songs, reserveSearch]);

  async function onImportFiles(rawFiles: File[]) {
    if (!rawFiles.length || importLockRef.current) return;
    importLockRef.current = true;

    try {
      setProgress({ stage: 'scanning', done: 0, total: rawFiles.length });
      await new Promise(r => setTimeout(r, 0));

      const extractedFiles: File[] = [];

      for (let i = 0; i < rawFiles.length; i++) {
        const file = rawFiles[i];
        if (/\.zip$/i.test(file.name)) {
          try {
            const zip = await JSZip.loadAsync(file);
            for (const [name, entry] of Object.entries(zip.files)) {
              if (!entry.dir && /\.(mid|midi|kar|lrc|srt)$/i.test(name)) {
                const blob = await entry.async('blob');
                const base = name.split('/').pop() || name;
                const ext = base.split('.').pop()?.toLowerCase() || '';
                const mime = ext === 'lrc' || ext === 'srt' ? 'text/plain' : 'audio/midi';
                extractedFiles.push(new File([blob], base, { type: mime }));
              }
            }
          } catch {
            // skip bad zip
          }
        } else if (/\.(mid|midi|kar|lrc|srt)$/i.test(file.name)) {
          extractedFiles.push(file);
        }

        if (i % 50 === 0 || i === rawFiles.length - 1) {
          setProgress({ stage: 'scanning', done: i + 1, total: rawFiles.length });
          await new Promise(r => setTimeout(r, 0));
        }
      }

      const midiLike = extractedFiles.filter(f => /\.(mid|midi|kar)$/i.test(f.name));
      const lrcLike = extractedFiles.filter(f => /\.(lrc|srt)$/i.test(f.name));

      if (!midiLike.length && !lrcLike.length) {
        setProgress(null);
        return;
      }

      setProgress({ stage: 'importing', done: 0, total: Math.max(1, midiLike.length) });
      await new Promise(r => setTimeout(r, 0));

      const dt = new DataTransfer();
      for (const f of extractedFiles) dt.items.add(f);

      await importMidiFiles(dt.files, (done, total) =>
        setProgress({ stage: 'importing', done, total })
      );

      setProgress({ stage: 'saving', done: midiLike.length, total: Math.max(1, midiLike.length) });
      await new Promise(r => setTimeout(r, 0));

      await refreshSongs();

      setProgress({ stage: 'done', done: midiLike.length, total: Math.max(1, midiLike.length) });
      setTimeout(() => setProgress(null), 1800);
    } catch (err) {
      console.error('Import pipeline failed:', err);
      setProgress(null);
    } finally {
      importLockRef.current = false;
    }
  }

  async function toggleFavorite(song: Song) {
    if (!song?.id) return;
    try {
      await db.songs.update(song.id, { favorite: !song.favorite });
    } catch (err) {
      console.error('Failed updating favorite:', err);
    }
    await refreshSongs();
  }

  async function removeSong(song: Song) {
    if (!song?.id) return;
    try {
      await db.songs.delete(song.id);
    } catch (err) {
      console.error('Failed deleting song:', err);
    }
    if (selected?.id === song.id) setSelected(null);
    if (playingSong?.id === song.id) {
      stopPlayback();
      setPlayingSong(null);
    }
    await refreshSongs();
  }

  function persistQueue(next: Song[]) {
    setQueue(next);
    try {
      localStorage.setItem(
        QUEUE_STORAGE_KEY,
        JSON.stringify(next.map(s => ({
          id: s.id,
          title: s.title,
          artist: s.artist,
          durationSeconds: s.durationSeconds,
          midiData: s.midiData
        })))
      );
    } catch {
      // ignore quota
    }
  }

  function reserveSong(song: Song) {
    if (!song?.id) return;
    if (playingSong?.id === song.id) return;
    if (queue.some(q => q.id === song.id)) return;
    persistQueue([...queue, song]);
    setShowReservePicker(false);
    setReserveSearch('');
  }

  function removeFromQueue(songId: string) {
    persistQueue(queue.filter(q => q.id !== songId));
  }

  function clearQueue() {
    persistQueue([]);
  }

  async function playReservedNow() {
    const next = queue[0];
    if (!next) return;
    persistQueue(queue.slice(1));
    await startKaraoke(next, true);
  }

  async function startKaraoke(song: Song, autoPlay = true) {
    if (!song.midiData) return;
    setSelected(null);
    stopPlayback();
    clearCountdown();
    loadedSongIdRef.current = null;
    songEndedRef.current = false;
    setPlayingSong(song);
    setPage('Karaoke');
    setCurrentTime(0);
    setPlayerDuration(song.durationSeconds || 0);
    setIsPlaying(false);
    setSyncOffset(0);
    setActiveBgIndex(Math.floor(Math.random() * Math.max(1, backgrounds.length)));

    try {
      const midi = new Midi(song.midiData.slice(0));
      if (midi.duration) setPlayerDuration(midi.duration);

      let rawEvents: RawLyricEvent[] = [];

      if (song.lyrics?.length) {
        rawEvents = song.lyrics.map(l => ({
          time: l.time,
          text: String(l.text),
          rawText: String(l.text)
        }));
      }

      if (!rawEvents.length) {
        const anyMidi = midi as any;
        const headerAny = midi.header as any;

        const ticksToSec = (ticks: number) => {
          if (typeof headerAny.ticksToSeconds === 'function') {
            try {
              return headerAny.ticksToSeconds(ticks);
            } catch {
              // fallback
            }
          }
          const bpm = midi.header.tempos[0]?.bpm || 120;
          const ppq = midi.header.ppq || 480;
          return (ticks / ppq / bpm) * 60;
        };

        if (Array.isArray(anyMidi.lyrics)) {
          for (const l of anyMidi.lyrics) {
            if (!l?.text) continue;
            const time =
              typeof l.time === 'number'
                ? l.time
                : typeof l.ticks === 'number'
                ? ticksToSec(l.ticks)
                : 0;
            rawEvents.push({ time, text: String(l.text), rawText: String(l.text) });
          }
        }

        if (!rawEvents.length) {
          for (const track of midi.tracks) {
            const rawTrack: any = track;
            const lists = [rawTrack.meta, rawTrack.events, rawTrack.lyrics].filter(Array.isArray);
            for (const list of lists) {
              for (const l of list) {
                if (!l?.text) continue;
                const time =
                  typeof l.time === 'number'
                    ? l.time
                    : typeof l.ticks === 'number'
                    ? ticksToSec(l.ticks)
                    : 0;
                rawEvents.push({ time, text: String(l.text), rawText: String(l.text) });
              }
            }
          }
        }
      }

      const built = buildTimedLinesFromRaw(rawEvents, midi.duration);
      setTimedLines(built);

      if (autoPlay) {
        runCountdownAndPlay(song, built);
      }
    } catch {
      setTimedLines([]);
    }
  }

  function runCountdownAndPlay(song: Song, lines: TimedLine[]) {
    const midiData = song.midiData;
    if (!midiData) return;

    clearCountdown();
    getBeepContext();

    const firstLyricTime = lines.length > 0 ? Math.max(0, lines[0].time) : 0;
    const preRoll = 5;
    const startAt = Math.max(0, firstLyricTime - preRoll);
    const countdownSeconds = Math.ceil(firstLyricTime - startAt);
    const effectiveCount = countdownSeconds > 0 ? countdownSeconds : 3;

    let count = effectiveCount;
    setCountdown(count);
    playCountdownBeep(count);

    const beginPlayback = async () => {
      try {
        const { seq } = await ensureSynth();
        const ctx = audioCtxRef.current!;
        if (ctx.state === 'suspended') await ctx.resume();

        seq.pause();
        (seq as any).loadNewSongList([{ binary: midiData.slice(0) }]);
        loadedSongIdRef.current = song.id;

        seq.currentTime = startAt;
        setCurrentTime(startAt);
        applySynthVolume(volumeRef.current);

        seq.play();
        setIsPlaying(true);
        songEndedRef.current = false;

        const tick = () => {
          if (!seqRef.current) return;
          const t = seqRef.current.currentTime;
          setCurrentTime(t >= 0 ? t : 0);
          const maxDur = playerDuration || song.durationSeconds || 0;
          if (maxDur > 0 && t >= maxDur - 0.05) {
            handleSongEnded();
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        console.error(err);
        setSoundfontError(err instanceof Error ? err.message : 'Failed to load SoundFont.');
      }
    };

    countdownTimerRef.current = window.setInterval(() => {
      count -= 1;
      if (count > 0) {
        setCountdown(count);
        playCountdownBeep(count);
      } else {
        setCountdown(0);
        playCountdownBeep(0);
        clearCountdownIntervalOnly();
        window.setTimeout(() => {
          setCountdown(null);
          void beginPlayback();
        }, 650);
      }
    }, 1000);
  }

  async function fetchSoundfontBuffer(activeSf: SoundFontOption): Promise<ArrayBuffer> {
    let sfBuf: ArrayBuffer | null = null;

    if (activeSf.url.startsWith('data:')) {
      const res = await fetch(activeSf.url);
      sfBuf = await res.arrayBuffer();
    } else {
      const sfRes = await fetch(activeSf.url);
      if (sfRes.ok) {
        sfBuf = await sfRes.arrayBuffer();
      } else if (activeSf.id !== 'default') {
        throw new Error(
          `SoundFont "${activeSf.name}" not found at ${activeSf.url}. Place the .sf2 file in public/soundfonts/ or pick another SoundFont.`
        );
      }
    }

    if (!sfBuf || sfBuf.byteLength < 10000) {
      const fallbackRes = await fetch('/soundfonts/default.sf2');
      if (!fallbackRes.ok) {
        throw new Error(`Default SoundFont fetch failed: ${fallbackRes.status}`);
      }
      sfBuf = await fallbackRes.arrayBuffer();
    }

    if (sfBuf.byteLength < 10000) {
      throw new Error(`SoundFont invalid/corrupt (size=${sfBuf.byteLength})`);
    }

    return sfBuf;
  }

  async function ensureSynth() {
    const activeSf = getActiveSoundfont();
    const sfChanged = loadedSoundfontIdRef.current !== activeSf.id;

    if (synthRef.current && seqRef.current && !sfChanged) {
      applySynthVolume(volumeRef.current);
      return { synth: synthRef.current, seq: seqRef.current };
    }

    setIsLoadingAudio(true);
    try {
      if (synthRef.current && sfChanged) {
        const sfBuf = await fetchSoundfontBuffer(activeSf);
        await synthRef.current.soundBankManager.addSoundBank(sfBuf, 'default');
        loadedSoundfontIdRef.current = activeSf.id;
        setSoundfontError(null);
        applySynthVolume(volumeRef.current);
        return { synth: synthRef.current, seq: seqRef.current! };
      }

      if (audioCtxRef.current) {
        try {
          await audioCtxRef.current.close();
        } catch {
          // ignore
        }
      }

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;

      await ctx.audioWorklet.addModule('/spessasynth_processor.min.js');

      const synth = new WorkletSynthesizer(ctx);
      await synth.isReady;

      const sfBuf = await fetchSoundfontBuffer(activeSf);
      await synth.soundBankManager.addSoundBank(sfBuf, 'default');
      loadedSoundfontIdRef.current = activeSf.id;
      setSoundfontError(null);

      // Master gain node gives true soft/loud control
      const masterGain = ctx.createGain();
      masterGain.gain.value = Math.min(1, Math.max(0, volumeRef.current)) * 1.6;
      masterGainRef.current = masterGain;
      masterGain.connect(ctx.destination);

      synth.connect(masterGain);
      synthRef.current = synth;
      applySynthVolume(volumeRef.current);

      const seq = new Sequencer(synth);
      seqRef.current = seq;
      return { synth, seq };
    } finally {
      setIsLoadingAudio(false);
    }
  }

  function handleSongEnded() {
    if (songEndedRef.current) return;
    songEndedRef.current = true;

    stopPlayback();

    if (autoNext && queue.length > 0) {
      const [next, ...rest] = queue;
      persistQueue(rest);
      window.setTimeout(() => {
        void startKaraoke(next, true);
      }, 700);
    }
  }

  async function playPause() {
    if (!playingSong?.midiData) return;
    if (countdown !== null) return;

    if (isPlaying) {
      seqRef.current?.pause();
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    if (loadedSongIdRef.current === null && currentTime === 0) {
      runCountdownAndPlay(playingSong, timedLines);
      return;
    }

    try {
      const { seq } = await ensureSynth();
      const ctx = audioCtxRef.current!;
      if (ctx.state === 'suspended') await ctx.resume();

      if (loadedSongIdRef.current !== playingSong.id) {
        seq.pause();
        (seq as any).loadNewSongList([{ binary: playingSong.midiData.slice(0) }]);
        loadedSongIdRef.current = playingSong.id;
        seq.currentTime = 0;
      } else if (currentTime > 0) {
        seq.currentTime = currentTime;
      }

      applySynthVolume(volumeRef.current);
      seq.play();
      setIsPlaying(true);
      songEndedRef.current = false;

      const tick = () => {
        if (!seqRef.current) return;
        const t = seqRef.current.currentTime;
        setCurrentTime(t >= 0 ? t : 0);
        const maxDur = playerDuration || playingSong.durationSeconds || 0;
        if (maxDur > 0 && t >= maxDur - 0.05) {
          handleSongEnded();
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.error(err);
      setSoundfontError(err instanceof Error ? err.message : 'Failed to load SoundFont.');
    }
  }

  function stopPlayback() {
    clearCountdown();
    try {
      seqRef.current?.pause();
      if (seqRef.current) seqRef.current.currentTime = 0;
    } catch {
      // ignore
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setCurrentTime(0);
    setIsPlaying(false);
  }

  function nudgeVolume(delta: number) {
    setVolume(v => Math.min(1, Math.max(0, +(v + delta).toFixed(2))));
  }

  function toggleMute() {
    if (volume > 0) {
      setPrevVolume(volume);
      setVolume(0);
    } else {
      setVolume(prevVolume > 0 ? prevVolume : 0.8);
    }
  }

  function resetVolume() {
    setVolume(0.8);
    setPrevVolume(0.8);
  }

  async function toggleFullscreen() {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore
    }
  }

  const favoriteCount = songs.filter(song => song.favorite).length;
  const midiCount = songs.filter(song => song.format === 'MIDI').length;
  const isImporting = progress !== null && progress.stage !== 'done';

  const percent = progress && progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0;

  const stageText = (stage: ImportProgress['stage']) => {
    switch (stage) {
      case 'scanning': return 'Waiting & scanning files…';
      case 'importing': return 'Importing MIDI + LRC to storage…';
      case 'saving': return 'Saving library index…';
      case 'done': return 'Import complete — stored locally!';
    }
  };

  const syncTime = currentTime + syncOffset;

  const activeLyricIndex = useMemo(() => {
    if (!timedLines.length) return -1;
    let idx = -1;
    for (let i = 0; i < timedLines.length; i++) {
      if (timedLines[i].time <= syncTime) idx = i;
      else break;
    }
    return idx;
  }, [timedLines, syncTime]);

  const activeLineRows = useMemo(() => {
    if (activeLyricIndex < 0) {
      return {
        row1: [] as (TimedWord & { idx: number })[],
        row2: [] as (TimedWord & { idx: number })[]
      };
    }
    const line = timedLines[activeLyricIndex];
    if (!line?.words?.length) return { row1: [], row2: [] };

    const indexed = line.words.map((w, idx) => ({ ...w, idx }));
    if (indexed.length <= 1) return { row1: indexed, row2: [] };

    const totalChars = indexed.reduce((s, w) => s + w.text.length + 1, 0);
    if (totalChars <= 34) {
      return { row1: indexed, row2: [] as (TimedWord & { idx: number })[] };
    }

    let sum = 0;
    let splitAt = Math.ceil(indexed.length / 2);
    const half = totalChars / 2;
    for (let i = 0; i < indexed.length - 1; i++) {
      sum += indexed[i].text.length + 1;
      if (sum >= half) {
        splitAt = i + 1;
        break;
      }
    }
    splitAt = Math.max(1, Math.min(indexed.length - 1, splitAt));

    return {
      row1: indexed.slice(0, splitAt),
      row2: indexed.slice(splitAt)
    };
  }, [timedLines, activeLyricIndex]);

  function onUploadBackgrounds(files: FileList | null) {
    if (!files?.length) return;
    const readers: Promise<BackgroundItem | null>[] = Array.from(files).map(file => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) return Promise.resolve(null);
      return new Promise<BackgroundItem | null>(resolve => {
        const reader = new FileReader();
        reader.onload = () => {
          resolve({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            url: String(reader.result),
            type: isVideo ? 'video' : 'image',
            name: file.name
          });
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
    });

    void Promise.all(readers).then(results => {
      const valid = results.filter((x): x is BackgroundItem => x !== null);
      if (!valid.length) return;
      setBackgrounds(prev => {
        const next = [...prev, ...valid];
        try {
          localStorage.setItem(BG_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore quota
        }
        return next;
      });
    });
  }

  function removeBackground(id: string) {
    setBackgrounds(prev => {
      const next = prev.filter(b => b.id !== id);
      try {
        localStorage.setItem(BG_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (activeBgIndex >= next.length) setActiveBgIndex(0);
      return next;
    });
  }

  function clearAllBackgrounds() {
    setBackgrounds([]);
    setActiveBgIndex(0);
    localStorage.removeItem(BG_STORAGE_KEY);
  }

  function toggleShuffle() {
    setShuffleBg(prev => {
      const next = !prev;
      localStorage.setItem(BG_SHUFFLE_KEY, next ? '1' : '0');
      return next;
    });
  }

  const currentBg = backgrounds[activeBgIndex] || null;

  const songPercent = Math.min(
    100,
    ((currentTime || 0) / (playerDuration || playingSong?.durationSeconds || 1)) * 100
  );

  const activeLine = activeLyricIndex >= 0 ? timedLines[activeLyricIndex] : null;
  const activeSoundfont = getActiveSoundfont();
  const nextReservedSong = queue[0] || null;

  function renderWordSpan(word: TimedWord & { idx: number }, lineIdx: number) {
    const sung = syncTime >= word.time;
    const active = syncTime >= word.time && syncTime < word.endTime;
    return (
      <span
        key={`${lineIdx}-${word.idx}`}
        className={`tv-word ${sung ? 'tv-word-sung' : 'tv-word-pending'} ${
          active ? 'tv-word-active' : ''
        }`}
      >
        {word.text}
      </span>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand brand-only-logo">
          <div className="brand-mark brand-mark-logo">
            <img src="/images/HayaHay-logo.png" alt="HayaHay OKE" />
          </div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.name}
                className={`nav-item ${page === item.name ? 'active' : ''}`}
                onClick={() => setPage(item.name)}
              >
                <Icon size={18}/><span>{item.name}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="offline-pill"><span/> OFFLINE MODE</div>
          <small>Hayahay Oke · v0.1.0</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">HAYAHAY OKE <span>/</span> {page.toUpperCase()}</div>
          <div className="top-actions">
            <span className="device-label"><Disc3 size={15}/> LOCAL LIBRARY</span>
            <div className="avatar">H</div>
          </div>
        </header>

        <section className="content">
          {page === 'Home' && (
            <>
              <div className="hero">
                <div className="hero-copy">
                  <div className="eyebrow"><span/> YOUR PERSONAL KARAOKE SPACE</div>
                  <h1>Sing your<br/><em>own way.</em></h1>
                  <p>Your songs, your sound, your stage. Enjoy karaoke anywhere — even without internet.</p>
                  <button className="primary-btn" onClick={() => setPage('My Songs')}>
                    <Plus size={17}/> BUILD YOUR LIBRARY
                  </button>
                </div>
                <div className="hero-art">
                  <div className="orb orb-one"/>
                  <div className="orb orb-two"/>
                  <div className="hero-disc"><AudioLines size={76}/></div>
                  <div className="sound-bars">
                    {Array.from({ length: 24 }, (_, i) => (
                      <i key={i} style={{ height: `${18 + Math.abs(Math.sin(i * 0.7)) * 75}%` }}/>
                    ))}
                  </div>
                </div>
              </div>

              <div className="section-heading">
                <div>
                  <h2>Your music space</h2>
                  <p>Everything you need for your next karaoke session.</p>
                </div>
              </div>

              <div className="stats-grid">
                <Stat icon={<Music2/>} label="TOTAL SONGS" value={songs.length.toLocaleString()}/>
                <Stat icon={<Disc3/>} label="MIDI FILES" value={midiCount.toLocaleString()}/>
                <Stat icon={<Star/>} label="FAVORITES" value={favoriteCount.toLocaleString()}/>
                <Stat icon={<Headphones/>} label="PLAYLISTS" value={queue.length.toLocaleString()}/>
              </div>

              <div className="section-heading">
                <div>
                  <h2>Recently imported</h2>
                  <p>Your latest additions to the library.</p>
                </div>
                <button className="text-btn" onClick={() => setPage('My Songs')}>VIEW LIBRARY →</button>
              </div>

              <SongTable
                songs={songs.slice(0, 5)}
                onSelect={setSelected}
                onFavorite={toggleFavorite}
                onRemove={removeSong}
              />
            </>
          )}

          {page === 'My Songs' && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">YOUR LOCAL COLLECTION</div>
                  <h1>My <em>Songs</em></h1>
                  <p>Import MIDI files + matching .LRC lyrics (or ZIP/folder) to organize your offline music collection automatically.</p>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    {isImporting ? <Loader2 size={17} className="spin"/> : <Upload size={17}/>}
                    {isImporting ? ' WAITING…' : ' IMPORT SONGS + LYRICS'}
                    <input
                      type="file"
                      accept=".mid,.midi,.kar,.lrc,.srt,.zip,audio/midi,application/zip"
                      multiple
                      disabled={isImporting}
                      onChange={e => {
                        const files = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        void onImportFiles(files);
                      }}
                    />
                  </label>

                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    <FolderOpen size={17}/> IMPORT FOLDER
                    <input
                      type="file"
                      {...({ webkitdirectory: '' } as any)}
                      multiple
                      disabled={isImporting}
                      onChange={e => {
                        const files = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        void onImportFiles(files);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="import-note">
                <FolderOpen size={18}/>
                <div>
                  <strong>Auto lyrics matching supported</strong>
                  <small>Put a <code>.mid</code> and matching <code>.lrc</code> with the same name in a folder or ZIP. Lyrics attach automatically.</small>
                </div>
              </div>

              <div className="search-row">
                <div className="search-box">
                  <Search size={18}/>
                  <input
                    placeholder="Search songs or artists..."
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                  />
                  <X size={16} onClick={() => setQuery('')}/>
                </div>
                <span>{filtered.length} SONGS</span>
              </div>

              <SongTable
                songs={filtered}
                onSelect={setSelected}
                onFavorite={toggleFavorite}
                onRemove={removeSong}
              />
            </>
          )}

          {page === 'Karaoke' && (
            <div className="karaoke-stage">
              {!playingSong ? (
                <div className="karaoke-picker">
                  <div className="karaoke-picker-head">
                    <div className="empty-icon"><Tv2 size={38}/></div>
                    <div className="eyebrow">YOUR STAGE IS WAITING</div>
                    <h1>Karaoke <em>Player</em></h1>
                    <p>Search for a song or artist below to start singing right away.</p>
                  </div>

                  <div className="search-row">
                    <div className="search-box" style={{ width: '100%', maxWidth: '560px' }}>
                      <Search size={18}/>
                      <input
                        placeholder="Search song title or artist..."
                        value={karaokeQuery}
                        onChange={e => setKaraokeQuery(e.target.value)}
                      />
                      {karaokeQuery && (
                        <X size={16} onClick={() => setKaraokeQuery('')}/>
                      )}
                    </div>
                    <span>{karaokeFiltered.length} SONGS</span>
                  </div>

                  {!songs.length ? (
                    <div className="notice" style={{ maxWidth: '560px', margin: '18px auto' }}>
                      No songs in your library yet.{' '}
                      <button
                        className="text-btn"
                        onClick={() => setPage('My Songs')}
                        style={{ marginLeft: '6px' }}
                      >
                        IMPORT SONGS →
                      </button>
                    </div>
                  ) : !karaokeFiltered.length ? (
                    <div className="empty-library" style={{ maxWidth: '560px', margin: '18px auto' }}>
                      <div className="empty-icon"><ListMusic size={28}/></div>
                      <strong>No songs matched "{karaokeQuery}"</strong>
                      <p>Try a different title or artist name.</p>
                    </div>
                  ) : (
                    <div className="karaoke-song-grid">
                      {karaokeFiltered.map(song => (
                        <div className="karaoke-song-card" key={song.id}>
                          <div className="karaoke-song-cover"><Music2 size={20}/></div>
                          <div className="karaoke-song-meta">
                            <strong>{song.title}</strong>
                            <small>
                              {song.artist} · {formatDuration(song.durationSeconds)}
                              {song.lyrics?.length ? ' · Lyrics' : ''}
                            </small>
                          </div>
                          <button
                            className="primary-btn"
                            onClick={() => void startKaraoke(song, true)}
                          >
                            <Play size={15}/> SING
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  ref={stageRef}
                  className={`karaoke-video-stage ${isFullscreen ? 'karaoke-fullscreen' : ''}`}
                >
                  {currentBg && currentBg.type === 'image' && (
                    <div
                      key={currentBg.id}
                      className="karaoke-bg-media bg-fade-in"
                      style={{ backgroundImage: `url(${currentBg.url})` }}
                    />
                  )}
                  {currentBg && currentBg.type === 'video' && (
                    <video
                      key={currentBg.id}
                      className="karaoke-bg-media-video bg-fade-in"
                      src={currentBg.url}
                      autoPlay
                      loop
                      muted
                      playsInline
                    />
                  )}

                  <div className="karaoke-vignette" />

                  <div className="karaoke-stage-top">
                    <div className="karaoke-title-wrap">
                      <div className="eyebrow">NOW PLAYING</div>
                      <h2>{playingSong.title}</h2>
                      <p>{playingSong.artist}</p>
                    </div>
                    <div className="karaoke-top-right">
                      <div className="karaoke-counter-badge" title="Current line : Total lines">
                        <span className="counter-cur">
                          {timedLines.length > 0 && activeLyricIndex >= 0 ? activeLyricIndex + 1 : 0}
                        </span>
                        <span className="counter-sep"> : </span>
                        <span className="counter-total">{timedLines.length}</span>
                      </div>
                      <button
                        className="karaoke-close-btn"
                        onClick={() => { stopPlayback(); setPlayingSong(null); }}
                        title="Close Karaoke"
                      >
                        <span>CLOSE</span>
                        <X size={13} />
                      </button>
                    </div>
                  </div>

                  {countdown !== null && (
                    <div className="karaoke-countdown-overlay">
                      <div className="karaoke-countdown-number" key={countdown}>
                        {countdown === 0 ? 'GO!' : countdown}
                      </div>
                      <div className="karaoke-countdown-label">
                        {countdown === 0 ? 'STARTING…' : 'GET READY TO SING'}
                      </div>
                    </div>
                  )}

                  <div className="karaoke-lyrics-center">
                    {countdown !== null ? (
                      <div className="karaoke-wait-state">
                        <div className="karaoke-wait-dots">
                          <span/><span/><span/>
                        </div>
                        <div className="karaoke-wait-title">
                          {countdown === 0 ? 'GO!' : `Starting in ${countdown}…`}
                        </div>
                        <div className="karaoke-wait-sub">Get ready to sing</div>
                      </div>
                    ) : activeLine ? (
                      <div className="karaoke-lines-stack">
                        {activeLyricIndex > 0 && (
                          <div className="karaoke-tv-line tv-prev-line">
                            {timedLines[activeLyricIndex - 1].text}
                          </div>
                        )}

                        <div className="karaoke-tv-current-block">
                          <div className="karaoke-tv-line tv-current-line">
                            {activeLineRows.row1.length > 0
                              ? activeLineRows.row1.map(w => renderWordSpan(w, activeLyricIndex))
                              : activeLine.text}
                          </div>
                          {activeLineRows.row2.length > 0 && (
                            <div className="karaoke-tv-line tv-current-line tv-current-line-2">
                              {activeLineRows.row2.map(w => renderWordSpan(w, activeLyricIndex))}
                            </div>
                          )}
                        </div>

                        {activeLyricIndex + 1 < timedLines.length && (
                          <div className="karaoke-tv-line tv-next-line">
                            {timedLines[activeLyricIndex + 1].text}
                          </div>
                        )}
                      </div>
                    ) : timedLines.length === 0 && currentTime === 0 ? (
                      <div className="karaoke-wait-state">
                        <div className="karaoke-wait-dots">
                          <span/><span/><span/>
                        </div>
                        <div className="karaoke-wait-title">Waiting for lyrics…</div>
                        <div className="karaoke-wait-sub">
                          This track is instrumental or has no synced lyrics yet
                        </div>
                      </div>
                    ) : (
                      <div className="karaoke-wait-state">
                        <div className="karaoke-wait-dots">
                          <span/><span/><span/>
                        </div>
                        <div className="karaoke-wait-title">Instrumental break</div>
                        <div className="karaoke-wait-sub">Listen to the melody…</div>
                      </div>
                    )}
                  </div>

                  <div className="karaoke-queue-bar">
                    <div className="queue-next-info">
                      <span className="queue-label">NEXT UP:</span>
                      {nextReservedSong ? (
                        <span className="queue-next-title">
                          {nextReservedSong.title}{' '}
                          <small>· {nextReservedSong.artist} · {formatDuration(nextReservedSong.durationSeconds)}</small>
                        </span>
                      ) : (
                        <span className="queue-empty-text">No reserved song</span>
                      )}
                    </div>
                    <div className="queue-actions">
                      <button
                        className={`karaoke-mini-btn ${autoNext ? 'active' : ''}`}
                        onClick={() => setAutoNext(v => !v)}
                        title="Auto play next reserved song"
                      >
                        AUTO-NEXT {autoNext ? 'ON' : 'OFF'}
                      </button>
                      <button
                        className="karaoke-mini-btn"
                        onClick={() => setShowReservePicker(true)}
                      >
                        <Plus size={13}/> RESERVE
                      </button>
                      {nextReservedSong && (
                        <button
                          className="karaoke-mini-btn"
                          onClick={() => void playReservedNow()}
                        >
                          SKIP NEXT →
                        </button>
                      )}
                      {queue.length > 0 && (
                        <button
                          className="karaoke-mini-btn"
                          onClick={clearQueue}
                        >
                          CLEAR ({queue.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="karaoke-player-bottom">
                    <div className="karaoke-progress-row">
                      <button
                        className="karaoke-play-btn"
                        onClick={playPause}
                        disabled={isLoadingAudio || countdown !== null}
                        title={isPlaying ? 'Pause' : 'Play'}
                      >
                        {isLoadingAudio || countdown !== null ? (
                          <Loader2 size={18} className="spin" />
                        ) : isPlaying ? (
                          <Pause size={18} />
                        ) : (
                          <Play size={18} />
                        )}
                      </button>

                      <button className="karaoke-stop-btn" onClick={stopPlayback} title="Stop">
                        <Square size={14} />
                      </button>

                      <span className="karaoke-time">
                        {formatDuration(currentTime)}
                      </span>

                      <input
                        className="karaoke-seek-bar"
                        type="range"
                        min={0}
                        max={playerDuration || playingSong.durationSeconds || 1}
                        step={0.1}
                        value={Math.min(
                          Math.max(0, currentTime),
                          playerDuration || playingSong.durationSeconds || 1
                        )}
                        onChange={e => {
                          const val = Number(e.target.value);
                          setCurrentTime(val);
                          if (seqRef.current) seqRef.current.currentTime = val;
                        }}
                        style={{
                          background: `linear-gradient(to right, #3b82f6 0%, #3b82f6 ${songPercent}%, rgba(255,255,255,0.28) ${songPercent}%, rgba(255,255,255,0.28) 100%)`
                        }}
                      />

                      <span className="karaoke-time">
                        {formatDuration(playerDuration || playingSong.durationSeconds)}
                      </span>

                      {backgrounds.length > 1 && (
                        <button
                          className={`karaoke-mini-toggle ${shuffleBg ? 'active' : ''}`}
                          onClick={toggleShuffle}
                          title="Toggle background shuffle"
                        >
                          <WandSparkles size={14} />
                        </button>
                      )}

                      <button
                        className={`karaoke-mini-toggle ${isFullscreen ? 'active' : ''}`}
                        onClick={() => void toggleFullscreen()}
                        title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                      >
                        {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                      </button>
                    </div>

                    <div className="karaoke-volume-row">
                      <button
                        className="karaoke-volume-mute"
                        onClick={toggleMute}
                        title={volume === 0 ? 'Unmute' : 'Mute'}
                      >
                        {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                      </button>

                      <button
                        className="karaoke-volume-step"
                        onClick={() => nudgeVolume(-0.1)}
                        title="Volume down"
                      >
                        −
                      </button>

                      <span className="karaoke-volume-label">VOL</span>

                      <input
                        className="karaoke-volume-slider"
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={volume}
                        onChange={e => setVolume(Number(e.target.value))}
                        style={{
                          background: `linear-gradient(to right, #3b82f6 0%, #3b82f6 ${volume * 100}%, rgba(255,255,255,0.28) ${volume * 100}%, rgba(255,255,255,0.28) 100%)`
                        }}
                      />

                      <button
                        className="karaoke-volume-step"
                        onClick={() => nudgeVolume(0.1)}
                        title="Volume up"
                      >
                        +
                      </button>

                      <span className="karaoke-volume-value">{Math.round(volume * 100)}%</span>

                      <button
                        className="karaoke-volume-reset"
                        onClick={resetVolume}
                        title="Reset volume to 80%"
                      >
                        RESET
                      </button>
                    </div>

                    <div className="karaoke-sync-bar">
                      <span>
                        SYNC {syncOffset > 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}
                      </span>
                      <button
                        className="secondary-btn"
                        onClick={() => setSyncOffset(v => +(v - 0.5).toFixed(1))}
                      >
                        -0.5s
                      </button>
                      <button className="secondary-btn" onClick={() => setSyncOffset(0)}>
                        RESET
                      </button>
                      <button
                        className="secondary-btn"
                        onClick={() => setSyncOffset(v => +(v + 0.5).toFixed(1))}
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {page === 'MIDI Studio' && (
            <div className="studio-panel">
              <div className="eyebrow">SOUND DESIGN</div>
              <h1>MIDI <em>Studio</em></h1>
              <p className="muted">{engineStatus}</p>
              <div className="engine-card">
                <div className="engine-icon"><AudioLines/></div>
                <div>
                  <strong>FluidSynth Engine</strong>
                  <small>Native Android synthesis · SoundFont playback · Track controls</small>
                </div>
                <span className="status-tag">BRIDGE PENDING</span>
              </div>
              <div className="control-grid">
                <Control label="TEMPO" value="100%" detail="0.5× – 2.0×"/>
                <Control label="KEY / TRANSPOSE" value="0 semitones" detail="-12 to +12"/>
                <Control label="MASTER VOLUME" value={`${Math.round(volume * 100)}%`} detail="0 – 100%"/>
                <Control label="SOUNDFONT" value={activeSoundfont.name} detail="Selected in Settings"/>
              </div>
              <div className="notice">
                These controls are the planned interface. They become active after the native FluidSynth plugin and a compatible SoundFont are installed.
              </div>
            </div>
          )}

          {page === 'Backgrounds' && (
            <div className="studio-panel">
              <div className="eyebrow">MAKE IT YOUR STAGE</div>
              <h1>Background <em>Studio</em></h1>
              <p className="muted">
                Upload multiple karaoke backgrounds (images or videos). When Shuffle is ON, the Karaoke stage cycles them every 12 seconds with a smooth crossfade.
              </p>

              <div className="bg-upload-actions">
                <label className="primary-btn upload-btn">
                  <Upload size={17}/> UPLOAD BACKGROUNDS (IMAGE / VIDEO)
                  <input
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={e => onUploadBackgrounds(e.target.files)}
                  />
                </label>

                <button
                  className={`secondary-btn ${shuffleBg ? 'active-toggle' : ''}`}
                  onClick={toggleShuffle}
                >
                  <WandSparkles size={14}/> SHUFFLE {shuffleBg ? 'ON' : 'OFF'}
                </button>

                {backgrounds.length > 0 && (
                  <button className="secondary-btn" onClick={clearAllBackgrounds}>
                    CLEAR ALL
                  </button>
                )}
              </div>

              {backgrounds.length > 0 && (
                <div className="bg-grid">
                  {backgrounds.map((bg, idx) => (
                    <div
                      key={bg.id}
                      className={`bg-card ${idx === activeBgIndex ? 'bg-card-active' : ''}`}
                    >
                      {bg.type === 'image' ? (
                        <img src={bg.url} alt={bg.name} className="bg-card-media" />
                      ) : (
                        <video src={bg.url} muted loop autoPlay playsInline className="bg-card-media" />
                      )}
                      <div className="bg-card-footer">
                        <span title={bg.name}>{bg.name}</span>
                        <button
                          className="icon-btn remove-btn"
                          onClick={() => removeBackground(bg.id)}
                          title="Remove background"
                        >
                          <X size={15}/>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {page === 'Settings' && (
            <div className="studio-panel">
              <div className="eyebrow">APPLICATION PREFERENCES</div>
              <h1>System <em>Settings</em></h1>

              <div className="engine-card">
                <div className="engine-icon"><Disc3/></div>
                <div>
                  <strong>Local-first storage</strong>
                  <small>Song index is stored locally in this browser/app installation.</small>
                </div>
                <span className="status-tag good">ENABLED</span>
              </div>

              <div className="settings-section">
                <div className="settings-section-head">
                  <div>
                    <div className="eyebrow">MIDI SYNTHESIZER</div>
                    <h2>SoundFont</h2>
                    <p className="muted">
                      Choose which SoundFont (.sf2) the Karaoke synthesizer uses. You can pick a file from{' '}
                      <code>public/soundfonts/</code> or upload your own.
                    </p>
                  </div>
                </div>

                <div className="sf-grid">
                  {soundfonts.map(sf => {
                    const isSelected = selectedSoundfontId === sf.id;
                    return (
                      <button
                        type="button"
                        key={sf.id}
                        className={`sf-card ${isSelected ? 'sf-card-active' : ''}`}
                        onClick={() => handleSelectSoundfont(sf.id)}
                      >
                        <div className="sf-card-icon"><AudioLines size={18}/></div>
                        <div className="sf-card-info">
                          <strong>{sf.name}</strong>
                          <small>{sf.description || sf.url}</small>
                        </div>
                        {isSelected && (
                          <span className="sf-active-badge">
                            <CheckCircle2 size={13}/> ACTIVE
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="sf-upload-row">
                  <label className="primary-btn upload-btn">
                    <Upload size={17}/> UPLOAD CUSTOM .SF2
                    <input
                      type="file"
                      accept=".sf2,audio/soundfont"
                      onChange={e => {
                        const file = e.target.files?.[0] || null;
                        e.target.value = '';
                        handleUploadSoundfont(file);
                      }}
                    />
                  </label>
                  <span className="muted">
                    Current: <strong>{activeSoundfont.name}</strong>
                  </span>
                </div>

                {soundfontError && (
                  <div
                    className="notice"
                    style={{ borderColor: 'rgba(255, 120, 120, 0.45)', color: '#ffb3b3' }}
                  >
                    {soundfontError}
                  </div>
                )}
              </div>

              <div className="notice">
                Keep original music files backed up. Clearing app data or uninstalling the Android app can remove files stored in its private app directory.
              </div>
            </div>
          )}
        </section>

        <footer className="footer">
          <span>© HAYAHAY OKE</span>
          <span><i/> ALL DATA STAYS ON THIS DEVICE</span>
        </footer>
      </main>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="song-modal" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setSelected(null)}><X/></button>
            <div className="modal-art modal-art-logo">
              <img src="/images/HayaHay-logo.png" alt="HayaHay OKE" />
            </div>
            <div className="eyebrow">SONG DETAILS</div>
            <h2>{selected.title}</h2>
            <p>{selected.artist}</p>
            <div className="detail-list">
              <span>STATUS</span>
              <b style={{ color: '#22c55e', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <CheckCircle2 size={14}/> STORED LOCALLY
              </b>
              <span>LYRICS</span>
              <b>{selected.lyrics?.length ? `${selected.lyrics.length} lines` : 'None'}</b>
              <span>FORMAT</span><b>{selected.format}</b>
              <span>DURATION</span><b>{formatDuration(selected.durationSeconds)}</b>
              <span>MIDI TRACKS</span><b>{selected.trackCount ?? '—'}</b>
              <span>TEMPO</span><b>{selected.tempoBpm ? `${Math.round(selected.tempoBpm)} BPM` : '—'}</b>
              <span>FILE SIZE</span><b>{(selected.size / 1024).toFixed(1)} KB</b>
            </div>
            <div className="modal-actions">
              <button className="primary-btn" onClick={() => void startKaraoke(selected, true)}>
                <Play size={16}/> PLAY IN KARAOKE
              </button>
            </div>
            <div className="notice">
              MIDI file indexed successfully and saved in your local library.
            </div>
          </div>
        </div>
      )}

      {showReservePicker && (
        <div className="modal-backdrop" onClick={() => setShowReservePicker(false)}>
          <div className="reserve-modal" onClick={e => e.stopPropagation()}>
            <div className="reserve-modal-head">
              <div>
                <div className="eyebrow">RESERVED SONG QUEUE</div>
                <h2>Reserve Next Song</h2>
              </div>
              <button className="close-btn" onClick={() => setShowReservePicker(false)}>
                <X size={18}/>
              </button>
            </div>
            <div className="search-box" style={{ width: '100%', marginBottom: '12px' }}>
              <Search size={16}/>
              <input
                placeholder="Search song title or artist..."
                value={reserveSearch}
                onChange={e => setReserveSearch(e.target.value)}
              />
              {reserveSearch && <X size={15} onClick={() => setReserveSearch('')}/>}
            </div>
            <div className="reserve-list">
              {reserveFiltered.length === 0 ? (
                <div className="notice">No songs found.</div>
              ) : (
                reserveFiltered.map(song => {
                  const isQueued = queue.some(q => q.id === song.id);
                  const isCurrent = playingSong?.id === song.id;
                  return (
                    <div className="reserve-row" key={song.id}>
                      <div className="song-cover"><Music2 size={16}/></div>
                      <div className="reserve-row-info">
                        <strong>{song.title}</strong>
                        <small>{song.artist} · {formatDuration(song.durationSeconds)}</small>
                      </div>
                      <button
                        className="primary-btn"
                        disabled={isQueued || isCurrent}
                        onClick={() => reserveSong(song)}
                      >
                        {isCurrent ? 'PLAYING' : isQueued ? 'RESERVED' : '+ RESERVE'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {progress && (
        <div className="import-popup-overlay">
          <div className={`import-popup ${progress.stage === 'done' ? 'done' : ''}`}>
            <div className="import-popup-icon">
              {progress.stage === 'done'
                ? <CheckCircle2 size={34}/>
                : <Loader2 size={34} className="spin"/>}
            </div>
            <strong>{stageText(progress.stage)}</strong>
            <p>{progress.done} of {progress.total} file(s) · {percent}%</p>
            <div className="progress">
              <i style={{ width: `${percent}%` }}/>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

function Control({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="control-card">
      <small>{label}</small>
      <strong>{value}</strong>
      <span>{detail}</span>
    </div>
  );
}

function SongTable({
  songs,
  onSelect,
  onFavorite,
  onRemove
}: {
  songs: Song[];
  onSelect: (song: Song) => void;
  onFavorite: (song: Song) => void;
  onRemove: (song: Song) => void;
}) {
  if (!songs.length) {
    return (
      <div className="empty-library">
        <div className="empty-icon"><ListMusic size={28}/></div>
        <strong>Your song library is empty</strong>
        <p>Import MIDI files to start building your karaoke collection.</p>
      </div>
    );
  }

  return (
    <div className="song-list">
      {songs.map((song, index) => (
        <div className="song-row" key={song.id || index}>
          <span className="song-index">{String(index + 1).padStart(2, '0')}</span>
          <div className="song-cover"><Music2 size={19}/></div>
          <button className="song-info" onClick={() => onSelect(song)}>
            <strong>{song.title}</strong>
            <small>
              {song.artist} · {song.format}
              {song.lyrics?.length ? ' · LRC' : ''}
            </small>
          </button>
          <span className="stored-pill" title="Stored in local library">
            <CheckCircle2 size={13}/> STORED
          </span>
          <span className="song-meta">{formatDuration(song.durationSeconds)}</span>
          <button
            className={`icon-btn ${song.favorite ? 'favorited' : ''}`}
            title="Favorite"
            onClick={() => onFavorite(song)}
          >
            <Star size={17}/>
          </button>
          <button
            className="icon-btn remove-btn"
            title="Remove from library"
            onClick={() => onRemove(song)}
          >
            <X size={17}/>
          </button>
        </div>
      ))}
    </div>
  );
}