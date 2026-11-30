import { Loader2, RotateCcw, Square, Volume2, XCircle } from "lucide-react";
import type { AppStatus, VisionAnalysisResult } from "../types/sightmate";

interface AnalysisPanelProps {
  status: AppStatus;
  result: VisionAnalysisResult | null;
  isSpeaking: boolean;
  errorMessage: string | null;
  onRetry: (() => void) | null;
  onRepeatSummary: () => void;
  onSpeakFullDescription: () => void;
  onStopSpeech: () => void;
  onCancelAnalysis: () => void;
}

export function AnalysisPanel({
  status,
  result,
  isSpeaking,
  errorMessage,
  onRetry,
  onRepeatSummary,
  onSpeakFullDescription,
  onStopSpeech,
  onCancelAnalysis,
}: AnalysisPanelProps) {
  const isAnalysing = status === "analysing";

  return (
    <section
      aria-labelledby="analysis-heading"
      aria-live="polite"
      className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] p-6 sm:p-8 space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--sm-border)] pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
            Structured Description
          </p>
          <h2
            id="analysis-heading"
            className="mt-1 text-xl sm:text-2xl font-bold tracking-tight"
          >
            Surroundings Report
          </h2>
        </div>

        {result && !isAnalysing && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onRepeatSummary}
              className="min-h-[44px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[var(--sm-surface-muted)] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Repeat Summary</span>
            </button>
            <button
              type="button"
              onClick={onSpeakFullDescription}
              className="min-h-[44px] px-4 py-2 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>Hear Full Description</span>
            </button>
            {isSpeaking && (
              <button
                type="button"
                onClick={onStopSpeech}
                className="min-h-[44px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface-muted)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <Square className="w-4 h-4" aria-hidden="true" />
                <span>Stop Speech</span>
              </button>
            )}
          </div>
        )}
      </div>

      {isAnalysing ? (
        <div className="py-8 space-y-4">
          <div className="flex items-center gap-3">
            <Loader2
              className="w-5 h-5 animate-spin text-[var(--sm-text)]"
              aria-hidden="true"
            />
            <p className="text-lg font-semibold">
              Analysing captured surroundings…
            </p>
          </div>
          <p className="text-sm sm:text-base text-[var(--sm-text-muted)] max-w-xl leading-relaxed">
            SightMate is examining the captured frame and will speak the
            summary automatically as soon as it is ready.
          </p>
          <button
            type="button"
            onClick={onCancelAnalysis}
            className="min-h-[44px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[var(--sm-surface-muted)] transition-colors"
          >
            <XCircle className="w-4 h-4" aria-hidden="true" />
            <span>Cancel Analysis</span>
          </button>
        </div>
      ) : status === "cancelled" && !result ? (
        <div className="py-6 space-y-2">
          <p className="text-lg font-semibold">Operation cancelled</p>
          <p className="text-sm sm:text-base text-[var(--sm-text-muted)]">
            Say &ldquo;SightMate, capture and analyse&rdquo; or press Capture
            &amp; Analyse whenever you are ready to try again.
          </p>
        </div>
      ) : errorMessage && !result ? (
        <div className="py-4 space-y-4">
          <div className="space-y-1.5">
            <p className="text-lg font-semibold">Analysis could not complete</p>
            <p className="text-sm sm:text-base text-[var(--sm-text-muted)] leading-relaxed">
              {errorMessage}
            </p>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-5 py-2.5 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Retry Analysis</span>
            </button>
          )}
        </div>
      ) : result ? (
        <div className="divide-y divide-[var(--sm-border)]">
          {/* 1. Scene Overview */}
          <div className="pb-5 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
              Scene Overview
            </h3>
            <p className="text-lg sm:text-xl font-medium leading-relaxed text-[var(--sm-text)]">
              {result.scene_overview}
            </p>
          </div>

          {/* 2. Objects Detected */}
          {result.objects_detected.length > 0 && (
            <div className="py-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
                Objects Detected
              </h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-base">
                {result.objects_detected.map((obj, idx) => (
                  <li
                    key={`${obj}-${idx}`}
                    className="flex items-baseline gap-2.5 text-[var(--sm-text)]"
                  >
                    <span
                      className="font-mono text-xs text-[var(--sm-text-muted)] shrink-0"
                      aria-hidden="true"
                    >
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 3. Spatial Description */}
          {result.spatial_description && (
            <div className="py-5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
                Spatial Description
              </h3>
              <p className="text-base leading-relaxed text-[var(--sm-text)]">
                {result.spatial_description}
              </p>
            </div>
          )}

          {/* 4. People and Activity */}
          {result.people_and_activity && (
            <div className="py-5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
                People and Activity
              </h3>
              <p className="text-base leading-relaxed text-[var(--sm-text)]">
                {result.people_and_activity}
              </p>
            </div>
          )}

          {/* 5. Visible Text */}
          {result.visible_text && (
            <div className="py-5 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
                Visible Text
              </h3>
              <pre className="whitespace-pre-wrap font-mono text-sm sm:text-base leading-relaxed p-4 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] text-[var(--sm-text)]">
                {result.visible_text}
              </pre>
            </div>
          )}

          {/* 6. Important Observations */}
          {result.important_observations && (
            <div className="pt-5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--sm-text-muted)]">
                Important Observations
              </h3>
              <p className="text-base leading-relaxed text-[var(--sm-text)]">
                {result.important_observations}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="py-8 space-y-3">
          <p className="text-lg font-semibold text-[var(--sm-text)]">
            No surroundings analysed yet
          </p>
          <p className="text-sm sm:text-base text-[var(--sm-text-muted)] max-w-xl leading-relaxed">
            Press{" "}
            <strong className="font-semibold text-[var(--sm-text)]">
              Start Voice Listening
            </strong>{" "}
            and say &ldquo;SightMate, capture and analyse&rdquo;, or press{" "}
            <strong className="font-semibold text-[var(--sm-text)]">
              Capture &amp; Analyse
            </strong>{" "}
            to capture a frame from your camera.
          </p>
        </div>
      )}
    </section>
  );
}
