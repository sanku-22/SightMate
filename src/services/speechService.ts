import type { PermissionState, SpeechSettings } from "../types/sightmate";

export type AudioCueType =
  | "listening"
  | "capture"
  | "processing"
  | "success"
  | "error"
  | "stop";

export type VoiceCommandAction =
  | { type: "capture_and_analyse" }
  | { type: "repeat" }
  | { type: "full_description" }
  | { type: "stop_speech" }
  | { type: "cancel" }
  | { type: "start_camera" }
  | { type: "stop_camera" }
  | { type: "stop_listening" }
  | { type: "help" }
  | { type: "unrecognised"; transcript: string };

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionConstructorLike {
  new (): SpeechRecognitionInstanceLike;
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  }
}

let audioCtx: AudioContext | null = null;
let activeRecognition: SpeechRecognitionInstanceLike | null = null;
let recognitionSessionId = 0;
let lastSpokenText = "";

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playAudioCue(type: AudioCueType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  const playTone = (
    freq: number,
    startOffset: number,
    duration: number,
    gainVal = 0.07,
    wave: OscillatorType = "sine"
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + startOffset + 0.015);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      now + startOffset + duration
    );
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.02);
  };

  switch (type) {
    case "listening":
      playTone(523.25, 0, 0.08);
      playTone(659.25, 0.08, 0.11);
      break;
    case "capture":
      playTone(880, 0, 0.055, 0.09, "triangle");
      playTone(660, 0.055, 0.075, 0.06, "triangle");
      break;
    case "processing":
      playTone(440, 0, 0.08, 0.045);
      break;
    case "success":
      playTone(523.25, 0, 0.08);
      playTone(783.99, 0.08, 0.13);
      break;
    case "error":
      playTone(311.13, 0, 0.13, 0.08, "triangle");
      playTone(233.08, 0.14, 0.18, 0.08, "triangle");
      break;
    case "stop":
      playTone(392, 0, 0.08, 0.055);
      break;
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  return window.speechSynthesis.getVoices();
}

let speechGeneration = 0;
let pendingSpeakTimer: ReturnType<typeof setTimeout> | null = null;

export function stopSpeaking(): void {
  speechGeneration += 1;
  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  if (!isSpeechSynthesisSupported()) return;
  window.speechSynthesis.cancel();
}

export function pauseSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  window.speechSynthesis.pause();
}

export function resumeSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  window.speechSynthesis.resume();
}

export function getLastSpokenText(): string {
  return lastSpokenText;
}

export function speakText(
  text: string,
  settings: SpeechSettings,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  },
  recordAsLast = true
): void {
  const cleaned = text.trim();
  if (!cleaned) {
    callbacks?.onEnd?.();
    return;
  }
  if (recordAsLast) {
    lastSpokenText = cleaned;
  }

  if (!isSpeechSynthesisSupported()) {
    callbacks?.onEnd?.();
    return;
  }

  const wasActive =
    window.speechSynthesis.speaking || window.speechSynthesis.pending;
  speechGeneration += 1;
  const currentGen = speechGeneration;

  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }

  window.speechSynthesis.cancel();

  const startUtterance = () => {
    if (currentGen !== speechGeneration) return;

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.rate = Math.min(2.0, Math.max(0.6, settings.rate));
    utterance.lang = settings.language || "en-US";

    if (settings.voiceURI) {
      const match = window.speechSynthesis
        .getVoices()
        .find((v) => v.voiceURI === settings.voiceURI);
      if (match) {
        utterance.voice = match;
        utterance.lang = match.lang;
      }
    }

    utterance.onstart = () => {
      if (currentGen === speechGeneration) callbacks?.onStart?.();
    };
    utterance.onend = () => {
      if (currentGen === speechGeneration) callbacks?.onEnd?.();
    };
    utterance.onerror = (ev) => {
      if (currentGen !== speechGeneration) return;
      if (ev.error === "interrupted" || ev.error === "canceled") return;
      callbacks?.onError?.();
    };

    window.speechSynthesis.speak(utterance);
  };

  if (wasActive) {
    pendingSpeakTimer = setTimeout(() => {
      pendingSpeakTimer = null;
      startUtterance();
    }, 45);
  } else {
    startUtterance();
  }
}

export function isVoiceRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export async function checkMicrophonePermission(): Promise<PermissionState> {
  if (!isVoiceRecognitionSupported()) return "unavailable";
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }
  try {
    const status = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    if (status.state === "granted") return "granted";
    if (status.state === "denied") return "denied";
    return "unknown";
  } catch {
    return "unknown";
  }
}

export function stopListening(): void {
  recognitionSessionId += 1;
  if (activeRecognition) {
    const rec = activeRecognition;
    activeRecognition = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      // Ignore abort errors when recognition already stopped
    }
  }
}

const CAPTURE_ANALYSE_PHRASES = new Set([
  "sightmate capture and analyse",
  "sightmate capture and analyze",
  "sight mate capture and analyse",
  "sight mate capture and analyze",
  "capture and analyse",
  "capture and analyze",
  "capture & analyse",
  "capture & analyze",
  "take a picture and analyse",
  "take a picture and analyze",
  "take a photo and analyse",
  "take a photo and analyze",
  "describe what is in front of me",
  "describe whats in front of me",
  "what is in front of me",
  "analyse my surroundings",
  "analyze my surroundings",
  "describe my surroundings",
  "describe surroundings",
  "capture and describe",
  "capture",
  "analyse",
  "analyze",
  "describe",
]);

