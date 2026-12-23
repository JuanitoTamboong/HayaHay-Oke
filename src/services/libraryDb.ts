import Dexie, { type Table } from 'dexie';
import type { Song } from '../types/music';

export interface StoredSoundFont {
  id: string;
  name: string;
  description?: string;
  size: number;
  addedAt: number;
  data: Blob;
}

class HayahayDatabase extends Dexie {
  songs!: Table<Song, string>;
  soundfonts!: Table<StoredSoundFont, string>;

  constructor() {
    super('HayahayOK');
    this.version(3).stores({
      songs: 'id, title, artist, format, addedAt, favorite, fileName',
      soundfonts: 'id, name, addedAt'
    });
  }
}

export const db = new HayahayDatabase();