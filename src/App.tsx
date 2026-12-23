import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AudioLines, CheckCircle2, Disc3, FolderOpen, Headphones, Home, ListMusic,
  Loader2, Maximize2, Minimize2, Music2, Pause, Play, Plus, Search, Settings,
  SlidersHorizontal, Square, Star, Trash2, Tv2, Upload, WandSparkles, X
} from 'lucide-react';
import JSZip from 'jszip';
import { Midi } from '@tonejs/midi';
import { WorkletSynthesizer, Sequencer } from 'spessasynth_lib';
import { db } from './services/libraryDb';
import { importMidiFiles } from './services/importSongs';
import { checkFluidSynth } from './services/fluidSynth';
import { formatDuration } from './services/midiService';
<<<<<<< HEAD
import {
  loadStoredSoundfonts, importSoundfont, deleteSoundfont,
  revokeSoundfontUrls, type SoundFontRecord
} from './services/soundfontService';
import {
  loadFxSettings, saveFxSettings, resetFxSettings, isDefaultFx,
  DEFAULT_FX, buildSpeakerChain, buildMicChain, type AudioFxSettings
} from './services/audioEffects';
import type { Song } from './types/music';

type Page = 'Home' | 'My Songs' | 'Karaoke' | 'MIDI Studio' | 'Backgrounds' | 'Settings';
type ImportProgress = { stage: 'scanning' | 'importing' | 'saving' | 'done'; done: number; total: number; };
type BackgroundItem = { id: string; url: string; type: 'image' | 'video'; name: string; };
type SoundFontOption = { id: string; name: string; url: string; description?: string; };
type TimedWord = { text: string; time: number; endTime: number; };
type TimedLine = { time: number; endTime: number; text: string; words: TimedWord[]; };
type RawLyricEvent = { time: number; text: string; rawText: string; };
type DeleteTarget =
  | { kind: 'builtin'; sf: SoundFontOption }
  | { kind: 'uploaded'; sf: SoundFontRecord };
=======
import type { LyricLine, Song } from './types/music';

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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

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
<<<<<<< HEAD
const SF_STORAGE_KEY = 'hayahay_soundfont_v1';
const DELETED_BUILTIN_SF_KEY = 'hayahay_deleted_builtin_sfs';
const QUEUE_STORAGE_KEY = 'hayahay_queue_v1';

// Platinum soundfont removed (464 MB file not in repo / exceeds GitHub 100MB limit)
const BUILTIN_SOUNDFONTS: SoundFontOption[] = [
  { id: 'default', name: 'Default SoundFont (default.sf2)', url: '/soundfonts/default.sf2', description: 'Built-in General MIDI SoundFont' }
];

function getDeletedBuiltinIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_BUILTIN_SF_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function saveDeletedBuiltinIds(ids: string[]) {
  try { localStorage.setItem(DELETED_BUILTIN_SF_KEY, JSON.stringify(ids)); } catch {}
}

/* ---------- LYRICS PARSER ---------- */
function fixPunctuationSpacing(text: string): string {
  return text.replace(/\s*,\s*/g, ', ').replace(/\s*\.\s*/g, '. ').replace(/\s*\?\s*/g, '? ').replace(/\s*!\s*/g, '! ')
    .replace(/\s+([,.\?!])/g, '$1').replace(/([,.\?!])(?=[A-Za-z])/g, '$1 ').replace(/\s+/g, ' ').trim();
}
function isVowelChar(c: string) { return /[aeiouAEIOU]/.test(c); }
function isConsonantChar(c: string) { return /[bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ]/.test(c); }

function buildWordsFromSyllables(syllables: { rawText: string; time: number }[]): { text: string; time: number }[] {
  if (!syllables.length) return [];
  const hasAnySpaceMarker = syllables.some(s => /^\s|\s$/.test(s.rawText));
  if (hasAnySpaceMarker) {
    const words: { text: string; time: number }[] = [];
    let current = ''; let currentStart = 0;
    const flush = () => { const cleaned = current.replace(/\s+/g, ' ').trim(); if (cleaned) words.push({ text: cleaned, time: currentStart }); current = ''; };
    for (const s of syllables) {
      const raw = s.rawText; const normalized = raw.replace(/[\r\n]/g, ' ').replace(/\//g, ' ').replace(/\\|_/g, '');
      const hasLeadingSpace = /^\s/.test(normalized); const hasTrailingSpace = /\s$/.test(normalized); const trimmed = normalized.trim();
      if (!trimmed) continue;
      const continueHyphen = /-$/.test(trimmed) || /^-/.test(trimmed);
      if (!current) { current = trimmed; currentStart = s.time; }
      else if (hasLeadingSpace && !continueHyphen) { flush(); current = trimmed; currentStart = s.time; }
      else { current += trimmed; }
      if (hasTrailingSpace && !continueHyphen) flush();
    }
    flush();
    return words.map(w => ({ ...w, text: fixPunctuationSpacing(w.text) }));
  }
  const prepared = syllables.map(s => {
    const trimmed = s.rawText.replace(/[\r\n\\/_]+/g, ' ').trim();
    if (!trimmed) return null;
    return { text: trimmed, time: s.time, isFragment: trimmed.length <= 3 };
  }).filter((x): x is NonNullable<typeof x> => x !== null);
  const tokens: { text: string; time: number }[] = [];
  for (let i = 0; i < prepared.length; i++) {
    const cur = prepared[i]; const next = prepared[i + 1]; const prev = tokens[tokens.length - 1];
    const gapToNext = next ? next.time - cur.time : 999; const gapFromPrev = prev ? cur.time - prev.time : 999;
    if (cur.isFragment && next && gapToNext <= 0.45) { tokens.push({ text: `${cur.text}${next.text}`, time: cur.time }); i++; continue; }
    if (cur.isFragment && prev && gapFromPrev <= 0.45 && (isConsonantChar(prev.text.slice(-1)) || isVowelChar(cur.text.charAt(0)))) {
      prev.text = `${prev.text}${cur.text}`; continue;
    }
    tokens.push({ text: cur.text, time: cur.time });
  }
  return tokens.map(t => ({ ...t, text: fixPunctuationSpacing(t.text) }));
}

function assignWordEndTimes(tokens: { text: string; time: number }[], lineStart: number, lineEnd: number): TimedWord[] {
  const words: TimedWord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i]; const nextTime = tokens[i + 1]?.time; const wStart = Math.max(lineStart, cur.time);
    let wEnd: number;
    if (nextTime !== undefined && nextTime > wStart) wEnd = Math.min(lineEnd, nextTime);
    else { const remaining = Math.max(0.2, lineEnd - wStart); wEnd = wStart + Math.min(remaining, Math.max(0.45, cur.text.length * 0.12)); }
    const text = fixPunctuationSpacing(cur.text);
    if (text) words.push({ text, time: wStart, endTime: Math.max(wStart + 0.12, wEnd) });
  }
  return words;
}

function buildTimedLinesFromRaw(rawEvents: RawLyricEvent[], songDuration = 0): TimedLine[] {
  const sorted = [...rawEvents].map(ev => ({ time: Math.max(0, ev.time), rawText: ev.rawText ?? ev.text, text: (ev.text ?? '').trim() }))
    .filter(ev => ev.rawText.replace(/[\r\n\\/_]+/g, '').trim().length > 0).sort((a, b) => a.time - b.time);
  if (!sorted.length) return [];
  const avgLen = sorted.reduce((sum, e) => sum + e.text.length, 0) / sorted.length;
  const isSyllableStream = sorted.length > 30 || avgLen <= 6;
  if (isSyllableStream) {
    const groups: { syllables: { rawText: string; time: number }[] }[] = [];
    let current: { rawText: string; time: number }[] = [];
    const pushGroup = () => { if (current.length) { groups.push({ syllables: current }); current = []; } };
    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i]; const nextTime = sorted[i + 1]?.time; const raw = ev.rawText;
      const hasExplicitBreak = /[\r\n]/.test(raw) || /\/\s*$/.test(raw) || /\\\s*$/.test(raw);
      current.push({ rawText: raw, time: ev.time });
      const gap = nextTime !== undefined ? nextTime - ev.time : 99; const longGap = gap > 1.4;
      if (hasExplicitBreak || longGap || current.length >= 16) pushGroup();
    }
    pushGroup();
    const lines: TimedLine[] = [];
    for (let g = 0; g < groups.length; g++) {
      const syls = groups[g].syllables; if (!syls.length) continue;
      const lineStart = syls[0].time; const nextGroupStart = groups[g + 1]?.syllables[0]?.time; const lastSyl = syls[syls.length - 1];
      const lineEnd = nextGroupStart !== undefined && nextGroupStart > lastSyl.time ? nextGroupStart
        : Math.max(lastSyl.time + 1.2, songDuration && songDuration > lastSyl.time ? songDuration : lastSyl.time + 2.5);
      const tokens = buildWordsFromSyllables(syls); const words = assignWordEndTimes(tokens, lineStart, lineEnd);
      if (!words.length) continue;
      const lowerWords = words.map(w => ({ ...w, text: w.text.toLowerCase() }));
      const joined = fixPunctuationSpacing(lowerWords.map(w => w.text).join(' '));
      if (!joined) continue;
      lines.push({ time: lineStart, endTime: lineEnd, text: joined, words: lowerWords });
    }
    return lines;
  }
  return sorted.map((ev, i) => {
    const text = fixPunctuationSpacing(ev.rawText.replace(/[\r\n\\/]+/g, ' ').toLowerCase());
    if (!text) return null;
    const nextTime = sorted[i + 1]?.time;
    const endTime = nextTime !== undefined && nextTime > ev.time ? nextTime : Math.max(ev.time + 2.5, songDuration || ev.time + 2.5);
    const rawWords = text.split(/\s+/).filter(Boolean); const words: TimedWord[] = [];
    const wChars = rawWords.reduce((s, w) => s + w.length + 1, 0); let wCursor = ev.time;
    rawWords.forEach((w, idx) => {
      const wDur = idx === rawWords.length - 1 ? Math.max(0.12, endTime - wCursor)
        : Math.max(0.1, (endTime - ev.time) * ((w.length + 1) / wChars));
      words.push({ text: w, time: wCursor, endTime: wCursor + wDur }); wCursor += wDur;
    });
    return { time: ev.time, endTime, text, words };
  }).filter((x): x is TimedLine => x !== null);
