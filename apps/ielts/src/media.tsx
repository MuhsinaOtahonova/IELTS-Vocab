import { useRef, useState } from "react";
import { Button, IconButton, Input, Spinner, Text } from "@my-design/ui-web";
import { storedPicture } from "./pictures";

// Pictures come from Openverse (free, openly licensed images, no API key).
// Wikimedia Commons is the fallback when Openverse does not answer.
export interface Picture {
  thumb: string;
  url: string;
  credit: string;
}

async function openverse(q: string): Promise<Picture[]> {
  const res = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=12&mature=false`);
  if (!res.ok) throw new Error(String(res.status));
  const data = (await res.json()) as { results?: Array<{ thumbnail?: string; url: string; creator?: string; license?: string }> };
  return (data.results ?? []).map((r) => ({ thumb: r.thumbnail || r.url, url: r.url, credit: [r.creator, r.license?.toUpperCase()].filter(Boolean).join(" · ") }));
}

async function wikimedia(q: string): Promise<Picture[]> {
  const u =
    "https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url&iiurlwidth=320&gsrsearch=" +
    encodeURIComponent(`${q} filetype:bitmap`);
  const res = await fetch(u);
  if (!res.ok) throw new Error(String(res.status));
  const data = (await res.json()) as { query?: { pages?: Record<string, { title: string; imageinfo?: Array<{ thumburl?: string; url: string }> }> } };
  return Object.values(data.query?.pages ?? {})
    .map((p) => p.imageinfo?.[0] && { thumb: p.imageinfo[0].thumburl || p.imageinfo[0].url, url: p.imageinfo[0].thumburl || p.imageinfo[0].url, credit: "Wikimedia Commons" })
    .filter((p): p is Picture => !!p);
}

/**
 * The main picture of the Wikipedia article about the word, e.g. "primates" -> a monkey.
 * Only used when the article is really about this word (not a list of meanings), so
 * the picture matches. Returns nothing otherwise, which is better than a random photo.
 */
export async function wikiPicture(word: string, forms: string[] = [word]): Promise<string | undefined> {
  const names = new Set(forms.map((f) => f.toLowerCase()));
  for (const f of forms) {
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(f)}?redirect=true`);
    if (!res.ok) continue;
    const p = (await res.json()) as { type?: string; title?: string; thumbnail?: { source?: string; width?: number; height?: number } };
    if (p.type !== "standard" || !p.thumbnail?.source) continue;
    const title = (p.title ?? "").toLowerCase().replace(/\s*\(.*\)$/, "");
    if (!names.has(title) && !forms.some((x) => title === x.toLowerCase() + "s")) continue;
    // Skip logos, maps and flags: they are usually SVG drawings.
    if (/\.svg/i.test(p.thumbnail.source) || /logo|flag|map|icon/i.test(p.thumbnail.source)) continue;
    return p.thumbnail.source;
  }
  return undefined;
}

/** Old drawn pictures (Pollinations) load live and hit its free limit, so they are no longer used. */
export const isDrawn = (url?: string) => !!url && url.startsWith("https://image.pollinations.ai/");

export async function searchPictures(q: string): Promise<Picture[]> {
  try {
    const r = await openverse(q);
    if (r.length) return r;
  } catch {
    /* try the fallback */
  }
  return wikimedia(q);
}

export function youtubeId(url = ""): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export const youtubeSearch = (word: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${word} meaning in English`)}`;

/**
 * Turns a picture from the computer or phone into a small JPEG (longest side 360px), so it can be
 * saved with the word in this browser and in the account.
 */
export function fileToPicture(file: File, max = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("not an image"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * k);
      canvas.height = Math.round(img.height * k);
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) return reject(new Error("no canvas"));
      ctx.fillStyle = "#fff"; // transparent PNGs get a white background, not black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("not an image")));
    img.src = url;
  });
}

/** Pick a picture for a word: search free photos, or paste a link. */
export function PicturePicker({ word, value, onChange }: { word: string; meaning?: string; value?: string; onChange: (url: string | undefined) => void }) {
  const checked = storedPicture(word);
  const [results, setResults] = useState<Picture[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [paste, setPaste] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file?: File) => {
    if (!file) return;
    setError("");
    try {
      onChange(await fileToPicture(file));
      setResults(null);
      setPaste(false);
    } catch {
      setError("This file is not a picture. Choose a JPG, PNG or similar.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const find = async () => {
    if (!word.trim()) return setError("Write the word first.");
    setLoading(true);
    setError("");
    try {
      const r = await searchPictures(word.trim());
      setResults(r);
      if (!r.length) setError("No pictures found. Try pasting your own link.");
    } catch {
      setError("Could not load pictures right now. You can paste an image link instead.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pic" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), upload(e.dataTransfer.files?.[0]))}>
      <div className="pic__row">
        {value ? (
          <span className="pic__chosen">
            <img src={value} alt="" />
            <IconButton size="sm" icon="close" label="Remove picture" onClick={() => onChange(undefined)} />
          </span>
        ) : null}
        <Button size="sm" variant="outline" icon="image" onClick={find} disabled={loading}>
          {value ? "Change picture" : "Find pictures"}
        </Button>
        {checked && checked !== value && (
          <Button size="sm" variant="ghost" icon="checkCircle" onClick={() => (onChange(checked), setResults(null))}>
            Checked picture
          </Button>
        )}
        <Button size="sm" variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>
          From computer
        </Button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
        <Button size="sm" variant="ghost" icon="link" onClick={() => setPaste((p) => !p)}>
          Paste link
        </Button>
        {loading && <Spinner size={16} />}
      </div>
      {paste && <Input size="sm" placeholder="https://… (image address)" value={value?.startsWith("data:") ? "" : (value ?? "")} onChange={(e) => onChange(e.target.value.trim() || undefined)} />}
      {error && <Text size="sm" tone="muted">{error}</Text>}
      {results && results.length > 0 && (
        <div className="pic__grid">
          {results.map((p) => (
            <button key={p.url} type="button" className={`pic__opt${value === p.thumb ? " pic__opt--on" : ""}`} onClick={() => (onChange(p.thumb), setResults(null))} title={p.credit}>
              <img src={p.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => ((e.currentTarget.parentElement as HTMLElement).style.display = "none")} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Picture + video link shown next to a word. */
export function WordMedia({ image, video, word, size = "md" }: { image?: string; video?: string; word: string; size?: "sm" | "md" | "lg" }) {
  const id = youtubeId(video);
  const [broken, setBroken] = useState<string>();
  return (
    <>
      {image && broken !== image && <img className={`word-img word-img--${size}`} src={image} alt={word} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(image)} />}
      {video && size !== "sm" && (
        <a className="word-video" href={video} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          {id ? <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" /> : null}
          <span>Watch video</span>
        </a>
      )}
    </>
  );
}
