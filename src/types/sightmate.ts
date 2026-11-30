export type AppStatus =
  | "idle"
  | "mic_permission_required"
  | "listening"
  | "camera_permission_required"
  | "camera_starting"
  | "camera_ready"
  | "capturing"
  | "image_captured"
  | "analysing"
  | "completed"
  | "error"
  | "cancelled";

export type PermissionState = "unknown" | "granted" | "denied" | "unavailable";

export type ThemeMode = "minimal" | "high-contrast";

export type TextScale = "normal" | "large" | "xlarge";

export interface VisionAnalysisResult {
  scene_overview: string;
  objects_detected: string[];
  spatial_description: string;
  people_and_activity: string;
  visible_text: string;
  important_observations: string;
}

export interface CapturedImage {
  mimeType: string;
  base64Data: string;
  previewUrl: string;
  label: string;
  width?: number;
  height?: number;
}

export interface SpeechSettings {
  rate: number;
  voiceURI: string;
  language: string;
  audioCues: boolean;
  continuousListening: boolean;
}