=======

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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
}

export default function App() {
  const [page, setPage] = useState<Page>('Home');
  const [songs, setSongs] = useState<Song[]>([]);
  const [selected, setSelected] = useState<Song | null>(null);
  const [playingSong, setPlayingSong] = useState<Song | null>(null);
  const [query, setQuery] = useState('');
<<<<<<< HEAD
  const [karaokeQuery, setKaraokeQuery] = useState('');
=======
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [engineStatus, setEngineStatus] = useState('Checking MIDI engine…');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
<<<<<<< HEAD
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [timedLines, setTimedLines] = useState<TimedLine[]>([]);
  const [backgrounds, setBackgrounds] = useState<BackgroundItem[]>([]);
  const [shuffleBg, setShuffleBg] = useState<boolean>(true);
  const [activeBgIndex, setActiveBgIndex] = useState<number>(0);
  const [soundfonts, setSoundfonts] = useState<SoundFontOption[]>(() => {
    const deleted = new Set(getDeletedBuiltinIds());
    return BUILTIN_SOUNDFONTS.filter(sf => !deleted.has(sf.id));
  });
  const [storedSfs, setStoredSfs] = useState<SoundFontRecord[]>([]);
  const [selectedSoundfontId, setSelectedSoundfontId] = useState<string>('default');
  const [soundfontError, setSoundfontError] = useState<string | null>(null);
  const [queue, setQueue] = useState<Song[]>([]);
  const [autoNext, setAutoNext] = useState<boolean>(true);
  const [showReservePicker, setShowReservePicker] = useState<boolean>(false);
  const [reserveSearch, setReserveSearch] = useState<string>('');
  const [showIntroLogo, setShowIntroLogo] = useState(false);
  const [fx, setFx] = useState<AudioFxSettings>(() => loadFxSettings());
  const [micActive, setMicActive] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
=======
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);

  const [backgrounds, setBackgrounds] = useState<BackgroundItem[]>([]);
  const [shuffleBg, setShuffleBg] = useState<boolean>(true);
  const [activeBgIndex, setActiveBgIndex] = useState<number>(0);
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

  const synthRef = useRef<WorkletSynthesizer | null>(null);
  const seqRef = useRef<Sequencer | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const loadedSongIdRef = useRef<string | null>(null);
<<<<<<< HEAD
  const importLockRef = useRef(false);
  const loadedSoundfontIdRef = useRef<string | null>(null);
  const songEndedRef = useRef<boolean>(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const introTimerRef = useRef<number | null>(null);

  const speakerChainRef = useRef<ReturnType<typeof buildSpeakerChain> | null>(null);
  const micChainRef = useRef<ReturnType<typeof buildMicChain> | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const fxRef = useRef<AudioFxSettings>(fx);

  useEffect(() => {
    fxRef.current = fx;
    saveFxSettings(fx);
    speakerChainRef.current?.apply(fx);
    micChainRef.current?.apply(fx);
  }, [fx]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);
=======
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

  async function refreshSongs() {
    try { const all = await db.songs.orderBy('addedAt').reverse().toArray(); setSongs(all); }
    catch (err) {
      console.warn('Dexie read failed — resetting:', err);
      try { await db.delete(); await db.open(); setSongs([]); } catch { setSongs([]); }
    }
  }

  async function refreshSoundfonts() {
    try {
      const list = await loadStoredSoundfonts();
      setStoredSfs(list);
    } catch (err) {
      console.warn('Failed to load soundfonts:', err);
    }
  }

  function getActiveSoundfont(): SoundFontOption {
    const stored = storedSfs.find(sf => sf.id === selectedSoundfontId);
    if (stored) {
      return { id: stored.id, name: stored.name, url: stored.url, description: stored.description };
    }
    const builtin = soundfonts.find(sf => sf.id === selectedSoundfontId);
    if (builtin) return builtin;
    return soundfonts[0] || BUILTIN_SOUNDFONTS[0];
  }

  function handleSelectSoundfont(id: string) {
    setSoundfontError(null);
    setSelectedSoundfontId(id);
    loadedSoundfontIdRef.current = null;
    try { localStorage.setItem(SF_STORAGE_KEY, id); } catch {}
  }

  async function handleUploadSoundfont(file: File | null) {
    if (!file) return;
    try {
      setSoundfontError(null);
      const rec = await importSoundfont(file);
      setStoredSfs(prev => [rec, ...prev]);
      handleSelectSoundfont(rec.id);
    } catch (err) {
      setSoundfontError(err instanceof Error ? err.message : 'Import failed');
    }
  }

  function requestDeleteBuiltinSoundfont(sf: SoundFontOption) {
    if (sf.id === 'default') return;
    setDeleteTarget({ kind: 'builtin', sf });
  }

  function requestDeleteUploadedSoundfont(sf: SoundFontRecord) {
    setDeleteTarget({ kind: 'uploaded', sf });
  }

  async function confirmDeleteSoundfont() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === 'builtin') {
        const sf = deleteTarget.sf;
        const deleted = new Set(getDeletedBuiltinIds());
        deleted.add(sf.id);
        saveDeletedBuiltinIds([...deleted]);
        setSoundfonts(prev => prev.filter(x => x.id !== sf.id));
        if (selectedSoundfontId === sf.id) handleSelectSoundfont('default');
      } else {
        const sf = deleteTarget.sf;
        await deleteSoundfont(sf.id);
        revokeSoundfontUrls([sf]);
        setStoredSfs(prev => prev.filter(x => x.id !== sf.id));
        if (selectedSoundfontId === sf.id) handleSelectSoundfont('default');
      }
      setDeleteTarget(null);
    } catch (err) {
      setSoundfontError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setIsDeleting(false);
    }
  }

  useEffect(() => {
    void refreshSongs();
    void refreshSoundfonts();
    void checkFluidSynth().then(setEngineStatus);
<<<<<<< HEAD
    try {
      const deleted = new Set(getDeletedBuiltinIds());
      const visibleBuiltins = BUILTIN_SOUNDFONTS.filter(sf => !deleted.has(sf.id));
      setSoundfonts(visibleBuiltins);

      const raw = localStorage.getItem(BG_STORAGE_KEY);
      if (raw) { const parsed = JSON.parse(raw) as BackgroundItem[]; if (Array.isArray(parsed)) setBackgrounds(parsed); }
      const shuffle = localStorage.getItem(BG_SHUFFLE_KEY); if (shuffle !== null) setShuffleBg(shuffle === '1');

      const savedSf = localStorage.getItem(SF_STORAGE_KEY);
      if (savedSf && visibleBuiltins.some(sf => sf.id === savedSf)) {
        setSelectedSoundfontId(savedSf);
      } else {
        setSelectedSoundfontId('default');
        try { localStorage.setItem(SF_STORAGE_KEY, 'default'); } catch {}
      }

      const savedQueue = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (savedQueue) { const parsedQ = JSON.parse(savedQueue) as Song[]; if (Array.isArray(parsedQ)) setQueue(parsedQ); }
      localStorage.removeItem('hayahay_sf_custom_url_v1');
      localStorage.removeItem('hayahay_sf_custom_name_v1');
    } catch {}
=======

    try {
      const raw = localStorage.getItem(BG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as BackgroundItem[];
        if (Array.isArray(parsed)) setBackgrounds(parsed);
      }
      const shuffle = localStorage.getItem(BG_SHUFFLE_KEY);
      if (shuffle !== null) setShuffleBg(shuffle === '1');
    } catch {
      // ignore corrupt storage
    }
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (introTimerRef.current) window.clearTimeout(introTimerRef.current);
      try { seqRef.current?.pause(); audioCtxRef.current?.close(); } catch {}
      try {
<<<<<<< HEAD
        micChainRef.current?.setMuted(true);
        micSourceRef.current?.disconnect();
        micStreamRef.current?.getTracks().forEach(t => t.stop());
        micChainRef.current?.dispose();
      } catch {}
=======
        seqRef.current?.pause();
        audioCtxRef.current?.close();
      } catch {
        // ignore
      }
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
    };
  }, []);

  useEffect(() => {
<<<<<<< HEAD
    if (page !== 'Karaoke') return;
    if (!shuffleBg || backgrounds.length <= 1) return;
    const timer = setInterval(() => setActiveBgIndex(prev => (prev + 1) % backgrounds.length), 10000);
    return () => clearInterval(timer);
  }, [page, shuffleBg, backgrounds.length]);
=======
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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

  const filtered = useMemo(() => songs.filter(song => `${song.title} ${song.artist}`.toLowerCase().includes(query.toLowerCase())), [songs, query]);
  const karaokeFiltered = useMemo(() => songs.filter(song => `${song.title} ${song.artist}`.toLowerCase().includes(karaokeQuery.toLowerCase())), [songs, karaokeQuery]);
  const reserveFiltered = useMemo(() => songs.filter(song => `${song.title} ${song.artist}`.toLowerCase().includes(reserveSearch.toLowerCase())), [songs, reserveSearch]);

<<<<<<< HEAD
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
                const blob = await entry.async('blob'); const base = name.split('/').pop() || name;
                const ext = base.split('.').pop()?.toLowerCase() || '';
                const mime = ext === 'lrc' || ext === 'srt' ? 'text/plain' : 'audio/midi';
                extractedFiles.push(new File([blob], base, { type: mime }));
              }
