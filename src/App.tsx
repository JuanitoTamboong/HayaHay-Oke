import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AudioLines, CheckCircle2, Disc3, FolderOpen, Headphones, Home, ListMusic,
  Loader2, Music2, Pause, Play, Plus, Search, Settings, SlidersHorizontal,
  Square, Star, Tv2, Upload, WandSparkles, X
} from 'lucide-react';
import JSZip from 'jszip';
import { Midi } from '@tonejs/midi';
import { WorkletSynthesizer, Sequencer } from 'spessasynth_lib';
import { db } from './services/libraryDb';
import { importMidiFiles } from './services/importSongs';
import { checkFluidSynth } from './services/fluidSynth';
import { formatDuration } from './services/midiService';
import {
  animatePageEnter,
  animateNavPill,
  startEqualizer,
  animateActiveLyric
} from '../animation/animated';
import type { LyricLine, Song } from './types/music';

type Page = 'Home' | 'My Songs' | 'Karaoke' | 'MIDI Studio' | 'Backgrounds' | 'Settings';

type ImportProgress = {
  stage: 'scanning' | 'importing' | 'saving' | 'done';
  done: number;
  total: number;
};

const nav = [
  { name: 'Home' as Page, icon: Home },
  { name: 'My Songs' as Page, icon: Music2 },
  { name: 'Karaoke' as Page, icon: Tv2 },
  { name: 'MIDI Studio' as Page, icon: SlidersHorizontal },
  { name: 'Backgrounds' as Page, icon: WandSparkles },
  { name: 'Settings' as Page, icon: Settings }
];

