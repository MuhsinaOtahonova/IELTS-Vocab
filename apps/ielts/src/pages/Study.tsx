import { useEffect, useMemo, useState } from "react";
import { Button, Progress, Text } from "@my-design/ui-web";
import { useStore, type Word } from "../store";
import { PicturePicker } from "../media";
import { pictureCredit } from "../pictures";
import { playRecorded, preloadRecordings } from "../audio";

// "Study your words": every saved word, one at a time, from the first word to the last,
// with its picture and meaning. The place is remembered in this browser, by word, so
// adding or deleting words does not lose it.

const PLACE_KEY = "ielts-words.study-place";

function readPlace(): string | null {
  try {
    return localStorage.getItem(PLACE_KEY);
  } catch {
    return null;
  }
}
function savePlace(id: string | null) {
  try {
    if (id) localStorage.setItem(PLACE_KEY, id);
    else localStorage.removeItem(PLACE_KEY);
  } catch {
    /* private window: the place is just not remembered */
  }
}

/** All words in the order they were saved, oldest first. */
export function studyOrder(words: Word[]): Word[] {
  return words.map((w, i) => ({ w, i })).sort((a, b) => (a.w.added < b.w.added ? -1 : a.w.added > b.w.added ? 1 : a.i - b.i)).map((x) => x.w);
}

/** Index of the remembered word (0 when there is none yet). */
export function studyPlace(order: Word[]): number {
  const id = readPlace();
  const i = id ? order.findIndex((w) => w.id === id) : -1;
  return Math.max(0, i);
}

// The browser's own voices differ a lot. Use the most natural English one this device has
// (the "Natural"/"Online" Microsoft voices, Google's voices in Chrome, Siri-style voices on Apple).
const PREFERRED = [/natural/i, /online/i, /google uk english female/i, /google uk english/i, /google us english/i, /serena|stephanie|kate|daniel|samantha|karen|moira|ava|evan|zoe/i, /enhanced|premium/i];
let chosen: SpeechSynthesisVoice | null | undefined;
function bestVoice(): SpeechSynthesisVoice | null {
  if (chosen !== undefined) return chosen;
  const all = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
  if (!all.length) return null; // the list is not loaded yet; try again next time
  const score = (v: SpeechSynthesisVoice) => {
    const i = PREFERRED.findIndex((r) => r.test(v.name));
    return (i < 0 ? 100 : i) + (v.lang === "en-GB" ? 0 : 0.5) + (v.localService ? 0.2 : 0);
  };
  chosen = [...all].sort((a, b) => score(a) - score(b))[0] ?? null;
  return chosen;
}
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", () => (chosen = undefined));
}

function speakBrowser(text: string) {
  try {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = bestVoice();
    if (v) u.voice = v;
    u.lang = v?.lang ?? "en-GB";
    u.rate = 0.92;
    s.speak(u);
  } catch {
    /* no speech in this browser */
  }
}
/** The recorded voice when there is one, else the browser's voice. */
async function listen(word: string, example?: string) {
  window.speechSynthesis?.cancel();
  if (await playRecorded(word, example)) return;
  speakBrowser(example ?? word);
}

const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

