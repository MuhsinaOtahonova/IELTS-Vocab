#!/usr/bin/env node
// Makes ElevenLabs recordings for words and their example sentences.
//
//   ELEVENLABS_API_KEY=... node scripts/make-audio.mjs <backup.json> [--dry]
//
// <backup.json> is the file from Profile > Download backup. Built-in words are added too.
// Files go to public/audio (one mp3 per word, one per example) and public/audio/index.json.
// Words that already have a recording are skipped, so running it again only makes new ones.
// The key is read from the environment only; it is never written anywhere.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VOICE = process.env.VOICE_ID || "Xb7hH8MSUJpSbSDYk0k2"; // Alice, clear British e-learning voice
const MODEL = process.env.MODEL_ID || "eleven_multilingual_v2";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "public", "audio");
const indexFile = join(out, "index.json");

const [backup, ...flags] = process.argv.slice(2);
const dry = flags.includes("--dry");
if (!backup) {
  console.error("Usage: node scripts/make-audio.mjs <backup.json> [--dry]");
  process.exit(1);
}
const key = process.env.ELEVENLABS_API_KEY || process.env.XI_API_KEY;
if (!key && !dry) {
  console.error("Set ELEVENLABS_API_KEY first.");
  process.exit(1);
}

function textHash(s) {
  let h = 5381;
  for (const c of s.trim()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
const slug = (w) => w.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "w";

// Words: the backup's own words, plus the built-in list in src/wordlist.ts.
const data = JSON.parse(readFileSync(backup, "utf8"));
const words = new Map();
for (const w of data.words ?? []) if (w.word?.trim()) words.set(w.word.trim().toLowerCase(), { word: w.word.trim(), example: (w.example ?? "").trim() });
const builtIn = readFileSync(join(here, "..", "src", "wordlist.ts"), "utf8");
for (const m of builtIn.matchAll(/\[\s*"([^"]+)",\s*"(?:[^"\\]|\\.)*",\s*"((?:[^"\\]|\\.)*)"/g)) {
  const k = m[1].trim().toLowerCase();
  if (!words.has(k)) words.set(k, { word: m[1].trim(), example: m[2].trim() });
}

const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : {};
const used = new Set(Object.values(index).flatMap((r) => [r.w, r.ex]).filter(Boolean));
const fileFor = (base) => {
  let name = `${base}.mp3`;
  for (let i = 2; used.has(name); i++) name = `${base}-${i}.mp3`;
  used.add(name);
  return name;
};

const jobs = [];
for (const [k, { word, example }] of words) {
  const r = index[k] ?? {};
  if (!r.w) jobs.push({ k, kind: "w", text: word });
  if (example && r.exh !== textHash(example)) jobs.push({ k, kind: "ex", text: example });
}
const chars = jobs.reduce((n, j) => n + j.text.length, 0);
console.log(`${words.size} words, ${jobs.length} recordings to make, ${chars} characters.`);
if (dry || !jobs.length) process.exit(0);

async function tts(text) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: MODEL, voice_settings: { stability: 0.6, similarity_boost: 0.8 } }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

let done = 0;
for (const j of jobs) {
  try {
    const mp3 = await tts(j.text);
    const r = (index[j.k] ??= {});
    if (j.kind === "w") {
      r.w = fileFor(slug(j.text));
      writeFileSync(join(out, r.w), mp3);
    } else {
      r.ex ??= fileFor(`${slug(j.k)}-ex`);
      r.exh = textHash(j.text);
      writeFileSync(join(out, r.ex), mp3);
    }
    done++;
    if (done % 20 === 0) {
      writeFileSync(indexFile, JSON.stringify(index, null, 1));
      console.log(`${done}/${jobs.length}`);
    }
  } catch (e) {
    console.error(`Stopped at "${j.text.slice(0, 40)}": ${e.message}`);
    break;
  }
}
writeFileSync(indexFile, JSON.stringify(index, null, 1));
console.log(`Made ${done} of ${jobs.length} recordings.`);
