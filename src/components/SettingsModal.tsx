import { useEffect, useRef } from "react";
import { X, Volume2, RotateCcw } from "lucide-react";
import type { SpeechSettings, TextScale, ThemeMode } from "../types/sightmate";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  textScale: TextScale;
  onTextScaleChange: (scale: TextScale) => void;
  speechSettings: SpeechSettings;
  onSpeechSettingsChange: (next: SpeechSettings) => void;
  voices: SpeechSynthesisVoice[];
  onTestSpeech: () => void;
  onReplayLast: () => void;
  hasLastSpoken: boolean;
}

const LANGUAGES = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es-ES", label: "Spanish" },
  { code: "fr-FR", label: "French" },
  { code: "de-DE", label: "German" },
  { code: "hi-IN", label: "Hindi" },
  { code: "ja-JP", label: "Japanese" },
];

export function SettingsModal({
  isOpen,
  onClose,
  theme,
  onThemeChange,
  textScale,
  onTextScaleChange,
  speechSettings,
  onSpeechSettingsChange,
  voices,
  onTestSpeech,
  onReplayLast,
  hasLastSpoken,
}: SettingsModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      closeBtnRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] text-[var(--sm-text)] p-6 sm:p-8 shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--sm-border)] pb-4 mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
              Preferences
            </p>
            <h2 id="settings-title" className="text-2xl font-bold mt-0.5">
              Accessibility &amp; Voice Settings
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-[var(--sm-border)] hover:bg-[var(--sm-surface-muted)] transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-6">
          {/* Display Contrast Theme */}
          <fieldset>
            <legend className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-2.5">
              Display Contrast
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  { id: "minimal", label: "Minimal Neutral (Default)" },
                  { id: "high-contrast", label: "High Contrast (Black & Gold)" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={theme === option.id}
                  onClick={() => onThemeChange(option.id)}
                  className={`min-h-[48px] px-4 py-2.5 rounded-md border text-sm font-semibold transition-colors whitespace-nowrap ${
                    theme === option.id
                      ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)] border-[var(--sm-accent)]"
                      : "bg-[var(--sm-surface-muted)] text-[var(--sm-text)] border-[var(--sm-border)] hover:border-[var(--sm-border-strong)]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Text Scale */}
          <fieldset>
            <legend className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-2.5">
              Text Size
            </legend>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { id: "normal", label: "Standard" },
                  { id: "large", label: "Large" },
                  { id: "xlarge", label: "Extra Large" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={textScale === option.id}
                  onClick={() => onTextScaleChange(option.id)}
                  className={`min-h-[48px] px-3 py-2.5 rounded-md border text-sm font-semibold transition-colors whitespace-nowrap ${
                    textScale === option.id
                      ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)] border-[var(--sm-accent)]"
                      : "bg-[var(--sm-surface-muted)] text-[var(--sm-text)] border-[var(--sm-border)] hover:border-[var(--sm-border-strong)]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Speech Rate */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="speech-rate-slider"
                className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)]"
              >
                Speaking Speed
              </label>
              <span className="font-mono text-sm font-semibold">
                {speechSettings.rate.toFixed(1)}x
              </span>
            </div>
            <input
              id="speech-rate-slider"
              type="range"
              min="0.6"
              max="2.0"
              step="0.1"
              value={speechSettings.rate}
              onChange={(e) =>
                onSpeechSettingsChange({
                  ...speechSettings,
                  rate: parseFloat(e.target.value),
                })
              }
              className="w-full h-2.5 accent-[var(--sm-accent)] cursor-pointer"
            />
            <div className="flex justify-between text-xs text-[var(--sm-text-muted)] mt-1">
              <span>Slower (0.6x)</span>
              <span>Normal (1.0x)</span>
              <span>Faster (2.0x)</span>
            </div>
          </div>

          {/* Language & Voice */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="speech-language-select"
                className="block text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-2"
              >
                Spoken Language
              </label>
              <select
                id="speech-language-select"
                value={speechSettings.language}
                onChange={(e) =>
                  onSpeechSettingsChange({
                    ...speechSettings,
                    language: e.target.value,
                  })
                }
                className="w-full min-h-[48px] px-3 py-2 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] text-[var(--sm-text)] text-sm"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="speech-voice-select"
                className="block text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-2"
              >
                Speech Voice
              </label>
              <select
                id="speech-voice-select"
                value={speechSettings.voiceURI}
                onChange={(e) =>
                  onSpeechSettingsChange({
                    ...speechSettings,
                    voiceURI: e.target.value,
                  })
                }
                className="w-full min-h-[48px] px-3 py-2 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] text-[var(--sm-text)] text-sm"
              >
                <option value="">System Default Voice</option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 p-4 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)]">
              <div>
                <p className="font-semibold text-base">
                  Continuous Voice Command Mode
                </p>
                <p className="text-sm text-[var(--sm-text-muted)]">
                  Automatically resume listening after SightMate finishes
                  speaking a description.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={speechSettings.continuousListening}
                onClick={() =>
                  onSpeechSettingsChange({
                    ...speechSettings,
                    continuousListening: !speechSettings.continuousListening,
                  })
                }
                className={`min-h-[44px] px-4 py-2 rounded-md border font-semibold text-sm transition-colors whitespace-nowrap shrink-0 ${
                  speechSettings.continuousListening
                    ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)] border-[var(--sm-accent)]"
                    : "bg-[var(--sm-surface)] text-[var(--sm-text)] border-[var(--sm-border)]"
                }`}
              >
                {speechSettings.continuousListening ? "On" : "Off"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 p-4 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)]">
              <div>
                <p className="font-semibold text-base">Audio Cues &amp; Chimes</p>
                <p className="text-sm text-[var(--sm-text-muted)]">
                  Play brief non-verbal tones when listening starts, capturing,
                  or finishing.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={speechSettings.audioCues}
                onClick={() =>
                  onSpeechSettingsChange({
                    ...speechSettings,
                    audioCues: !speechSettings.audioCues,
                  })
                }
                className={`min-h-[44px] px-4 py-2 rounded-md border font-semibold text-sm transition-colors whitespace-nowrap shrink-0 ${
                  speechSettings.audioCues
                    ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)] border-[var(--sm-accent)]"
                    : "bg-[var(--sm-surface)] text-[var(--sm-text)] border-[var(--sm-border)]"
                }`}
              >
                {speechSettings.audioCues ? "On" : "Off"}
              </button>
            </div>
          </div>

          {/* Speech Test & Replay */}
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onTestSpeech}
              className="flex-1 min-h-[48px] px-5 py-2.5 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--sm-surface-muted)]"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Test Voice</span>
            </button>
            <button
              type="button"
              onClick={onReplayLast}
              disabled={!hasLastSpoken}
              className="flex-1 min-h-[48px] px-5 py-2.5 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--sm-surface-muted)] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Replay Last Response</span>
            </button>
          </div>
        </div>

        <div className="mt-7 flex justify-end border-t border-[var(--sm-border)] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-6 py-2.5 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] font-semibold text-sm hover:opacity-90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