export function StudyWords({ onTest, onBack }: { onTest: () => void; onBack: () => void }) {
  const { words, lookingUp, updateWord } = useStore();
  const order = useMemo(() => studyOrder(words), [words]);
  const [i, setI] = useState(() => studyPlace(order));
  const [done, setDone] = useState(false);
  const [picking, setPicking] = useState(false);
  const idx = Math.min(i, order.length - 1);
  const w = order[idx];
  const next = order[idx + 1];

  useEffect(preloadRecordings, []);

  useEffect(() => {
    if (w) savePlace(w.id);
    setPicking(false);
  }, [w?.id]);

  // Load the next picture early, so it shows at once.
  useEffect(() => {
    if (next?.image) new Image().src = next.image;
  }, [next?.image]);

  const go = (to: number) => {
    if (to >= order.length) {
      setDone(true);
      savePlace(null);
      return;
    }
    setI(Math.max(0, to));
    document.querySelector(".app__content")?.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (done || picking || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA"))) return;
      if (e.key === "ArrowRight") go(idx + 1);
      else if (e.key === "ArrowLeft") go(idx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (done || !w) {
    return (
      <div className="study study--done">
        <Text weight="semibold" size="lg">You went through all {order.length} words</Text>
        <Text tone="secondary" className="study__msg">Now see how many you remember. The review asks about your weakest words first.</Text>
        <div className="study__end">
          <Button variant="outline" onClick={() => (setDone(false), setI(0))}>Study again from word 1</Button>
          <Button iconRight="arrowRight" onClick={onTest}>Start the test</Button>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>Back to Practice</Button>
      </div>
    );
  }

  const busy = lookingUp.includes(w.id);
  const credit = pictureCredit(w.image);
  return (
    <div className="study">
      <div className="study__top">
        <Text size="sm" tone="secondary" as="span">
          Word <b className="study__count">{idx + 1}</b> of {order.length}
        </Text>
        <div className="study__bar"><Progress value={idx + 1} max={order.length} size="sm" showValue={false} /></div>
      </div>

      <article className="study__card" key={w.id}>
        <StudyPicture image={w.image} word={w.word} />
        <div className="study__body">
          <div className="study__wordrow">
            <h2 className="study__word">{w.word}</h2>
            {canSpeak && (
              <Button size="sm" variant="ghost" onClick={() => listen(w.word)} aria-label={`Listen to ${w.word}`}>
                Listen
              </Button>
            )}
          </div>
          <div>
            <Text size="sm" tone="muted">Türkçe</Text>
            <Text weight="semibold" size="lg">{busy ? "Looking up…" : w.meaning || "No meaning yet"}</Text>
          </div>
          {w.definition && w.definition !== w.meaning && (
            <div>
              <Text size="sm" tone="muted">English</Text>
              <Text>{w.definition}</Text>
            </div>
          )}
          {w.example && (
            <p className="study__ex">
              “{w.example}”
              {canSpeak && (
                <button type="button" className="study__listen" onClick={() => listen(w.word, w.example)}>Listen</button>
              )}
            </p>
          )}
          {credit && <Text size="sm" tone="muted">Picture: {credit}</Text>}
          {picking ? (
            <PicturePicker word={w.word} meaning={w.definition} value={w.image} onChange={(url) => updateWord(w.id, { image: url })} />
          ) : (
            <div>
              <Button size="sm" variant="ghost" icon="image" onClick={() => setPicking(true)}>
                {w.image ? "Change picture" : "Add a picture"}
              </Button>
            </div>
          )}
        </div>
      </article>

      <div className="study__nav">
        <Button variant="outline" icon="arrowLeft" disabled={idx === 0} onClick={() => go(idx - 1)}>
          Previous
        </Button>
        <Text size="sm" tone="muted" as="span" className="study__hint">← → keys work too</Text>
        <Button iconRight="arrowRight" onClick={() => go(idx + 1)}>
          {idx + 1 === order.length ? "Finish" : "Next"}
        </Button>
      </div>
      {idx > 0 && (
        <div className="study__restart">
          <Button variant="link" size="sm" onClick={() => go(0)}>Start again from word 1</Button>
        </div>
      )}
    </div>
  );
}

/** Big picture; a large letter tile when there is no picture or it does not load. */
function StudyPicture({ image, word }: { image?: string; word: string }) {
  const [broken, setBroken] = useState<string>();
  if (!image || broken === image) return <div className="study__img study__img--empty" aria-hidden>{word[0]}</div>;
  return <img className="study__img" src={image} alt={word} referrerPolicy="no-referrer" onError={() => setBroken(image)} />;
}
