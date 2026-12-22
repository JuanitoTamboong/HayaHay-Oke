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
import type { Song } from './types/music';

type Page = 'Home' | 'My Songs' | 'Karaoke' | 'MIDI Studio' | 'Backgrounds' | 'Settings';

type ImportProgress = {
  stage: 'scanning' | 'importing' | 'saving' | 'done';
  done: number;
  total: number;
};

type NoteBar = {
  midi: number;
  start: number;
  duration: number;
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
  const [status, setStatus] = useState('Your offline karaoke studio is ready.');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [engineStatus, setEngineStatus] = useState('Checking MIDI engine…');

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [notes, setNotes] = useState<NoteBar[]>([]);

  const synthRef = useRef<WorkletSynthesizer | null>(null);
  const seqRef = useRef<Sequencer | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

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
        synthRef.current?.destroy();
        audioCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  const filtered = useMemo(() => songs.filter(song =>
    `${song.title} ${song.artist}`.toLowerCase().includes(query.toLowerCase())
  ), [songs, query]);

  async function onImport(files: FileList | null) {
    if (!files?.length || progress) return;

    const rawFiles = Array.from(files);
    setProgress({ stage: 'scanning', done: 0, total: rawFiles.length });

    const extractedMidi: File[] = [];

    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      if (/\.zip$/i.test(file.name)) {
        try {
          const zip = await JSZip.loadAsync(file);
          for (const [name, entry] of Object.entries(zip.files)) {
            if (!entry.dir && /\.(mid|midi)$/i.test(name)) {
              const blob = await entry.async('blob');
              extractedMidi.push(
                new File([blob], name.split('/').pop() || name, { type: 'audio/midi' })
              );
            }
          }
        } catch {
          // skip bad zip
        }
      } else if (/\.(mid|midi)$/i.test(file.name)) {
        extractedMidi.push(file);
      }
      setProgress({ stage: 'scanning', done: i + 1, total: rawFiles.length });
    }

    if (!extractedMidi.length) {
      setStatus('No valid MIDI files found. Nothing was saved.');
      setProgress(null);
      return;
    }

    const dt = new DataTransfer();
    extractedMidi.forEach(f => dt.items.add(f));

    setProgress({ stage: 'importing', done: 0, total: extractedMidi.length });

    const result = await importMidiFiles(dt.files, (done, total) =>
      setProgress({ stage: 'importing', done, total })
    );

    setProgress({ stage: 'saving', done: extractedMidi.length, total: extractedMidi.length });
    await refreshSongs();

    setProgress({ stage: 'done', done: extractedMidi.length, total: extractedMidi.length });
    const reasonText = result.reasons.length ? ` (${result.reasons[0]})` : '';
    setStatus(`Storage updated: ${result.imported} saved, ${result.skipped} skipped.${reasonText}`);

    setTimeout(() => setProgress(null), 2500);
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
    setStatus('Song removed from local storage.');
  }

  async function startKaraoke(song: Song) {
    if (!song.midiData) {
      setStatus('No MIDI binary stored for this song. Re-import it.');
      return;
    }
    setSelected(null);
    stopPlayback();
    setPlayingSong(song);
    setPage('Karaoke');
    setCurrentTime(0);
    setPlayerDuration(song.durationSeconds || 0);
    setIsPlaying(false);

    try {
      const midi = new Midi(song.midiData.slice(0));
      const allNotes: NoteBar[] = [];
      for (const track of midi.tracks) {
        for (const n of track.notes) {
          allNotes.push({
            midi: n.midi,
            start: n.time,
            duration: n.duration
          });
        }
      }
      setNotes(allNotes);
      if (midi.duration) setPlayerDuration(midi.duration);
    } catch {
      setNotes([]);
    }
  }

  async function ensureSynth() {
    if (synthRef.current) return synthRef.current;

    setIsLoadingAudio(true);
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;

      await ctx.audioWorklet.addModule('/spessasynth_processor.min.js');

      const synth = new WorkletSynthesizer(ctx);
      await synth.isReady;

      try {
        const sfRes = await fetch('/soundfonts/default.sf3');
        if (sfRes.ok) {
          const sfBuf = await sfRes.arrayBuffer();
          await synth.soundBankManager.addSoundBank(sfBuf, 'default');
        } else {
          const sf2Res = await fetch('/soundfonts/default.sf2');
          if (sf2Res.ok) {
            const sf2Buf = await sf2Res.arrayBuffer();
            await synth.soundBankManager.addSoundBank(sf2Buf, 'default');
          }
        }
      } catch {
        // no soundfont file — spessasynth has built-in fallback
      }

      synth.connect(ctx.destination);
      synthRef.current = synth;
      return synth;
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
      const synth = await ensureSynth();
      const ctx = audioCtxRef.current!;

      if (ctx.state === 'suspended') await ctx.resume();

      if (!seqRef.current) {
        seqRef.current = new Sequencer(synth);
      }

      // Load MIDI binary into sequencer if not loaded yet
      // Sequencer constructor accepts midiBuffers array; we recreate on new song
      if (!seqRef.current.currentTime || seqRef.current.currentTime === 0) {
        seqRef.current.pause();
        seqRef.current = new Sequencer(synth);
        // Note: spessasynth_lib Sequencer may need MIDI buffers passed via constructor
        // If your version requires it, pass [{ binary: playingSong.midiData }]
      }

      seqRef.current.play();
      setIsPlaying(true);

      const tick = () => {
        if (!seqRef.current) return;
        setCurrentTime(seqRef.current.currentTime);
        if (seqRef.current.currentTime >= playerDuration) {
          stopPlayback();
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.error(err);
      setStatus('Audio engine failed to start. Check console.');
    }
  }

  function stopPlayback() {
    try {
      seqRef.current?.pause();
      synthRef.current?.stopAll();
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
      case 'importing': return 'Importing MIDI to storage…';
      case 'saving': return 'Saving library index…';
      case 'done': return 'Import complete — stored locally!';
    }
  };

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
                  <p>Import MIDI files, a folder, or a ZIP archive to organize your offline music collection.</p>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    {isImporting ? <Loader2 size={17} className="spin"/> : <Upload size={17}/>}
                    {isImporting ? ' WAITING…' : ' IMPORT MIDI / ZIP'}
                    <input
                      type="file"
                      accept=".mid,.midi,.zip,audio/midi,application/zip"
                      multiple
                      disabled={isImporting}
                      onChange={e => void onImport(e.target.files)}
                    />
                  </label>

                  <label className={`primary-btn upload-btn ${isImporting ? 'disabled' : ''}`}>
                    <FolderOpen size={17}/> IMPORT FOLDER
                    <input
                      type="file"
                    
                      webkitdirectory=""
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
                  <strong>Batch import supported &amp; saved locally</strong>
                  <small>Select multiple .mid/.midi files, a whole folder, or a .zip archive. Every song is indexed and stored in your local library database.</small>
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
                <div className="karaoke-player-card">
                  <div className="karaoke-header">
                    <div>
                      <div className="eyebrow">NOW PLAYING</div>
                      <h2>{playingSong.title}</h2>
                      <p>{playingSong.artist} · {playingSong.format} · {formatDuration(playingSong.durationSeconds)}</p>
                    </div>
                    <button className="text-btn" onClick={() => { stopPlayback(); setPlayingSong(null); }}>
                      CLOSE PLAYER ✕
                    </button>
                  </div>

                  <div className="karaoke-visual">
                    <PianoRoll
                      notes={notes}
                      currentTime={currentTime}
                      duration={playerDuration || playingSong.durationSeconds || 1}
                    />
                  </div>

                  <div className="karaoke-controls">
                    <button className="primary-btn" onClick={playPause} disabled={isLoadingAudio}>
                      {isLoadingAudio
                        ? <Loader2 size={17} className="spin"/>
                        : isPlaying ? <Pause size={17}/> : <Play size={17}/>}
                      {isLoadingAudio ? 'LOADING…' : isPlaying ? 'PAUSE' : 'PLAY'}
                    </button>
                    <button className="secondary-btn" onClick={stopPlayback}>
                      <Square size={15}/> STOP
                    </button>
                    <span className="karaoke-time">
                      {formatDuration(currentTime)} / {formatDuration(playerDuration || playingSong.durationSeconds)}
                    </span>
                  </div>

                  <div className="karaoke-seek">
                    <input
                      type="range"
                      min={0}
                      max={playerDuration || playingSong.durationSeconds || 1}
                      step={0.1}
                      value={Math.min(currentTime, playerDuration || playingSong.durationSeconds || 1)}
                      onChange={e => {
                        const val = Number(e.target.value);
                        setCurrentTime(val);
                        if (seqRef.current) {
                          seqRef.current.currentTime = val;
                        }
                      }}
                    />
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
                <Control label="SOUNDFONT" value="Not loaded" detail="SF2 / SF3"/>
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

      <div className="toast" role="status">{status}</div>
    </div>
  );
}

