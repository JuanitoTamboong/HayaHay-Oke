import Dexie, { type Table } from 'dexie';
import type { Song } from '../types/music';

class HayahayDatabase extends Dexie {
  songs!: Table<Song, string>;

  constructor() {
    super('HayahayOK');
    this.version(2).stores({
      songs: 'id, title, artist, format, addedAt, favorite, fileName'
    });
  }
}

export const db = new HayahayDatabase();