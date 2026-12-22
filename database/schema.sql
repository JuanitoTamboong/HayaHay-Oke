PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT,
  format TEXT NOT NULL CHECK (format IN ('MIDI','AUDIO','VIDEO')),
  relative_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  track_count INTEGER,
  tempo_bpm REAL,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
CREATE INDEX IF NOT EXISTS idx_songs_format ON songs(format);

CREATE TABLE IF NOT EXISTS lyrics (
  id TEXT PRIMARY KEY,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('LRC','TXT')),
  content TEXT NOT NULL,
  language TEXT,
  offset_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, song_id)
);

CREATE TABLE IF NOT EXISTS backgrounds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('IMAGE','VIDEO')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS song_settings (
  song_id TEXT PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE,
  background_id TEXT REFERENCES backgrounds(id),
  transpose_semitones INTEGER NOT NULL DEFAULT 0,
  tempo_multiplier REAL NOT NULL DEFAULT 1.0,
  master_gain REAL NOT NULL DEFAULT 0.8
);