=======
    const rawFiles = Array.from(files);
    setProgress({ stage: 'scanning', done: 0, total: rawFiles.length });

    const extractedFiles: File[] = [];

    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      if (/\.zip$/i.test(file.name)) {
        try {
          const zip = await JSZip.loadAsync(file);
          for (const [name, entry] of Object.entries(zip.files)) {
            if (!entry.dir && /\.(mid|midi|lrc|kar)$/i.test(name)) {
              const blob = await entry.async('blob');
              const base = name.split('/').pop() || name;
              const ext = base.split('.').pop()?.toLowerCase() || '';
              const mime = ext === 'lrc' ? 'text/plain' : 'audio/midi';
              extractedFiles.push(new File([blob], base, { type: mime }));
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
            }
          } catch {}
        } else if (/\.(mid|midi|kar|lrc|srt)$/i.test(file.name)) extractedFiles.push(file);
        if (i % 50 === 0 || i === rawFiles.length - 1) {
          setProgress({ stage: 'scanning', done: i + 1, total: rawFiles.length }); await new Promise(r => setTimeout(r, 0));
        }
<<<<<<< HEAD
      }
      const midiLike = extractedFiles.filter(f => /\.(mid|midi|kar)$/i.test(f.name));
      const lrcLike = extractedFiles.filter(f => /\.(lrc|srt)$/i.test(f.name));
      if (!midiLike.length && !lrcLike.length) { setProgress(null); return; }
      setProgress({ stage: 'importing', done: 0, total: Math.max(1, midiLike.length) }); await new Promise(r => setTimeout(r, 0));
      const dt = new DataTransfer(); for (const f of extractedFiles) dt.items.add(f);
      await importMidiFiles(dt.files, (done, total) => setProgress({ stage: 'importing', done, total }));
      setProgress({ stage: 'saving', done: midiLike.length, total: Math.max(1, midiLike.length) }); await new Promise(r => setTimeout(r, 0));
      await refreshSongs();
      setProgress({ stage: 'done', done: midiLike.length, total: Math.max(1, midiLike.length) });
      setTimeout(() => setProgress(null), 1800);
    } catch (err) { console.error(err); setProgress(null); } finally { importLockRef.current = false; }
=======
      } else if (/\.(mid|midi|lrc|kar)$/i.test(file.name)) {
        extractedFiles.push(file);
      }
      setProgress({ stage: 'scanning', done: i + 1, total: rawFiles.length });
    }

    const midiLike = extractedFiles.filter(f => /\.(mid|midi|kar)$/i.test(f.name));
    if (!midiLike.length) {
      setProgress(null);
      return;
    }

    const dt = new DataTransfer();
    extractedFiles.forEach(f => dt.items.add(f));

    setProgress({ stage: 'importing', done: 0, total: midiLike.length });

    await importMidiFiles(dt.files, (done, total) =>
      setProgress({ stage: 'importing', done, total })
    );

    setProgress({ stage: 'saving', done: midiLike.length, total: midiLike.length });
    await refreshSongs();

    setProgress({ stage: 'done', done: midiLike.length, total: midiLike.length });
    setTimeout(() => setProgress(null), 1800);
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
  }

  async function toggleFavorite(song: Song) {
    if (!song?.id) return;
    try { await db.songs.update(song.id, { favorite: !song.favorite }); } catch {}
    await refreshSongs();
  }

  async function removeSong(song: Song) {
    if (!song?.id) return;
    try { await db.songs.delete(song.id); } catch {}
    if (selected?.id === song.id) setSelected(null);
    if (playingSong?.id === song.id) { stopPlayback(); setPlayingSong(null); }
    await refreshSongs();
  }

