// Recorded voices (ElevenLabs) for words and example sentences, saved with the site in
// public/audio. index.json lists them; scripts/make-audio.mjs makes new ones.
// A word with no recording falls back to the browser's own voice.

export interface Recorded {
  /** file for the word */
  w?: string;
  /** file for the example sentence */
  ex?: string;
  /** hash of the example text the file was made from, so an edited example is not read wrong */
  exh?: string;
}

/** Same hash as in scripts/make-audio.mjs. */
export function textHash(s: string): string {
  let h = 5381;
  for (const c of s.trim()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

const BASE = `${import.meta.env.BASE_URL}audio/`;
let list: Promise<Record<string, Recorded>> | undefined;
export function recordings(): Promise<Record<string, Recorded>> {
  list ??= fetch(`${BASE}index.json`, { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return list;
}

let playing: HTMLAudioElement | undefined;
/** Plays the recording for this word (or its example). Resolves false when there is none. */
export async function playRecorded(word: string, example?: string): Promise<boolean> {
  const r = (await recordings())[word.trim().toLowerCase()];
  const file = example ? (r?.ex && r.exh === textHash(example) ? r.ex : undefined) : r?.w;
  if (!file) return false;
  try {
    playing?.pause();
    playing = new Audio(BASE + file);
    await playing.play();
    return true;
  } catch {
    return false;
  }
}

/** Start loading the list early, so the first Listen is quick. */
export function preloadRecordings() {
  void recordings();
}