export default function App() {
  const [page, setPage] = useState<Page>('Home');
  const [songs, setSongs] = useState<Song[]>([]);
  const [selected, setSelected] = useState<Song | null>(null);
  const [playingSong, setPlayingSong] = useState<Song | null>(null);
  const [query, setQuery] = useState('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [engineStatus, setEngineStatus] = useState('Checking MIDI engine…');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);

  const synthRef = useRef<WorkletSynthesizer | null>(null);
  const seqRef = useRef<Sequencer | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const loadedSongIdRef = useRef<string | null>(null);

  const contentRef = useRef<HTMLElement | null>(null);
  const equalizerRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);

  async function refreshSongs() {
    setSongs(await db.songs.orderBy('addedAt').reverse().toArray());
  }

  useEffect(() => {
    void refreshSongs();
    void checkFluidSynth().then(setEngineStatus);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      try {
        seqRef.current?.pause();
        audioCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  // Animate page changes
  useEffect(() => {
    animatePageEnter(contentRef.current);
  }, [page]);

  // Animate hero equalizer on Home
  useEffect(() => {
    if (page !== 'Home') return;
    const bars = equalizerRef.current?.querySelectorAll<HTMLElement>('i') ?? null;
    return startEqualizer(bars);
  }, [page]);

  const filtered = useMemo(() => songs.filter(song =>
    `${song.title} ${song.artist}`.toLowerCase().includes(query.toLowerCase())
  ), [songs, query]);

  async function onImport(files: FileList | null) {
    if (!files?.length || progress) return;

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
            }
          }
        } catch {
          // skip bad zip
        }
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
  }

  async function toggleFavorite(song: Song) {
    await db.songs.update(song.id, { favorite: !song.favorite });
    await refreshSongs();
  }

  async function removeSong(song: Song) {
    await db.songs.delete(song.id);
    if (selected?.id === song.id) setSelected(null);
    if (playingSong?.id === song.id) {
      stopPlayback();
      setPlayingSong(null);
    }
    await refreshSongs();
  }

  async function startKaraoke(song: Song) {
    if (!song.midiData) return;
    setSelected(null);
    stopPlayback();
    loadedSongIdRef.current = null;
    setPlayingSong(song);
    setPage('Karaoke');
    setCurrentTime(0);
    setPlayerDuration(song.durationSeconds || 0);
    setIsPlaying(false);

    try {
      const midi = new Midi(song.midiData.slice(0));
      if (midi.duration) setPlayerDuration(midi.duration);

      if (song.lyrics?.length) {
        setLyrics(song.lyrics);
        return;
      }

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

      if (parsedLyrics.length) {
        setLyrics(parsedLyrics);
        return;
      }

      const titleWords = song.title.split(' ').filter(Boolean);
      const dur = midi.duration || 60;
      const step = dur / Math.max(8, titleWords.length * 2);
      const fallback: LyricLine[] = [];
      for (let i = 0; i < 12; i++) {
        fallback.push({
          time: i * step,
          text: i < 2
            ? `🎵 ${song.title} 🎵`
            : i % 3 === 0
              ? `♪ Sing along to ${song.artist} ♪`
              : `♪ ${song.title} ♪`
        });
      }
      setLyrics(fallback);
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

  async function playPause() {
    if (!playingSong?.midiData) return;

    if (isPlaying) {
      seqRef.current?.pause();
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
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

  function stopPlayback() {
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

  const activeLyricIndex = useMemo(() => {
    if (!lyrics.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time <= currentTime) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime]);

  // Animate lyric line when it changes
  useEffect(() => {
    if (lyrics.length > 0) {
      animateActiveLyric(activeLyricRef.current);
    }
  }, [activeLyricIndex, lyrics.length]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><AudioLines size={25}/></div>
          <div><strong>HAYAHAY <span>OKE</span></strong><small>OFFLINE KARAOKE</small></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.name}
                className={`nav-item ${page === item.name ? 'active' : ''}`}
                onClick={e => {
                  animateNavPill(e.currentTarget);
                  setPage(item.name);
                }}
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

        <section className="content" ref={contentRef}>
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
                  <div className="sound-bars" ref={equalizerRef}>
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
                <Stat icon={<Headphones/>} label="PLAYLISTS" value="0"/>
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
                      accept=".mid,.midi,.kar,.lrc,.zip,audio/midi,application/zip"
                      multiple
                      disabled={isImporting}
                      onChange={e => void onImport(e.target.files)}
                    />
                  </label>

                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    <FolderOpen size={17}/> IMPORT FOLDER
                    <input
                      type="file"
                      {...({ webkitdirectory: '' } as any)}
                      multiple
                      disabled={isImporting}
                      onChange={e => void onImport(e.target.files)}
                    />
                  </label>
                </div>
              </div>

              <div className="import-note">
                <FolderOpen size={18}/>
                <div>
                  <strong>Auto lyrics matching supported</strong>
                  <small>Put a <code>.mid</code> and matching <code>.lrc</code> with the same name in a folder or ZIP (e.g. <code>song.mid</code> + <code>song.lrc</code>). Lyrics are automatically attached when imported.</small>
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
                <div className="empty-state large">
                  <div className="empty-icon"><Tv2 size={38}/></div>
                  <div className="eyebrow">YOUR STAGE IS WAITING</div>
                  <h1>Karaoke <em>Player</em></h1>
                  <p>Choose a song from My Songs and press Play to start singing along with live MIDI synthesis.</p>
                  <button className="primary-btn" onClick={() => setPage('My Songs')}>BROWSE MY SONGS</button>
                </div>
              ) : (
                <div className="karaoke-video-stage">
                  <div className="karaoke-stage-glow" />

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
                        <div className="karaoke-line current" ref={activeLyricRef}>
                          {lyrics[activeLyricIndex].text}
                        </div>
                        {activeLyricIndex + 1 < lyrics.length && (
                          <div className="karaoke-line next">
                            {lyrics[activeLyricIndex + 1].text}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="karaoke-line current">
                        🎤 {playingSong.title} — {playingSong.artist}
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
                <Control label="MASTER VOLUME" value="80%" detail="0 – 100%"/>
                <Control label="SOUNDFONT" value="Loaded" detail="GeneralUser GS (.sf2)"/>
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
                Choose photos or videos for the karaoke screen. Background upload and per-song themes will be added in the next UI milestone.
              </p>
              <div className="theme-grid">
                <div className="theme theme-purple">NEON DREAM</div>
                <div className="theme theme-blue">MIDNIGHT</div>
                <div className="theme theme-sunset">SUNSET STAGE</div>
              </div>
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
            <div className="modal-art"><AudioLines size={48}/></div>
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
              <button className="primary-btn" onClick={() => void startKaraoke(selected)}>
                <Play size={16}/> PLAY IN KARAOKE
              </button>
            </div>
            <div className="notice">
              MIDI file indexed successfully and saved in your local library.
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
        <div className="song-row" key={song.id}>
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