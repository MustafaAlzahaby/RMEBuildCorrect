import { useEffect, useRef, useState } from "react";

// A quiet, original two-note chime. Browsers require a gesture to enable audio.
function chime(context: AudioContext) {
  if (context.state !== "running") return;
  const start = context.currentTime;
  for (const [frequency, delay, volume] of [
    [659.25, 0, 0.045],
    [987.77, 0.085, 0.035],
  ]) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const t = start + delay;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(t);
    oscillator.stop(t + 0.55);
  }
}

export function useNotificationAlert() {
  const audio = useRef<AudioContext | null>(null);
  const [ring, setRing] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    function enable() {
      if (!window.AudioContext) return;
      try {
        audio.current ??= new AudioContext();
        if (audio.current.state === "suspended") void audio.current.resume().catch(() => {});
      } catch {
        /* Visual alerts still work when audio is unavailable. */
      }
    }
    window.addEventListener("pointerdown", enable);
    window.addEventListener("keydown", enable);
    return () => {
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
      void audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, []);
  const check = useRef((items: { id: string; read: boolean }[]) => {
    const latest = items[0];
    if (seen.current && latest && !latest.read && !seen.current.has(latest.id)) {
      setRing((n) => n + 1);
      if (audio.current) chime(audio.current);
    }
    seen.current ??= new Set();
    for (const item of items) seen.current.add(item.id);
  });
  return { ring, check: check.current };
}
