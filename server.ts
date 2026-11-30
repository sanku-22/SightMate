import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { GenerateContentResponse } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL_ID = "gemini-4-hydrogen";
const FALLBACK_MODEL_ID = "gemini-3.1-flash-lite";

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BASE64_CHARS = 18 * 1024 * 1024;

const SIGHTMATE_SYSTEM_INSTRUCTION = `You are SightMate AI, a calm, precise visual assistance engine for blind and visually impaired users.
Your purpose is to describe only what is genuinely visible in the provided image so the user can understand their surroundings.

Strict rules:
- Describe only details clearly supported by the image. Never invent objects, text, people, or locations.
- Lead with the most helpful overall context in plain, natural spoken language (no markdown, no bullet symbols, no emojis).
- Prioritise: general surroundings, important objects, people when visible, furniture and obstacles, doors/windows/openings, visible text, relative positions (left, right, centre, foreground, background, near, far only when supported), and relevant environmental details.
- Express uncertainty clearly whenever something is blurry, dark, cropped, or incomplete.
- Distinguish visible evidence ("I can see...") from uncertain interpretation ("It appears to be...").
- Never identify real people by name or guess their intentions.
- Never claim an area is safe or free of obstacles based on a single image, and never pretend to know exact distances.
- Never claim SightMate can guarantee safe navigation.
- Do not include fabricated confidence scores, object coordinates, or detection metrics.
- Leave optional fields empty ("") or empty arrays ([]) if there is no relevant information in the image rather than forcing filler content.`;