<<<<<<< HEAD
  function persistQueue(next: Song[]) {
    setQueue(next);
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(next.map(s => ({
        id: s.id, title: s.title, artist: s.artist, durationSeconds: s.durationSeconds, midiData: s.midiData
      }))));
    } catch {}
  }
  function reserveSong(song: Song) {
    if (!song?.id || playingSong?.id === song.id || queue.some(q => q.id === song.id)) return;
    persistQueue([...queue, song]); setShowReservePicker(false); setReserveSearch('');
  }
  function clearQueue() { persistQueue([]); }
  async function playReservedNow() { const next = queue[0]; if (!next) return; persistQueue(queue.slice(1)); await startKaraoke(next); }

  async function startKaraoke(song: Song) {
    if (!song.midiData) return;
    if (introTimerRef.current) window.clearTimeout(introTimerRef.current);
    setSelected(null); stopPlayback(); loadedSongIdRef.current = null; songEndedRef.current = false;
    setPlayingSong(song); setPage('Karaoke'); setCurrentTime(0); setPlayerDuration(song.durationSeconds || 0); setIsPlaying(false);
    setActiveBgIndex(Math.floor(Math.random() * Math.max(1, backgrounds.length)));
    setShowIntroLogo(true);
=======
  async function startKaraoke(song: Song, autoPlay = true) {
    if (!song.midiData) return;
    setSelected(null);
    stopPlayback();
    loadedSongIdRef.current = null;
    setPlayingSong(song);
    setPage('Karaoke');
    setCurrentTime(0);
    setPlayerDuration(song.durationSeconds || 0);
    setIsPlaying(false);
    setActiveBgIndex(Math.floor(Math.random() * Math.max(1, backgrounds.length)));
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

    try {
      const midi = new Midi(song.midiData.slice(0));
      if (midi.duration) setPlayerDuration(midi.duration);
<<<<<<< HEAD
      let rawEvents: RawLyricEvent[] = [];
      if (song.lyrics?.length) rawEvents = song.lyrics.map(l => ({
        time: l.time,
        text: String(l.text).toLowerCase(),
        rawText: String(l.text).toLowerCase()
      }));
      if (!rawEvents.length) {
        const anyMidi = midi as any; const headerAny = midi.header as any;
        const ticksToSec = (ticks: number) => {
          if (typeof headerAny.ticksToSeconds === 'function') { try { return headerAny.ticksToSeconds(ticks); } catch {} }
          const bpm = midi.header.tempos[0]?.bpm || 120; const ppq = midi.header.ppq || 480;
          return (ticks / ppq / bpm) * 60;
        };
        if (Array.isArray(anyMidi.lyrics)) for (const l of anyMidi.lyrics) {
          if (!l?.text) continue;
          const time = typeof l.time === 'number' ? l.time : typeof l.ticks === 'number' ? ticksToSec(l.ticks) : 0;
          rawEvents.push({ time, text: String(l.text).toLowerCase(), rawText: String(l.text).toLowerCase() });
        }
        if (!rawEvents.length) for (const track of midi.tracks) {
          const rawTrack: any = track;
          const lists = [rawTrack.meta, rawTrack.events, rawTrack.lyrics].filter(Array.isArray);
          for (const list of lists) for (const l of list) {
            if (!l?.text) continue;
            const time = typeof l.time === 'number' ? l.time : typeof l.ticks === 'number' ? ticksToSec(l.ticks) : 0;
            rawEvents.push({ time, text: String(l.text).toLowerCase(), rawText: String(l.text).toLowerCase() });
          }
        }
      }
      const built = buildTimedLinesFromRaw(rawEvents, midi.duration);
      // Drop empty/placeholder lines so the first real line defines the intro cutoff
      const cleaned = built.filter(l => l.text.trim().length > 0 && l.words.length > 0);
      setTimedLines(cleaned);
      introTimerRef.current = window.setTimeout(() => {
        setShowIntroLogo(false);
        void playSongImmediate(song);
      }, 1500);
    } catch { setTimedLines([]); setShowIntroLogo(false); }
  }

  async function playSongImmediate(song: Song) {
    if (!song.midiData) return;
=======

      let loadedLyrics: LyricLine[] = [];

      if (song.lyrics?.length) {
        loadedLyrics = song.lyrics;
      }

      if (!loadedLyrics.length) {
        const parsedLyrics: LyricLine[] = [];
        const bpm = midi.header.tempos[0]?.bpm || 120;
        for (const track of midi.tracks) {
          const rawTrack: any = track;
          if (Array.isArray(rawTrack.lyrics)) {
            for (const l of rawTrack.lyrics) {
              if (l?.text && typeof l.ticks === 'number') {
                parsedLyrics.push({
                  time: l.ticks / midi.header.ppq / bpm * 60,
                  text: String(l.text).trim()
                });
              }
            }
          }
        }
        if (parsedLyrics.length) loadedLyrics = parsedLyrics;
      }

      setLyrics(loadedLyrics);

      if (autoPlay) {
        await playSongDirect(song);
      }
    } catch {
      setLyrics([]);
    }
  }

  async function ensureSynth() {
    if (synthRef.current && seqRef.current) {
      return { synth: synthRef.current, seq: seqRef.current };
    }

    setIsLoadingAudio(true);
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;

      await ctx.audioWorklet.addModule('/spessasynth_processor.min.js');

      const synth = new WorkletSynthesizer(ctx);
      await synth.isReady;

      const sfRes = await fetch('/soundfonts/default.sf2');
      if (sfRes.ok) {
        const sfBuf = await sfRes.arrayBuffer();
        await synth.soundBankManager.addSoundBank(sfBuf, 'default');
      }

      synth.connect(ctx.destination);
      const seq = new Sequencer(synth);

      synthRef.current = synth;
      seqRef.current = seq;
      return { synth, seq };
    } finally {
      setIsLoadingAudio(false);
    }
  }

  async function playSongDirect(song: Song) {
    if (!song.midiData) return;
    try {
      const { seq } = await ensureSynth();
      const ctx = audioCtxRef.current!;
      if (ctx.state === 'suspended') await ctx.resume();

      seq.pause();
      (seq as any).loadNewSongList([{ binary: song.midiData.slice(0) }]);
      loadedSongIdRef.current = song.id;
      seq.currentTime = 0;
      seq.play();
      setIsPlaying(true);

      const tick = () => {
        if (!seqRef.current) return;
        const t = seqRef.current.currentTime;
        setCurrentTime(t >= 0 ? t : 0);
        if (playerDuration > 0 && t >= playerDuration) {
          stopPlayback();
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.error(err);
    }
  }

  async function playPause() {
    if (!playingSong?.midiData) return;

    if (isPlaying) {
      seqRef.current?.pause();
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
    try {
      const { seq } = await ensureSynth();
      const ctx = audioCtxRef.current!;
      if (ctx.state === 'suspended') await ctx.resume();
<<<<<<< HEAD
      seq.pause();
      (seq as any).loadNewSongList([{ binary: song.midiData.slice(0) }]);
      loadedSongIdRef.current = song.id;
      seq.currentTime = 0; setCurrentTime(0);
      seq.play(); setIsPlaying(true); songEndedRef.current = false;

      const tick = () => {
        if (!seqRef.current) return;
        const t = seqRef.current.currentTime; setCurrentTime(t >= 0 ? t : 0);
        const maxDur = playerDuration || song.durationSeconds || 0;
        if (maxDur > 0 && t >= maxDur - 0.05) { handleSongEnded(); return; }
=======

      if (loadedSongIdRef.current !== playingSong.id) {
        seq.pause();
        (seq as any).loadNewSongList([{ binary: playingSong.midiData.slice(0) }]);
        loadedSongIdRef.current = playingSong.id;
        seq.currentTime = 0;
      } else if (currentTime > 0) {
        seq.currentTime = currentTime;
      }

      seq.play();
      setIsPlaying(true);

      const tick = () => {
        if (!seqRef.current) return;
        const t = seqRef.current.currentTime;
        setCurrentTime(t >= 0 ? t : 0);
        if (playerDuration > 0 && t >= playerDuration) {
          stopPlayback();
          return;
        }
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.error(err);
<<<<<<< HEAD
      setSoundfontError(err instanceof Error ? err.message : 'Failed to load SoundFont.');
    }
  }

  async function fetchSoundfontBuffer(activeSf: SoundFontOption): Promise<ArrayBuffer> {
    const tryFetch = async (url: string): Promise<ArrayBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          console.warn(`SF fetch failed: ${url} (${res.status})`);
          return null;
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 10000) {
          console.warn(`SF too small: ${url} (${buf.byteLength} bytes)`);
          return null;
        }
        return buf;
      } catch (e) {
        console.warn(`SF fetch exception: ${url}`, e);
        return null;
      }
    };

    let sfBuf: ArrayBuffer | null = null;
    sfBuf = await tryFetch(activeSf.url);

    if (!sfBuf) {
      console.warn(`SoundFont "${activeSf.name}" failed to load, falling back to default.`);
      sfBuf = await tryFetch('/soundfonts/default.sf2');
=======
    }
  }

  function stopPlayback() {
    try {
      seqRef.current?.pause();
      if (seqRef.current) seqRef.current.currentTime = 0;
    } catch {
      // ignore
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
    }
    if (!sfBuf) throw new Error('No valid SoundFont found. Please upload a .sf2 file in Settings.');
    return sfBuf;
  }

  async function ensureSynth() {
    const activeSf = getActiveSoundfont();
    const sfChanged = loadedSoundfontIdRef.current !== activeSf.id;

    if (synthRef.current && seqRef.current && !sfChanged) {
      return { synth: synthRef.current, seq: seqRef.current };
    }

    setIsLoadingAudio(true);
    try {
      if (synthRef.current && seqRef.current && sfChanged) {
        const sfBuf = await fetchSoundfontBuffer(activeSf);
        await synthRef.current.soundBankManager.addSoundBank(sfBuf, 'default');
        loadedSoundfontIdRef.current = activeSf.id;
        setSoundfontError(null);
        return { synth: synthRef.current, seq: seqRef.current };
      }

      if (audioCtxRef.current) { try { await audioCtxRef.current.close(); } catch {} }
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      await ctx.audioWorklet.addModule('/spessasynth_processor.min.js');
      const synth = new WorkletSynthesizer(ctx);
      await synth.isReady;
      const sfBuf = await fetchSoundfontBuffer(activeSf);
      await synth.soundBankManager.addSoundBank(sfBuf, 'default');
      loadedSoundfontIdRef.current = activeSf.id;
      setSoundfontError(null);

      const speakerChain = buildSpeakerChain(ctx, fxRef.current);
      speakerChainRef.current = speakerChain;
      synth.connect(speakerChain.input);
      synthRef.current = synth;

      const seq = new Sequencer(synth);
      seqRef.current = seq;
      return { synth, seq };
    } finally {
      setIsLoadingAudio(false);
    }
  }

  async function enableMicEcho() {
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) { alert('Start a song first to initialize audio.'); return; }
      if (ctx.state === 'suspended') await ctx.resume();

      if (micChainRef.current && micStreamRef.current) {
        micChainRef.current.setMuted(false);
        micChainRef.current.apply(fxRef.current);
        setMicActive(true);
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false }
      });
      micStreamRef.current = stream;
      const src = ctx.createMediaStreamSource(stream);
      micSourceRef.current = src;

      if (!micChainRef.current) {
        micChainRef.current = buildMicChain(ctx, fxRef.current);
      }
      micChainRef.current.apply(fxRef.current);
      micChainRef.current.setMuted(false);
      src.connect(micChainRef.current.input);
      setMicActive(true);
    } catch (err) {
      console.error(err);
      alert('Hindi ma-access ang microphone. Payagan ang mic permission sa browser.');
    }
  }

  function disableMicEcho() {
    try {
      micChainRef.current?.setMuted(true);
      micSourceRef.current?.disconnect();
      micStreamRef.current?.getTracks().forEach(t => t.stop());
    } catch (err) {
      console.warn('disableMicEcho error:', err);
    }
    micSourceRef.current = null;
    micStreamRef.current = null;
    setMicActive(false);
  }

  function handleSongEnded() {
    if (songEndedRef.current) return; songEndedRef.current = true;
    stopPlayback();
    if (autoNext && queue.length > 0) {
      const [next, ...rest] = queue; persistQueue(rest);
      window.setTimeout(() => { void startKaraoke(next); }, 500);
    } else {
      setPlayingSong(null);
    }
  }

  async function playPause() {
    if (!playingSong?.midiData) return;
    if (isPlaying) {
      seqRef.current?.pause(); setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current); return;
    }
    try {
      const { seq } = await ensureSynth(); const ctx = audioCtxRef.current!;
      if (ctx.state === 'suspended') await ctx.resume();
      if (loadedSongIdRef.current !== playingSong.id) {
        seq.pause(); (seq as any).loadNewSongList([{ binary: playingSong.midiData.slice(0) }]);
        loadedSongIdRef.current = playingSong.id; seq.currentTime = 0;
      } else if (currentTime > 0) seq.currentTime = currentTime;
      seq.play(); setIsPlaying(true); songEndedRef.current = false;
      const tick = () => {
        if (!seqRef.current) return;
        const t = seqRef.current.currentTime; setCurrentTime(t >= 0 ? t : 0);
        const maxDur = playerDuration || playingSong.durationSeconds || 0;
        if (maxDur > 0 && t >= maxDur - 0.05) { handleSongEnded(); return; }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) { console.error(err); setSoundfontError(err instanceof Error ? err.message : 'Failed to load SoundFont.'); }
  }

  function stopPlayback() {
    try { seqRef.current?.pause(); if (seqRef.current) seqRef.current.currentTime = 0; } catch {}
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (introTimerRef.current) { window.clearTimeout(introTimerRef.current); introTimerRef.current = null; }
    setShowIntroLogo(false);
    setCurrentTime(0); setIsPlaying(false);
  }

  async function toggleFullscreen() {
    const el = stageRef.current; if (!el) return;
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await el.requestFullscreen(); } catch {}
  }

  const favoriteCount = songs.filter(song => song.favorite).length;
  const midiCount = songs.filter(song => song.format === 'MIDI').length;
  const isImporting = progress !== null && progress.stage !== 'done';
  const percent = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  const stageText = (stage: ImportProgress['stage']) => {
    switch (stage) {
      case 'scanning': return 'Waiting & scanning files…';
      case 'importing': return 'Importing MIDI + LRC to storage…';
      case 'saving': return 'Saving library index…';
      case 'done': return 'Import complete — stored locally!';
    }
  };

  const activeLyricIndex = useMemo(() => {
<<<<<<< HEAD
    if (!timedLines.length) return -1;
    let idx = -1;
    for (let i = 0; i < timedLines.length; i++) { if (timedLines[i].time <= currentTime) idx = i; else break; }
    return idx;
  }, [timedLines, currentTime]);

  const activeLine = activeLyricIndex >= 0 ? timedLines[activeLyricIndex] : null;
  const nextLine = activeLyricIndex + 1 < timedLines.length ? timedLines[activeLyricIndex + 1] : null;

  // A line is only "singing" inside its own [time, endTime) window
  const isInsideActiveLine = Boolean(
    activeLine &&
    currentTime >= activeLine.time - 0.02 &&
    currentTime < activeLine.endTime - 0.02
  );

  const isBeforeFirstLine = Boolean(
    timedLines.length > 0 && currentTime < (timedLines[0]?.time ?? 0) - 0.02
  );

  const isInterlude = Boolean(
    activeLine &&
    !isInsideActiveLine &&
    nextLine &&
    currentTime < nextLine.time - 0.02
  );

  const countdownTargetLine: TimedLine | null =
    isBeforeFirstLine ? (timedLines[0] || null)
    : isInterlude ? nextLine
    : null;

  const secondsToNextLine = countdownTargetLine ? countdownTargetLine.time - currentTime : Infinity;
  const showCountdown = Boolean(countdownTargetLine && secondsToNextLine > 0 && secondsToNextLine <= 3.05);
  const countdownNumber = showCountdown ? Math.ceil(secondsToNextLine) : 0;

  // Persistent waiting indicator for the whole intro/interlude (outside 3s countdown)
  const showWaitingIndicator =
    Boolean(playingSong) &&
    !showIntroLogo &&
    timedLines.length > 0 &&
    !showCountdown &&
    (isBeforeFirstLine || isInterlude || !activeLine);

  const activeSoundfont = getActiveSoundfont();
  const nextReservedSong = queue[0] || null;
  const currentBg = backgrounds[activeBgIndex] || null;

  const isFxDefault = useMemo(() => isDefaultFx(fx), [fx]);

  function handleResetFx() {
    const defaults = resetFxSettings();
    setFx(defaults);
  }

  function handleResetFxCard<K extends keyof AudioFxSettings>(keys: K[]) {
    setFx(prev => {
      const next = { ...prev };
      for (const k of keys) next[k] = DEFAULT_FX[k];
=======
    if (!lyrics.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time <= currentTime) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime]);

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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
      return next;
    });
  }

