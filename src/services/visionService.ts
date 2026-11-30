import type { CapturedImage, VisionAnalysisResult } from "../types/sightmate";

export interface VisionAnalyzeRequest {
  media: CapturedImage;
  language: string;
  signal?: AbortSignal;
}

export interface VisionProvider {
  name: string;
  analyze(req: VisionAnalyzeRequest): Promise<VisionAnalysisResult>;
}

export class VisionServiceError extends Error {
  code: string;
  retryable: boolean;

  constructor(message: string, code = "VISION_ERROR", retryable = true) {
    super(message);
    this.name = "VisionServiceError";
    this.code = code;
    this.retryable = retryable;
  }
}

export class GeminiVisionProvider implements VisionProvider {
  name = "Gemini Multimodal Vision";

  async analyze(req: VisionAnalyzeRequest): Promise<VisionAnalysisResult> {
    const timeoutMs = 45000;
    const timeoutController = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);

    const onCallerAbort = () => timeoutController.abort();
    if (req.signal) {
      if (req.signal.aborted) {
        clearTimeout(timer);
        throw new VisionServiceError(
          "Visual analysis was cancelled.",
          "CANCELLED",
          false
        );
      }
      req.signal.addEventListener("abort", onCallerAbort, { once: true });
    }

    let response: Response;
    try {
      response = await fetch("/api/vision/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: timeoutController.signal,
        body: JSON.stringify({
          media: {
            mimeType: req.media.mimeType,
            data: req.media.base64Data,
          },
          language: req.language,
        }),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        if (timedOut) {
          throw new VisionServiceError(
            "Analysis took too long and timed out. Please try again.",
            "TIMEOUT",
            true
          );
        }
        throw new VisionServiceError(
          "Visual analysis was cancelled.",
          "CANCELLED",
          false
        );
      }
      throw new VisionServiceError(
        "Unable to reach the analysis service. Check your internet connection and try again.",
        "NETWORK_ERROR",
        true
      );
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", onCallerAbort);
    }

    let data: { result?: VisionAnalysisResult; error?: string; code?: string } =
      {};
    try {
      data = await response.json();
    } catch {
      throw new VisionServiceError(
        "Received an unreadable response from the server. Please try again.",
        "BAD_RESPONSE",
        true
      );
    }

    if (!response.ok || !data.result) {
      throw new VisionServiceError(
        data.error ||
          "Image analysis failed. Please try capturing a clearer image.",
        data.code || `HTTP_${response.status}`,
        response.status >= 500 || response.status === 429
      );
    }

    return data.result;
  }
}

export const defaultVisionProvider: VisionProvider = new GeminiVisionProvider();

/**
 * Concise spoken summary automatically spoken after each capture analysis.
 */
export function buildSummarySpeech(result: VisionAnalysisResult): string {
  const parts: string[] = ["Analysis complete. Here is what I can see."];

  if (result.scene_overview.trim()) {
    parts.push(result.scene_overview.trim());
  }

  if (result.spatial_description.trim()) {
    parts.push(result.spatial_description.trim());
  }

  if (result.important_observations.trim()) {
    parts.push(result.important_observations.trim());
  }

  return parts.join(" ");
}

/**
 * Full spoken walkthrough reading all populated structured sections.
 */
export function buildFullDescriptionSpeech(
  result: VisionAnalysisResult
): string {
  const parts: string[] = [];

  if (result.scene_overview.trim()) {
    parts.push(`Scene overview: ${result.scene_overview.trim()}`);
  }

  if (result.objects_detected.length > 0) {
    parts.push(`Objects visible: ${result.objects_detected.join(", ")}.`);
  }

  if (result.spatial_description.trim()) {
    parts.push(`Spatial layout: ${result.spatial_description.trim()}`);
  }

  if (result.people_and_activity.trim()) {
    parts.push(`People and activity: ${result.people_and_activity.trim()}`);
  }

  if (result.visible_text.trim()) {
    parts.push(`Visible text: ${result.visible_text.trim()}`);
  }

  if (result.important_observations.trim()) {
    parts.push(
      `Important observations: ${result.important_observations.trim()}`
    );
  }

  return (
    parts.join(" ") ||
    "No detailed visual information was available from this capture."
  );
}