interface AnalyzeRequestBody {
  media?: {
    mimeType?: string;
    data?: string;
  };
  language?: string;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function stripMarkdown(val: unknown): string {
  if (typeof val !== "string") return "";
  return val
    .replace(/[*_`#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeAnalysisResult(raw: unknown) {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const objects_detected = Array.isArray(obj.objects_detected)
    ? obj.objects_detected
        .map((item) => stripMarkdown(item))
        .filter((item) => item.length > 0)
        .slice(0, 15)
    : [];

  const visible_text =
    typeof obj.visible_text === "string"
      ? obj.visible_text.replace(/[*_`#]+/g, "").trim()
      : "";

  const scene_overview =
    stripMarkdown(obj.scene_overview) ||
    "I could not determine a clear overview from this image.";

  return {
    scene_overview,
    objects_detected,
    spatial_description: stripMarkdown(obj.spatial_description),
    people_and_activity: stripMarkdown(obj.people_and_activity),
    visible_text,
    important_observations: stripMarkdown(obj.important_observations),
  };
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  buildParams: (
    modelId: string,
    thinkingLevel: ThinkingLevel
  ) => Parameters<GoogleGenAI["models"]["generateContent"]>[0]
): Promise<GenerateContentResponse> {
  const attempts: Array<{
    modelId: string;
    thinkingLevel: ThinkingLevel;
    delayBeforeMs: number;
  }> = [
    {
      modelId: PRIMARY_MODEL_ID,
      thinkingLevel: ThinkingLevel.LOW,
      delayBeforeMs: 0,
    },
    {
      modelId: PRIMARY_MODEL_ID,
      thinkingLevel: ThinkingLevel.LOW,
      delayBeforeMs: 1200,
    },
    {
      modelId: FALLBACK_MODEL_ID,
      thinkingLevel: ThinkingLevel.MINIMAL,
      delayBeforeMs: 400,
    },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (attempt.delayBeforeMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayBeforeMs));
    }
    try {
      return await ai.models.generateContent(
        buildParams(attempt.modelId, attempt.thinkingLevel)
      );
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("503") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("DEADLINE_EXCEEDED") ||
        msg.includes("404") ||
        msg.includes("NOT_FOUND");
      if (!isRetryable || i === attempts.length - 1) {
        throw err;
      }
      console.warn(
        `[SightMate] Attempt ${i + 1} (${attempt.modelId}) failed: ${msg}. Retrying...`
      );
    }
  }
  throw lastError;
}

function parseJsonSafely(rawText: string): unknown {
  let cleaned = rawText.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("INVALID_JSON");
  }
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: "24mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    const aiConfigured = Boolean(getAiClient());
    res.json({ ok: true, aiConfigured, model: PRIMARY_MODEL_ID });
  });

  app.post("/api/vision/analyze", async (req: Request, res: Response) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini AI service is not configured. Please verify GEMINI_API_KEY in Settings > Secrets.",
          code: "API_KEY_MISSING",
        });
        return;
      }

      const body = (req.body || {}) as AnalyzeRequestBody;
      const mimeType = body.media?.mimeType?.trim() || "";
      const base64Data = body.media?.data?.trim() || "";
      const language = body.language?.trim() || "English";

      if (!mimeType || !base64Data) {
        res.status(400).json({
          error: "No captured image was provided for analysis.",
          code: "MISSING_MEDIA",
        });
        return;
      }

      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({
          error: `Unsupported image format (${mimeType}). Please capture a JPEG, PNG, or WEBP image.`,
          code: "UNSUPPORTED_MEDIA_TYPE",
        });
        return;
      }

      if (base64Data.length < 100) {
        res.status(400).json({
          error:
            "The captured image appears empty or corrupted. Please try capturing again.",
          code: "CORRUPT_IMAGE",
        });
        return;
      }

      if (base64Data.length > MAX_BASE64_CHARS) {
        res.status(413).json({
          error:
            "The image payload is too large. Please try capturing at a standard resolution.",
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }

      const promptText = `Analyse this captured camera image for a blind or visually impaired user in ${language}.
Provide clear, natural, honest visual information across the structured fields:
1. scene_overview: A concise spoken overview of the surroundings (2-3 plain sentences). If blurry, dark, or incomplete, clearly state that limitation.
2. objects_detected: List only important visible objects (simple names without scores or coordinates).
3. spatial_description: Describe relative positions of visible objects using left, right, centre, foreground, background, near, or far only when supported by the image.
4. people_and_activity: Describe visible people and observable activities without guessing identities or intentions. Leave empty string "" if no people are visible.
5. visible_text: Extract any readable text in reading order, marking unclear words as "[unclear]". Leave empty string "" if no text is visible.
6. important_observations: Highlight visible obstacles, doors, openings, lighting conditions, or uncertainties. Never claim the space is safe or state exact distances.`;

      const response = await callGeminiWithRetry(
        ai,
        (modelId, thinkingLevel) => ({
          model: modelId,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
              {
                text: promptText,
              },
            ],
          },
          config: {
            systemInstruction: SIGHTMATE_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel },
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                scene_overview: {
                  type: Type.STRING,
                  description:
                    "Concise natural spoken overview of the surroundings.",
                },
                objects_detected: {
                  type: Type.ARRAY,
                  description:
                    "List of important visible objects, without scores or coordinates.",
                  items: { type: Type.STRING },
                },
                spatial_description: {
                  type: Type.STRING,
                  description:
                    "Relative positions of important objects using left, right, centre, foreground, background, near, far.",
                },
                people_and_activity: {
                  type: Type.STRING,
                  description:
                    "Observable people and activities without guessing identity or intentions, or empty string if none.",
                },
                visible_text: {
                  type: Type.STRING,
                  description:
                    "Readable text extracted in reading order with [unclear] for illegible words, or empty string if none.",
                },
                important_observations: {
                  type: Type.STRING,
                  description:
                    "Relevant visual details including obstacles, doors, openings, or uncertainty/blur limitations.",
                },
              },
              required: [
                "scene_overview",
                "objects_detected",
                "spatial_description",
                "people_and_activity",
                "visible_text",
                "important_observations",
              ],
            },
          },
        })
      );

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({
          error:
            "The AI vision service returned an empty response. Please try capturing again.",
          code: "EMPTY_AI_RESPONSE",
        });
        return;
      }

      let parsed: unknown;
      try {
        parsed = parseJsonSafely(rawText);
      } catch {
        res.status(502).json({
          error:
            "The vision response could not be read cleanly. Please try again.",
          code: "INVALID_AI_JSON",
        });
        return;
      }

      const validated = sanitizeAnalysisResult(parsed);
      res.json({ result: validated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[SightMate /api/vision/analyze error]:", msg);

      if (msg.includes("403") || msg.includes("PERMISSION_DENIED")) {
        res.status(403).json({
          error:
            "Permission denied by the AI service. Please verify your API key in Settings > Secrets.",
          code: "PERMISSION_DENIED",
        });
        return;
      }
      if (msg.includes("400") || msg.includes("API_KEY_INVALID")) {
        res.status(400).json({
          error:
            "The AI request or image format was rejected. Please try capturing a clearer image.",
          code: "API_KEY_INVALID",
        });
        return;
      }
      if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
        res.status(429).json({
          error:
            "The AI service is temporarily busy. Please wait a few seconds and try again.",
          code: "RATE_LIMITED",
        });
        return;
      }

      res.status(500).json({
        error:
          "Unable to complete image analysis right now. Check your network connection and try again.",
        code: "ANALYSIS_FAILED",
      });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SightMate AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start SightMate AI server:", err);
  process.exit(1);
});