<<<<<<< HEAD
  function renderWordSpan(word: TimedWord & { idx: number }, lineIdx: number) {
    const now = currentTime;
    let fill = 0;
    if (now >= word.endTime) fill = 100;
    else if (now > word.time) {
      fill = Math.min(100, ((now - word.time) / Math.max(0.05, word.endTime - word.time)) * 100);
    }
    const isActive = now >= word.time && now < word.endTime;
    return (
      <span
        key={`${lineIdx}-${word.idx}`}
        className={`tv-word ${isActive ? 'tv-word-active' : ''}`}
        data-text={word.text}
        style={{ ['--fill' as any]: `${fill}%` }}
      >
        {word.text}{' '}
      </span>
    );
  }

  const karaokeIdleView = page === 'Karaoke' && !playingSong;
=======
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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand brand-only-logo">
<<<<<<< HEAD
          <div className="brand-mark brand-mark-logo"><img src="/images/HayaHay-logo.png" alt="HayaHay OKE" /></div>
=======
          <div className="brand-mark brand-mark-logo">
            <img src="/images/HayaHay-logo.png" alt="HayaHay OKE" />
          </div>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(item => {
            const Icon = item.icon;
            return (
              <button key={item.name} className={`nav-item ${page === item.name ? 'active' : ''}`} onClick={() => setPage(item.name)}>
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
                  <button className="primary-btn" onClick={() => setPage('My Songs')}><Plus size={17}/> BUILD YOUR LIBRARY</button>
                </div>
                <div className="hero-art">
                  <div className="orb orb-one"/><div className="orb orb-two"/>
                  <div className="hero-disc"><AudioLines size={76}/></div>
                  <div className="sound-bars">
                    {Array.from({ length: 24 }, (_, i) => (<i key={i} style={{ height: `${18 + Math.abs(Math.sin(i * 0.7)) * 75}%` }}/>))}
                  </div>
                </div>
              </div>
              <div className="section-heading">
                <div><h2>Your music space</h2><p>Everything you need for your next karaoke session.</p></div>
              </div>
              <div className="stats-grid">
                <Stat icon={<Music2/>} label="TOTAL SONGS" value={songs.length.toLocaleString()}/>
                <Stat icon={<Disc3/>} label="MIDI FILES" value={midiCount.toLocaleString()}/>
                <Stat icon={<Star/>} label="FAVORITES" value={favoriteCount.toLocaleString()}/>
                <Stat icon={<Headphones/>} label="PLAYLISTS" value={queue.length.toLocaleString()}/>
              </div>
              <div className="section-heading">
                <div><h2>Recently imported</h2><p>Your latest additions to the library.</p></div>
                <button className="text-btn" onClick={() => setPage('My Songs')}>VIEW LIBRARY →</button>
              </div>
              <SongTable songs={songs.slice(0, 5)} onSelect={setSelected} onFavorite={toggleFavorite} onRemove={removeSong} />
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
<<<<<<< HEAD
                    <input type="file" accept=".mid,.midi,.kar,.lrc,.srt,.zip,audio/midi,application/zip" multiple disabled={isImporting}
                      onChange={e => { const files = e.target.files ? Array.from(e.target.files) : []; e.target.value = ''; void onImportFiles(files); }} />
=======
                    <input
                      type="file"
                      accept=".mid,.midi,.kar,.lrc,.zip,audio/midi,application/zip"
                      multiple
                      disabled={isImporting}
                      onChange={e => void onImport(e.target.files)}
                    />
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
                  </label>
                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    <FolderOpen size={17}/> IMPORT FOLDER
<<<<<<< HEAD
                    <input type="file" {...({ webkitdirectory: '' } as any)} multiple disabled={isImporting}
                      onChange={e => { const files = e.target.files ? Array.from(e.target.files) : []; e.target.value = ''; void onImportFiles(files); }} />
=======
                    <input
                      type="file"
                      {...({ webkitdirectory: '' } as any)}
                      multiple
                      disabled={isImporting}
                      onChange={e => void onImport(e.target.files)}
                    />
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
                  </label>
                </div>
              </div>
              <div className="import-note">
                <FolderOpen size={18}/>
<<<<<<< HEAD
                <div><strong>Auto lyrics matching supported</strong>
                  <small>Put a <code>.mid</code> and matching <code>.lrc</code> with the same name in a folder or ZIP. Lyrics attach automatically.</small></div>
=======
                <div>
                  <strong>Auto lyrics matching supported</strong>
                  <small>Put a <code>.mid</code> and matching <code>.lrc</code> with the same name in a folder or ZIP. Lyrics attach automatically.</small>
                </div>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
              </div>
              <div className="search-row">
                <div className="search-box">
                  <Search size={18}/><input placeholder="Search songs or artists..." value={query} onChange={e => setQuery(e.target.value)} /><X size={16} onClick={() => setQuery('')}/>
                </div>
                <span>{filtered.length} SONGS</span>
              </div>
              <SongTable songs={filtered} onSelect={setSelected} onFavorite={toggleFavorite} onRemove={removeSong} />
            </>
          )}

          {page === 'Karaoke' && (
            <div className="karaoke-stage">
<<<<<<< HEAD
              <div ref={stageRef} className={`karaoke-video-stage ${isFullscreen ? 'karaoke-fullscreen' : ''}`}>
                {currentBg && currentBg.type === 'image' && (
                  <div key={currentBg.id} className="karaoke-bg-media bg-fade-in" style={{ backgroundImage: `url(${currentBg.url})` }} />
                )}
                {currentBg && currentBg.type === 'video' && (
                  <video key={currentBg.id} className="karaoke-bg-media-video bg-fade-in" src={currentBg.url} autoPlay loop muted playsInline />
                )}
                <div className="karaoke-vignette" />

                <div className="karaoke-stage-top">
                  {playingSong ? (
                    <div className="karaoke-playing-bar">
                      <Play size={14}/> Playing: {playingSong.title} - {playingSong.artist}
                    </div>
                  ) : (
                    <div className="karaoke-counter-badge" title="Current line : Total lines">
                      <span className="counter-cur">{timedLines.length > 0 && activeLyricIndex >= 0 ? activeLyricIndex + 1 : 0}</span>
                      <span className="counter-sep"> : </span>
                      <span className="counter-total">{timedLines.length || 0}</span>
                    </div>
                  )}
                  <div className="karaoke-top-right">
                    {playingSong && (
                      <div className="karaoke-counter-badge" title="Current line : Total lines">
                        <span className="counter-cur">{timedLines.length > 0 && activeLyricIndex >= 0 ? activeLyricIndex + 1 : 0}</span>
                        <span className="counter-sep"> : </span>
                        <span className="counter-total">{timedLines.length}</span>
                      </div>
                    )}
                    {playingSong && (
                      <button className="karaoke-close-btn" onClick={() => { stopPlayback(); setPlayingSong(null); }} title="Close Karaoke">
                        <span>CLOSE</span><X size={13} />
                      </button>
                    )}
=======
              {!playingSong ? (
                <div className="empty-state large">
                  <div className="empty-icon"><Tv2 size={38}/></div>
                  <div className="eyebrow">YOUR STAGE IS WAITING</div>
                  <h1>Karaoke <em>Player</em></h1>
                  <p>Choose a song from My Songs to automatically start the karaoke stage.</p>
                  <button className="primary-btn" onClick={() => setPage('My Songs')}>BROWSE MY SONGS</button>
                </div>
              ) : (
                <div className="karaoke-video-stage">
                  <div className="karaoke-stage-glow" />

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

                  <div className="karaoke-stage-top">
                    <div>
                      <div className="eyebrow">NOW PLAYING</div>
                      <h2>{playingSong.title}</h2>
                      <p>{playingSong.artist}</p>
                    </div>
                    <button className="text-btn" onClick={() => { stopPlayback(); setPlayingSong(null); }}>
                      CLOSE ✕
                    </button>
                  </div>

                  <div className="karaoke-lyrics-box">
                    {lyrics.length > 0 && activeLyricIndex >= 0 ? (
                      <>
                        {activeLyricIndex > 0 && (
                          <div className="karaoke-line prev">
                            {lyrics[activeLyricIndex - 1].text}
                          </div>
                        )}
                        <div className="karaoke-line current">
                          {lyrics[activeLyricIndex].text}
                        </div>
                        {activeLyricIndex + 1 < lyrics.length && (
                          <div className="karaoke-line next">
                            {lyrics[activeLyricIndex + 1].text}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="karaoke-line current no-lyrics">
                        No lyrics available. Import a matching .lrc file with the song to show lyrics.
                      </div>
                    )}
                  </div>

                  <div className="karaoke-stage-controls">
                    <button className="primary-btn" onClick={playPause} disabled={isLoadingAudio}>
                      {isLoadingAudio
                        ? <Loader2 size={18} className="spin"/>
                        : isPlaying ? <Pause size={18}/> : <Play size={18}/>}
                      {isLoadingAudio ? 'LOADING…' : isPlaying ? 'PAUSE' : 'PLAY'}
                    </button>
                    <button className="secondary-btn" onClick={stopPlayback}>
                      <Square size={16}/> STOP
                    </button>

                    {backgrounds.length > 1 && (
                      <button
                        className={`secondary-btn ${shuffleBg ? 'active-toggle' : ''}`}
                        onClick={toggleShuffle}
                        title="Toggle background shuffle"
                      >
                        <WandSparkles size={14}/> SHUFFLE {shuffleBg ? 'ON' : 'OFF'}
                      </button>
                    )}

                    <div className="karaoke-progress-wrap">
                      <input
                        type="range"
                        min={0}
                        max={playerDuration || playingSong.durationSeconds || 1}
                        step={0.1}
                        value={Math.min(Math.max(0, currentTime), playerDuration || playingSong.durationSeconds || 1)}
                        onChange={e => {
                          const val = Number(e.target.value);
                          setCurrentTime(val);
                          if (seqRef.current) {
                            seqRef.current.currentTime = val;
                          }
                        }}
                      />
                      <span className="karaoke-time">
                        {formatDuration(currentTime)} / {formatDuration(playerDuration || playingSong.durationSeconds)}
                      </span>
                    </div>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
                  </div>
                </div>

                {karaokeIdleView && (
                  <div className="karaoke-idle-overlay">
                    <div className="karaoke-idle-title">Select a Song</div>
                    <div className="karaoke-idle-count">000000</div>
                    <div className="karaoke-idle-picker">
                      <div className="search-box" style={{ width: '100%', maxWidth: '560px', margin: '0 auto 10px' }}>
                        <Search size={16}/>
                        <input placeholder="Search song title or artist..." value={karaokeQuery} onChange={e => setKaraokeQuery(e.target.value)} />
                        {karaokeQuery && <X size={16} onClick={() => setKaraokeQuery('')}/>}
                      </div>
                      {!songs.length ? (
                        <div className="notice">No songs in your library yet. <button className="text-btn" onClick={() => setPage('My Songs')}>IMPORT SONGS →</button></div>
                      ) : (
                        <div className="karaoke-idle-list">
                          {karaokeFiltered.map(song => (
                            <button key={song.id} className="karaoke-idle-item" onClick={() => void startKaraoke(song)}>
                              <span className="karaoke-idle-item-icon"><Music2 size={16}/></span>
                              <span className="karaoke-idle-item-text">
                                <strong>{song.title}</strong>
                                <small>{song.artist} · {formatDuration(song.durationSeconds)}</small>
                              </span>
                              <Play size={14}/>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {playingSong && (
                  <>
                    {showIntroLogo && (
                      <div className="karaoke-intro-logo">
                        <img src="/images/HayaHay-logo.png" alt="HayaHay OKE" />
                      </div>
                    )}

                    {!showIntroLogo && (
                      <>
                        <div className="karaoke-lyrics-center karaoke-tv-classic">
                          {timedLines.length === 0 ? (
                            <div className="karaoke-wait-state">
                              <div className="karaoke-wait-dots"><span/><span/><span/></div>
                              <div className="karaoke-wait-title">Instrumental</div>
                              <div className="karaoke-wait-sub">No synced lyrics for this track</div>
                            </div>
                          ) : showCountdown && countdownTargetLine ? (
                            <div className="karaoke-countdown-wrap">
                              <div className="karaoke-countdown-label">
                                {isBeforeFirstLine ? 'STARTING IN' : 'GET READY!'}
                              </div>
                              <div key={countdownNumber} className="karaoke-countdown-number">
                                {countdownNumber}
                              </div>
                              <div className="karaoke-countdown-next">
                                {countdownTargetLine.text}
                              </div>
                            </div>
                          ) : showWaitingIndicator ? (
                            <div className="karaoke-wait-state karaoke-wait-strong">
                              <div className="karaoke-wait-dots"><span/><span/><span/></div>
                              <div className="karaoke-wait-title">
                                {isBeforeFirstLine ? '♪ INTRO — GET READY TO SING ♪' : '♪ INTERLUDE ♪'}
                              </div>
                              <div className="karaoke-wait-sub">
                                {isBeforeFirstLine
                                  ? 'The first lyrics will start soon…'
                                  : 'Get ready — the next line is coming…'}
                              </div>
                              {countdownTargetLine && (
                                <div className="karaoke-wait-next">
                                  Next: {countdownTargetLine.text}
                                </div>
                              )}
                            </div>
                          ) : isInsideActiveLine && activeLine ? (
                            <div className="karaoke-two-row">
                              <div className="karaoke-tv-row karaoke-tv-row-1">
                                {activeLine.words.length > 0
                                  ? activeLine.words.map((w, i) => renderWordSpan({ ...w, idx: i }, activeLyricIndex))
                                  : activeLine.text}
                              </div>
                              {nextLine && (
                                <div className="karaoke-tv-row karaoke-tv-row-2">{nextLine.text}</div>
                              )}
                            </div>
                          ) : (
                            <div className="karaoke-wait-state karaoke-wait-strong">
                              <div className="karaoke-wait-dots"><span/><span/><span/></div>
                              <div className="karaoke-wait-title">♪ WAITING FOR LYRICS ♪</div>
                              <div className="karaoke-wait-sub">Standby…</div>
                            </div>
                          )}
                        </div>

                        <div className="karaoke-queue-bar">
                          <div className="queue-next-info">
                            <span className="queue-label">NEXT UP:</span>
                            {nextReservedSong ? (
                              <span className="queue-next-title">{nextReservedSong.title} <small>· {nextReservedSong.artist} · {formatDuration(nextReservedSong.durationSeconds)}</small></span>
                            ) : (<span className="queue-empty-text">No reserved song</span>)}
                          </div>
                          <div className="queue-actions">
                            <button className={`karaoke-mini-btn ${autoNext ? 'active' : ''}`} onClick={() => setAutoNext(v => !v)}>AUTO-NEXT {autoNext ? 'ON' : 'OFF'}</button>
                            <button className="karaoke-mini-btn" onClick={() => setShowReservePicker(true)}><Plus size={13}/> RESERVE</button>
                            {nextReservedSong && <button className="karaoke-mini-btn" onClick={() => void playReservedNow()}>SKIP NEXT →</button>}
                            {queue.length > 0 && <button className="karaoke-mini-btn" onClick={clearQueue}>CLEAR ({queue.length})</button>}
                          </div>
                        </div>

                        <div className="karaoke-player-bottom">
                          <div className="karaoke-progress-row">
                            <button className="karaoke-play-btn" onClick={playPause} disabled={isLoadingAudio} title={isPlaying ? 'Pause' : 'Play'}>
                              {isLoadingAudio ? <Loader2 size={18} className="spin" /> : isPlaying ? <Pause size={18} /> : <Play size={18} />}
                            </button>
                            <button className="karaoke-stop-btn" onClick={stopPlayback} title="Stop"><Square size={14} /></button>
                            {backgrounds.length > 1 && (
                              <button className={`karaoke-mini-toggle ${shuffleBg ? 'active' : ''}`} onClick={() => setShuffleBg(v => { localStorage.setItem(BG_SHUFFLE_KEY, !v ? '1' : '0'); return !v; })} title="Toggle background shuffle">
                                <WandSparkles size={14} />
                              </button>
                            )}
                            <button className={`karaoke-mini-toggle ${isFullscreen ? 'active' : ''}`} onClick={() => void toggleFullscreen()} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
                              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}

                {karaokeIdleView && (
                  <div className="karaoke-player-bottom">
                    <div className="karaoke-progress-row">
                      {backgrounds.length > 1 && (
                        <button className={`karaoke-mini-toggle ${shuffleBg ? 'active' : ''}`} onClick={() => setShuffleBg(v => { localStorage.setItem(BG_SHUFFLE_KEY, !v ? '1' : '0'); return !v; })} title="Toggle background shuffle">
                          <WandSparkles size={14} />
                        </button>
                      )}
                      <button className={`karaoke-mini-toggle ${isFullscreen ? 'active' : ''}`} onClick={() => void toggleFullscreen()} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
                        {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {page === 'MIDI Studio' && (
            <div className="studio-panel">
              <div className="eyebrow">SOUND DESIGN</div>
              <h1>MIDI <em>Studio</em></h1>
              <p className="muted">{engineStatus}</p>
              <div className="engine-card">
                <div className="engine-icon"><AudioLines/></div>
                <div><strong>FluidSynth Engine</strong><small>Native Android synthesis · SoundFont playback · Track controls</small></div>
                <span className="status-tag">BRIDGE PENDING</span>
              </div>
              <div className="control-grid">
<<<<<<< HEAD
                <Control label="TEMPO" value={`${fx.tempoPercent}%`} detail="0.5× – 2.0×"/>
                <Control label="KEY / TRANSPOSE" value={`${fx.transposeSemitones} semitones`} detail="-12 to +12"/>
                <Control label="MASTER VOLUME" value={`${Math.round(fx.speakerGain * 100)}%`} detail="System volume"/>
                <Control label="SOUNDFONT" value={activeSoundfont.name} detail="Selected in Settings"/>
=======
                <Control label="TEMPO" value="100%" detail="0.5× – 2.0×"/>
                <Control label="KEY / TRANSPOSE" value="0 semitones" detail="-12 to +12"/>
                <Control label="MASTER VOLUME" value="80%" detail="0 – 100%"/>
                <Control label="SOUNDFONT" value="Loaded" detail="GeneralUser GS (.sf2)"/>
              </div>
              <div className="notice">
                These controls are the planned interface. They become active after the native FluidSynth plugin and a compatible SoundFont are installed.
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
              </div>
              <div className="notice">These controls are the planned interface. They become active after the native FluidSynth plugin and a compatible SoundFont are installed.</div>
            </div>
          )}

          {page === 'Backgrounds' && (
            <div className="studio-panel">
              <div className="eyebrow">MAKE IT YOUR STAGE</div>
              <h1>Background <em>Studio</em></h1>
<<<<<<< HEAD
              <p className="muted">Upload multiple karaoke backgrounds (images or videos). When Shuffle is ON, the Karaoke stage cycles them every 10 seconds with a smooth crossfade.</p>
              <div className="bg-upload-actions">
                <label className="primary-btn upload-btn">
                  <Upload size={17}/> UPLOAD BACKGROUNDS (IMAGE / VIDEO)
                  <input type="file" accept="image/*,video/*" multiple onChange={e => {
                    const files = e.target.files; if (!files?.length) return;
                    const readers = Array.from(files).map(file => {
                      const isVideo = file.type.startsWith('video/'); const isImage = file.type.startsWith('image/');
                      if (!isVideo && !isImage) return Promise.resolve(null);
                      return new Promise<BackgroundItem | null>(resolve => {
                        const reader = new FileReader();
                        reader.onload = () => resolve({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, url: String(reader.result), type: isVideo ? 'video' : 'image', name: file.name });
                        reader.onerror = () => resolve(null); reader.readAsDataURL(file);
                      });
                    });
                    void Promise.all(readers).then(results => {
                      const valid = results.filter((x): x is BackgroundItem => x !== null); if (!valid.length) return;
                      setBackgrounds(prev => { const next = [...prev, ...valid]; try { localStorage.setItem(BG_STORAGE_KEY, JSON.stringify(next)); } catch {} return next; });
                    });
                    e.target.value = '';
                  }} />
                </label>
                <button className={`secondary-btn ${shuffleBg ? 'active-toggle' : ''}`} onClick={() => setShuffleBg(v => { localStorage.setItem(BG_SHUFFLE_KEY, !v ? '1' : '0'); return !v; })}>
                  <WandSparkles size={14}/> SHUFFLE {shuffleBg ? 'ON' : 'OFF'}
                </button>
                {backgrounds.length > 0 && <button className="secondary-btn" onClick={() => { setBackgrounds([]); setActiveBgIndex(0); localStorage.removeItem(BG_STORAGE_KEY); }}>CLEAR ALL</button>}
              </div>
              {backgrounds.length > 0 && (
                <div className="bg-grid">
                  {backgrounds.map((bg, idx) => (
                    <div key={bg.id} className={`bg-card ${idx === activeBgIndex ? 'bg-card-active' : ''}`}>
                      {bg.type === 'image' ? <img src={bg.url} alt={bg.name} className="bg-card-media" /> : <video src={bg.url} muted loop autoPlay playsInline className="bg-card-media" />}
                      <div className="bg-card-footer">
                        <span title={bg.name}>{bg.name}</span>
                        <button className="icon-btn remove-btn" onClick={() => setBackgrounds(prev => { const next = prev.filter(b => b.id !== bg.id); try { localStorage.setItem(BG_STORAGE_KEY, JSON.stringify(next)); } catch {} if (activeBgIndex >= next.length) setActiveBgIndex(0); return next; })} title="Remove background"><X size={15}/></button>
=======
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
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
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
                <div><strong>Local-first storage</strong><small>Song index is stored locally in this browser/app installation.</small></div>
                <span className="status-tag good">ENABLED</span>
              </div>

              <div className="settings-section">
                <div className="settings-section-head">
                  <div>
                    <div className="eyebrow">MIDI SYNTHESIZER</div>
                    <h2>SoundFont</h2>
                    <p className="muted">Choose which SoundFont (.sf2) the Karaoke synthesizer uses. Built-in options from <code>public/soundfonts/</code> are listed below, and uploaded .sf2 files are stored in IndexedDB (no 5MB limit).</p>
                  </div>
                </div>

                <div className="sf-grid">
                  {soundfonts.map(sf => {
                    const isSelected = selectedSoundfontId === sf.id;
                    const canDelete = sf.id !== 'default';
                    return (
                      <div key={sf.id} className={`sf-card ${isSelected ? 'sf-card-active' : ''}`}>
                        <button
                          type="button"
                          className="sf-card-main"
                          onClick={() => handleSelectSoundfont(sf.id)}
                        >
                          <div className="sf-card-icon"><AudioLines size={18}/></div>
                          <div className="sf-card-info">
                            <strong>{sf.name}</strong>
                            <small>{sf.description || sf.url}</small>
                          </div>
                        </button>
                        {isSelected && <span className="sf-active-badge"><CheckCircle2 size={13}/> ACTIVE</span>}
                        {canDelete && (
                          <button
                            type="button"
                            className="sf-delete-btn"
                            title="Remove from list"
                            onClick={() => requestDeleteBuiltinSoundfont(sf)}
                          >
                            <X size={15}/>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {storedSfs.length > 0 && (
                  <>
                    <div className="eyebrow" style={{ marginTop: '18px' }}>UPLOADED SOUNDFONTS</div>
                    <div className="sf-grid">
                      {storedSfs.map(sf => {
                        const isSelected = selectedSoundfontId === sf.id;
                        return (
                          <div key={sf.id} className={`sf-card ${isSelected ? 'sf-card-active' : ''}`}>
                            <button
                              type="button"
                              className="sf-card-main"
                              onClick={() => handleSelectSoundfont(sf.id)}
                            >
                              <div className="sf-card-icon"><AudioLines size={18}/></div>
                              <div className="sf-card-info">
                                <strong>{sf.name}</strong>
                                <small>{sf.description || `${(sf.size / 1024 / 1024).toFixed(2)} MB`}</small>
                              </div>
                            </button>
                            {isSelected && <span className="sf-active-badge"><CheckCircle2 size={13}/> ACTIVE</span>}
                            <button
                              type="button"
                              className="sf-delete-btn"
                              onClick={() => requestDeleteUploadedSoundfont(sf)}
                              title="Delete soundfont"
                            >
                              <X size={15}/>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="sf-upload-row">
                  <label className="primary-btn upload-btn">
                    <Upload size={17}/> UPLOAD CUSTOM .SF2
                    <input type="file" accept=".sf2,audio/soundfont" onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; void handleUploadSoundfont(file); }} />
                  </label>
                  <span className="muted">Current: <strong>{activeSoundfont.name}</strong></span>
                </div>
                {soundfontError && <div className="notice" style={{ borderColor: 'rgba(255, 120, 120, 0.45)', color: '#ffb3b3' }}>{soundfontError}</div>}
              </div>

              <div className="settings-section">
                <div className="settings-section-head fx-head">
                  <div>
                    <div className="eyebrow">LIVE AUDIO PROCESSING</div>
                    <h2>Mic Echo &amp; Sound Tuning</h2>
                    <p className="muted">Ayusin ang echo ng mic, clarity ng boses, at tono ng speaker para hindi maghalo-halo ang tunog.</p>
                  </div>
                  <div className="fx-head-actions">
                    <span className={`fx-status-pill ${isFxDefault ? 'default' : 'custom'}`}>
                      {isFxDefault ? 'DEFAULT' : 'CUSTOM'}
                    </span>
                    <button className="secondary-btn" onClick={handleResetFx} disabled={isFxDefault} title="Ibalik sa default ang lahat ng audio settings">
                      RESET ALL
                    </button>
                  </div>
                </div>

                <div className="fx-grid">
                  <div className="fx-card">
                    <div className="fx-card-head">
                      <h3>Mic Echo (Karaoke)</h3>
                      <button className="fx-reset-link" onClick={() => handleResetFxCard(['micEchoEnabled','micEchoDelayMs','micEchoFeedback','micEchoWet','micPresence','micGain'])} title="Reset Mic Echo settings">RESET</button>
                    </div>
                    <div className="fx-actions">
                      <button className="primary-btn" onClick={() => void enableMicEcho()}>{micActive ? 'MIC ACTIVE' : 'ENABLE MIC'}</button>
                      <button className="secondary-btn" onClick={disableMicEcho} disabled={!micActive}>DISABLE MIC</button>
                      <span className={`mic-status-dot ${micActive ? 'on' : 'off'}`}>{micActive ? '● LIVE' : '○ OFF'}</span>
                    </div>

                    <label className="fx-row"><span>Echo ON</span><input type="checkbox" checked={fx.micEchoEnabled} onChange={e => setFx({ ...fx, micEchoEnabled: e.target.checked })} /></label>
                    <label className="fx-row"><span>Echo Delay <b>{fx.micEchoDelayMs} ms</b></span><input type="range" min={60} max={350} value={fx.micEchoDelayMs} onChange={e => setFx({ ...fx, micEchoDelayMs: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Echo Feedback <b>{fx.micEchoFeedback.toFixed(2)}</b></span><input type="range" min={0} max={0.7} step={0.01} value={fx.micEchoFeedback} onChange={e => setFx({ ...fx, micEchoFeedback: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Echo Wet <b>{fx.micEchoWet.toFixed(2)}</b></span><input type="range" min={0} max={1} step={0.01} value={fx.micEchoWet} onChange={e => setFx({ ...fx, micEchoWet: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Voice Presence <b>{fx.micPresence} dB</b></span><input type="range" min={-6} max={9} value={fx.micPresence} onChange={e => setFx({ ...fx, micPresence: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Mic Gain <b>{fx.micGain.toFixed(2)}</b></span><input type="range" min={0} max={2} step={0.01} value={fx.micGain} onChange={e => setFx({ ...fx, micGain: Number(e.target.value) })} /></label>
                  </div>

                  <div className="fx-card">
                    <div className="fx-card-head">
                      <h3>Speaker / Master Sound</h3>
                      <button className="fx-reset-link" onClick={() => handleResetFxCard(['speakerBass','speakerMid','speakerTreble','speakerGain','compressorEnabled'])} title="Reset Speaker settings">RESET</button>
                    </div>
                    <label className="fx-row"><span>Bass <b>{fx.speakerBass} dB</b></span><input type="range" min={-12} max={12} value={fx.speakerBass} onChange={e => setFx({ ...fx, speakerBass: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Mid <b>{fx.speakerMid} dB</b></span><input type="range" min={-12} max={12} value={fx.speakerMid} onChange={e => setFx({ ...fx, speakerMid: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Treble <b>{fx.speakerTreble} dB</b></span><input type="range" min={-12} max={12} value={fx.speakerTreble} onChange={e => setFx({ ...fx, speakerTreble: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Master Gain <b>{fx.speakerGain.toFixed(2)}</b></span><input type="range" min={0} max={1.5} step={0.01} value={fx.speakerGain} onChange={e => setFx({ ...fx, speakerGain: Number(e.target.value) })} /></label>
                    <label className="fx-row fx-row-inline"><span>Compressor (Anti-distortion)</span><input type="checkbox" checked={fx.compressorEnabled} onChange={e => setFx({ ...fx, compressorEnabled: e.target.checked })} /></label>
                  </div>

                  <div className="fx-card">
                    <div className="fx-card-head">
                      <h3>Pitch &amp; Tempo (Vocal Match)</h3>
                      <button className="fx-reset-link" onClick={() => handleResetFxCard(['transposeSemitones','tempoPercent'])} title="Reset Pitch & Tempo">RESET</button>
                    </div>
                    <label className="fx-row"><span>Transpose <b>{fx.transposeSemitones} semitones</b></span><input type="range" min={-12} max={12} value={fx.transposeSemitones} onChange={e => setFx({ ...fx, transposeSemitones: Number(e.target.value) })} /></label>
                    <label className="fx-row"><span>Tempo <b>{fx.tempoPercent}%</b></span><input type="range" min={50} max={200} value={fx.tempoPercent} onChange={e => setFx({ ...fx, tempoPercent: Number(e.target.value) })} /></label>
                    <p className="muted">Tugmaan ang tono ng kanta sa boses ng singer.</p>
                  </div>
                </div>
              </div>

              <div className="notice">Keep original music files backed up. Clearing app data or uninstalling the Android app can remove files stored in its private app directory.</div>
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
<<<<<<< HEAD
            <div className="modal-art modal-art-logo"><img src="/images/HayaHay-logo.png" alt="HayaHay OKE" /></div>
=======
            <div className="modal-art modal-art-logo">
              <img src="/images/HayaHay-logo.png" alt="HayaHay OKE" />
            </div>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
            <div className="eyebrow">SONG DETAILS</div>
            <h2>{selected.title}</h2>
            <p>{selected.artist}</p>
            <div className="detail-list">
<<<<<<< HEAD
              <span>STATUS</span><b style={{ color: '#22c55e', display: 'inline-flex', alignItems: 'center', gap: '5px' }}><CheckCircle2 size={14}/> STORED LOCALLY</b>
              <span>LYRICS</span><b>{selected.lyrics?.length ? `${selected.lyrics.length} lines` : 'None'}</b>
=======
              <span>STATUS</span>
              <b style={{ color: '#22c55e', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <CheckCircle2 size={14}/> STORED LOCALLY
              </b>
              <span>LYRICS</span>
              <b>{selected.lyrics?.length ? `${selected.lyrics.length} lines` : 'None'}</b>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
              <span>FORMAT</span><b>{selected.format}</b>
              <span>DURATION</span><b>{formatDuration(selected.durationSeconds)}</b>
              <span>MIDI TRACKS</span><b>{selected.trackCount ?? '—'}</b>
              <span>TEMPO</span><b>{selected.tempoBpm ? `${Math.round(selected.tempoBpm)} BPM` : '—'}</b>
              <span>FILE SIZE</span><b>{(selected.size / 1024).toFixed(1)} KB</b>
            </div>
            <div className="modal-actions">
<<<<<<< HEAD
              <button className="primary-btn" onClick={() => void startKaraoke(selected)}><Play size={16}/> PLAY IN KARAOKE</button>
=======
              <button className="primary-btn" onClick={() => void startKaraoke(selected, true)}>
                <Play size={16}/> PLAY IN KARAOKE
              </button>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
            </div>
            <div className="notice">MIDI file indexed successfully and saved in your local library.</div>
          </div>
        </div>
      )}

      {showReservePicker && (
        <div className="modal-backdrop" onClick={() => setShowReservePicker(false)}>
          <div className="reserve-modal" onClick={e => e.stopPropagation()}>
            <div className="reserve-modal-head">
              <div><div className="eyebrow">RESERVED SONG QUEUE</div><h2>Reserve Next Song</h2></div>
              <button className="close-btn" onClick={() => setShowReservePicker(false)}><X size={18}/></button>
            </div>
            <div className="search-box" style={{ width: '100%', marginBottom: '12px' }}>
              <Search size={16}/><input placeholder="Search song title or artist..." value={reserveSearch} onChange={e => setReserveSearch(e.target.value)} />
              {reserveSearch && <X size={15} onClick={() => setReserveSearch('')}/>}
            </div>
            <div className="reserve-list">
              {reserveFiltered.length === 0 ? (<div className="notice">No songs found.</div>) : (
                reserveFiltered.map(song => {
                  const isQueued = queue.some(q => q.id === song.id); const isCurrent = playingSong?.id === song.id;
                  return (
                    <div className="reserve-row" key={song.id}>
                      <div className="song-cover"><Music2 size={16}/></div>
                      <div className="reserve-row-info"><strong>{song.title}</strong><small>{song.artist} · {formatDuration(song.durationSeconds)}</small></div>
                      <button className="primary-btn" disabled={isQueued || isCurrent} onClick={() => reserveSong(song)}>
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

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => !isDeleting && setDeleteTarget(null)}>
          <div className="delete-modal" onClick={e => e.stopPropagation()}>
            <div className="delete-modal-icon">
              <Trash2 size={26} />
            </div>
            <div className="eyebrow" style={{ color: '#fca5a5', letterSpacing: '1.8px' }}>
              {deleteTarget.kind === 'builtin' ? 'REMOVE SOUNDFONT' : 'DELETE SOUNDFONT'}
            </div>
            <h2>{deleteTarget.sf.name}</h2>
            <p>
              {deleteTarget.kind === 'builtin'
                ? 'Remove this SoundFont from the built-in list? You can still access the file in public/soundfonts/.'
                : 'This will permanently delete this uploaded .sf2 from IndexedDB on this device. This action cannot be undone.'}
            </p>
            <div className="delete-modal-actions">
              <button
                type="button"
                className="secondary-btn"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                CANCEL
              </button>
              <button
                type="button"
                className="danger-btn"
                disabled={isDeleting}
                onClick={() => void confirmDeleteSoundfont()}
              >
                {isDeleting ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                {isDeleting ? ' DELETING…' : ' DELETE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {progress && (
        <div className="import-popup-overlay">
          <div className={`import-popup ${progress.stage === 'done' ? 'done' : ''}`}>
            <div className="import-popup-icon">{progress.stage === 'done' ? <CheckCircle2 size={34}/> : <Loader2 size={34} className="spin"/>}</div>
            <strong>{stageText(progress.stage)}</strong>
            <p>{progress.done} of {progress.total} file(s) · {percent}%</p>
            <div className="progress"><i style={{ width: `${percent}%` }}/></div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (<div className="stat-card"><div className="stat-icon">{icon}</div><small>{label}</small><strong>{value}</strong></div>);
}
function Control({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (<div className="control-card"><small>{label}</small><strong>{value}</strong><span>{detail}</span></div>);
}
function SongTable({ songs, onSelect, onFavorite, onRemove }: { songs: Song[]; onSelect: (song: Song) => void; onFavorite: (song: Song) => void; onRemove: (song: Song) => void; }) {
  if (!songs.length) {
    return (<div className="empty-library"><div className="empty-icon"><ListMusic size={28}/></div><strong>Your song library is empty</strong><p>Import MIDI files to start building your karaoke collection.</p></div>);
  }
  return (
    <div className="song-list">
      {songs.map((song, index) => (
        <div className="song-row" key={song.id || index}>
          <span className="song-index">{String(index + 1).padStart(2, '0')}</span>
          <div className="song-cover"><Music2 size={19}/></div>
          <button className="song-info" onClick={() => onSelect(song)}>
            <strong>{song.title}</strong>
<<<<<<< HEAD
            <small>{song.artist} · {song.format}{song.lyrics?.length ? ' · LRC' : ''}</small>
=======
            <small>
              {song.artist} · {song.format}
              {song.lyrics?.length ? ' · LRC' : ''}
            </small>
>>>>>>> 040c20173a6c01b7a0a334d4563c53f9f90049d8
          </button>
          <span className="stored-pill" title="Stored in local library"><CheckCircle2 size={13}/> STORED</span>
          <span className="song-meta">{formatDuration(song.durationSeconds)}</span>
          <button className={`icon-btn ${song.favorite ? 'favorited' : ''}`} title="Favorite" onClick={() => onFavorite(song)}><Star size={17}/></button>
          <button className="icon-btn remove-btn" title="Remove from library" onClick={() => onRemove(song)}><X size={17}/></button>
        </div>
      ))}
    </div>
  );
}