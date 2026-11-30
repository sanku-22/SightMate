import { useEffect, useRef } from "react";
import { X, Volume2 } from "lucide-react";

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSpeakHelp: () => void;
}

const KEYBOARD_SHORTCUTS = [
  { key: "Space", action: "Capture frame & analyse surroundings" },
  { key: "V", action: "Start or stop voice listening" },
  { key: "R", action: "Repeat the last spoken summary" },
  { key: "F", action: "Hear the full structured description" },
  { key: "C", action: "Start or stop the live camera" },
  { key: "Escape", action: "Stop speaking, cancel active analysis, or close dialog" },
];

const VOICE_COMMANDS = [
  {
    phrase: '"SightMate, capture and analyse"',
    effect: "Activates camera if needed, captures a frame, and describes it aloud",
  },
  {
    phrase: '"Capture and analyse"',
    effect: "Captures a fresh frame and explains your surroundings",
  },
  {
    phrase: '"Describe what is in front of me"',
    effect: "Captures and reads out the scene overview and key spatial layout",
  },
  {
    phrase: '"Full description"',
    effect: "Speaks every populated section of the latest analysis",
  },
  {
    phrase: '"Repeat"',
    effect: "Repeats the last spoken response",
  },
  {
    phrase: '"Stop speaking"',
    effect: "Stops text-to-speech immediately",
  },
  {
    phrase: '"Cancel"',
    effect: "Cancels an in-progress capture or analysis request",
  },
  {
    phrase: '"Start camera" / "Stop camera"',
    effect: "Manually turns your device camera on or off",
  },
  {
    phrase: '"Stop listening"',
    effect: "Turns off continuous microphone listening",
  },
];

export function HelpModal({ isOpen, onClose, onSpeakHelp }: HelpModalProps) {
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
      aria-labelledby="help-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] text-[var(--sm-text)] p-6 sm:p-8 shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--sm-border)] pb-4 mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
              Reference Guide
            </p>
            <h2 id="help-title" className="text-2xl font-bold mt-0.5">
              Voice Commands &amp; Shortcuts
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-[var(--sm-border)] hover:bg-[var(--sm-surface-muted)] transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mb-6">
          <button
            type="button"
            onClick={onSpeakHelp}
            className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-90"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            <span>Hear Commands Aloud</span>
          </button>
        </div>

        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-3">
              Voice Commands
            </h3>
            <ul className="divide-y divide-[var(--sm-border)] border border-[var(--sm-border)] rounded-md overflow-hidden">
              {VOICE_COMMANDS.map((cmd) => (
                <li
                  key={cmd.phrase}
                  className="px-4 py-3 bg-[var(--sm-surface-muted)] space-y-0.5"
                >
                  <p className="font-semibold text-sm sm:text-base text-[var(--sm-text)]">
                    {cmd.phrase}
                  </p>
                  <p className="text-sm text-[var(--sm-text-muted)]">
                    {cmd.effect}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--sm-text-muted)] mb-3">
              Keyboard Shortcuts
            </h3>
            <ul className="divide-y divide-[var(--sm-border)] border border-[var(--sm-border)] rounded-md overflow-hidden">
              {KEYBOARD_SHORTCUTS.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-4 px-4 py-3 bg-[var(--sm-surface-muted)]"
                >
                  <span className="text-sm sm:text-base">{item.action}</span>
                  <kbd className="font-mono text-xs font-semibold px-2.5 py-1 rounded border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] shrink-0">
                    {item.key}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="mt-7 flex justify-end border-t border-[var(--sm-border)] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-6 py-2.5 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] font-semibold text-sm hover:opacity-90"
          >
            Close Help
          </button>
        </div>
      </div>
    </div>
  );
}
