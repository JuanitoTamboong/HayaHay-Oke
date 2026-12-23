import { db, type StoredSoundFont } from './libraryDb';

export type SoundFontRecord = {
  id: string;
  name: string;
  description?: string;
  size: number;
  addedAt: number;
  url: string; // object URL from Blob
};

/** Load all stored soundfonts and create object URLs */
export async function loadStoredSoundfonts(): Promise<SoundFontRecord[]> {
  const rows = await db.soundfonts.orderBy('addedAt').reverse().toArray();
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    description: r.description,
    size: r.size,
    addedAt: r.addedAt,
    url: URL.createObjectURL(r.data)
  }));
}

/** Import .sf2 file into IndexedDB */
export async function importSoundfont(file: File): Promise<SoundFontRecord> {
  if (!/\.sf2$/i.test(file.name)) {
    throw new Error('Please choose a .sf2 SoundFont file.');
  }
  if (file.size < 10000) {
    throw new Error('File is too small to be a valid SoundFont (.sf2).');
  }
  const id = `sf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const rec: StoredSoundFont = {
    id,
    name: file.name.replace(/\.sf2$/i, ''),
    description: `Imported · ${(file.size / 1024 / 1024).toFixed(2)} MB`,
    size: file.size,
    addedAt: Date.now(),
    data: file
  };
  await db.soundfonts.put(rec);
  return {
    id: rec.id,
    name: rec.name,
    description: rec.description,
    size: rec.size,
    addedAt: rec.addedAt,
    url: URL.createObjectURL(file)
  };
}

/** Delete soundfont */
export async function deleteSoundfont(id: string): Promise<void> {
  await db.soundfonts.delete(id);
}

/** Revoke object URLs to avoid leaks */
export function revokeSoundfontUrls(list: { url: string }[]) {
  for (const sf of list) {
    if (sf.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(sf.url); } catch {}
    }
  }
}