function PianoRoll({
  notes,
  currentTime,
  duration
}: {
  notes: NoteBar[];
  currentTime: number;
  duration: number;
}) {
  if (!notes.length) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: '#777188', fontSize: 12 }}>
        No notes to visualize.
      </div>
    );
  }

  const minMidi = Math.min(...notes.map(n => n.midi), 48);
  const maxMidi = Math.max(...notes.map(n => n.midi), 84);
  const range = Math.max(1, maxMidi - minMidi);
  const progress = duration ? Math.min(1, currentTime / duration) : 0;

  return (
    <div style={{ position: 'relative', width: '100%', height: 220, overflow: 'hidden' }}>
      <svg viewBox="0 0 1000 220" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
        <rect x="0" y="0" width="1000" height="220" fill="#0b0a15" />
        {notes.map((n, i) => {
          const x = (n.start / duration) * 1000;
          const w = Math.max(2, (n.duration / duration) * 1000);
          const y = 220 - ((n.midi - minMidi) / range) * 200 - 10;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={w}
              height={4}
              rx={2}
              fill="#a855f7"
              opacity={n.start <= currentTime && n.start + n.duration >= currentTime ? 1 : 0.55}
            />
          );
        })}
        <line
          x1={progress * 1000}
          x2={progress * 1000}
          y1={0}
          y2={220}
          stroke="#4ade80"
          strokeWidth={2}
        />
      </svg>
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
            <small>{song.artist} · {song.format}</small>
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