export function parseVoiceCommand(transcript: string): VoiceCommandAction {
  const normalized = transcript
    .toLowerCase()
    .trim()
    .replace(/[,!.?]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\bwhats\b/g, "what is")
    .trim();

  if (CAPTURE_ANALYSE_PHRASES.has(normalized)) {
    return { type: "capture_and_analyse" };
  }

  // Natural variations containing capture + analyse or sightmate + capture
  if (
    (normalized.includes("capture") &&
      (normalized.includes("analy") || normalized.includes("describe"))) ||
    (normalized.includes("sightmate") &&
      (normalized.includes("capture") ||
        normalized.includes("analy") ||
        normalized.includes("surroundings"))) ||
    (normalized.includes("take a") &&
      (normalized.includes("picture") || normalized.includes("photo")) &&
      (normalized.includes("analy") || normalized.includes("describe")))
  ) {
    return { type: "capture_and_analyse" };
  }

  if (
    normalized === "cancel" ||
    normalized === "cancel operation" ||
    normalized === "abort"
  ) {
    return { type: "cancel" };
  }

  if (
    normalized === "stop" ||
    normalized === "stop speaking" ||
    normalized === "stop speech" ||
    normalized === "be quiet" ||
    normalized === "quiet"
  ) {
    return { type: "stop_speech" };
  }

  if (
    normalized === "stop listening" ||
    normalized === "pause listening" ||
    normalized === "mute microphone"
  ) {
    return { type: "stop_listening" };
  }

  if (
    normalized === "repeat" ||
    normalized === "repeat analysis" ||
    normalized === "say that again" ||
    normalized === "repeat description"
  ) {
    return { type: "repeat" };
  }

  if (
    normalized === "full description" ||
    normalized === "hear full description" ||
    normalized === "more detail" ||
    normalized === "more details" ||
    normalized === "read everything" ||
    normalized === "tell me more"
  ) {
    return { type: "full_description" };
  }

  if (normalized === "start camera" || normalized === "open camera") {
    return { type: "start_camera" };
  }

  if (normalized === "stop camera" || normalized === "close camera") {
    return { type: "stop_camera" };
  }

  if (normalized === "help" || normalized === "commands") {
    return { type: "help" };
  }

  return { type: "unrecognised", transcript: transcript.trim() };
}

export function startListening(options: {
  language: string;
  continuous?: boolean;
  onResult: (transcript: string, action: VoiceCommandAction) => void;
  onError: (
    message: string,
    reason: "permission_denied" | "unavailable" | "no_speech" | "other"
  ) => void;
  onEnd: () => void;
}): void {
  const RecognitionCtor =
    typeof window !== "undefined"
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : undefined;

  if (!RecognitionCtor) {
    options.onError(
      "Voice recognition is not supported in this browser. Use the Capture & Analyse button or type a command instead.",
      "unavailable"
    );
    options.onEnd();
    return;
  }

  stopListening();

  const currentSessionId = recognitionSessionId;
  const recognition = new RecognitionCtor();
  recognition.lang = options.language || "en-US";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.continuous = Boolean(options.continuous);

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    if (currentSessionId !== recognitionSessionId) return;
    const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;
    const result = event.results?.[startIdx] ?? event.results?.[event.results.length - 1];
    if (!result || !result.isFinal) return;

    const transcript = result[0]?.transcript?.trim() || "";
    if (!transcript) {
      options.onError(
        "I did not catch a clear command. Try saying: SightMate, capture and analyse.",
        "no_speech"
      );
      return;
    }

    options.onResult(transcript, parseVoiceCommand(transcript));
  };

  recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
    if (currentSessionId !== recognitionSessionId) return;
    if (
      event.error === "not-allowed" ||
      event.error === "service-not-allowed"
    ) {
      options.onError(
        "Microphone permission was denied. Allow microphone access in your browser, or use the text command input or Capture & Analyse button.",
        "permission_denied"
      );
    } else if (event.error === "audio-capture") {
      options.onError(
        "No working microphone was detected. Connect a microphone or use the Capture & Analyse button.",
        "unavailable"
      );
    } else if (event.error === "no-speech") {
      if (!options.continuous) {
        options.onError(
          "No speech was heard. Press Start Voice Listening and say: SightMate, capture and analyse.",
          "no_speech"
        );
      }
    } else if (event.error === "aborted") {
      // Stopped intentionally
    } else {
      options.onError(
        "Voice recognition could not complete. You can type your command or press Capture & Analyse anytime.",
        "other"
      );
    }
  };

  recognition.onend = () => {
    if (activeRecognition === recognition) {
      activeRecognition = null;
    }
    if (currentSessionId !== recognitionSessionId) return;
    options.onEnd();
  };

  activeRecognition = recognition;
  try {
    recognition.start();
  } catch {
    if (activeRecognition === recognition) {
      activeRecognition = null;
    }
    options.onError(
      "Could not start the microphone right now. Check browser permissions or try again.",
      "other"
    );
    options.onEnd();
  }
}
