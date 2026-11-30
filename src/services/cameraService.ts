import type { CapturedImage, PermissionState } from "../types/sightmate";

const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.85;
const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export class CameraServiceError extends Error {
  code:
    | "UNSUPPORTED"
    | "PERMISSION_DENIED"
    | "NO_CAMERA"
    | "CAMERA_BUSY"
    | "INVALID_FILE"
    | "FILE_TOO_LARGE"
    | "CAPTURE_FAILED"
    | "TIMEOUT";

  constructor(message: string, code: CameraServiceError["code"]) {
    super(message);
    this.name = "CameraServiceError";
    this.code = code;
  }
}

export function isCameraSupported(): boolean {
  return Boolean(
    typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

export async function checkCameraPermission(): Promise<PermissionState> {
  if (!isCameraSupported()) return "unavailable";
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }
  try {
    const status = await navigator.permissions.query({
      name: "camera" as PermissionName,
    });
    if (status.state === "granted") return "granted";
    if (status.state === "denied") return "denied";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Requests user camera explicitly. Never called silently on page load.
 */
export async function startCamera(
  onDisconnected?: () => void
): Promise<MediaStream> {
  if (!isCameraSupported()) {
    throw new CameraServiceError(
      "Camera access is not supported in this browser. You can upload an image file as a fallback.",
      "UNSUPPORTED"
    );
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    if (onDisconnected) {
      for (const track of stream.getVideoTracks()) {
        track.onended = () => {
          onDisconnected();
        };
      }
    }

    return stream;
  } catch (err) {
    const domErr = err as DOMException | undefined;
    const name = domErr?.name || "";

    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      throw new CameraServiceError(
        "Camera permission was denied. Allow camera access in your browser settings, or upload an image file instead.",
        "PERMISSION_DENIED"
      );
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      throw new CameraServiceError(
        "No camera was detected on this device. Connect a camera or upload an image file instead.",
        "NO_CAMERA"
      );
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      throw new CameraServiceError(
        "Your camera is currently busy in another application. Close other camera apps and try again.",
        "CAMERA_BUSY"
      );
    }

    throw new CameraServiceError(
      "Unable to start the camera. Check your camera connection and permissions.",
      "CAPTURE_FAILED"
    );
  }
}

/**
 * Fully stops all video tracks so the hardware camera shuts off immediately.
 */
export function stopCamera(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

/**
 * Waits until the attached <video> element is actively producing non-zero frames.
 */
export async function waitForVideoReady(
  videoEl: HTMLVideoElement,
  timeoutMs = 6000
): Promise<void> {
  const isReady = () =>
    videoEl.readyState >= 2 &&
    videoEl.videoWidth > 0 &&
    videoEl.videoHeight > 0;

  if (isReady()) {
    if (videoEl.paused) {
      await videoEl.play().catch(() => {});
    }
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      videoEl.removeEventListener("loadeddata", check);
      videoEl.removeEventListener("canplay", check);
      videoEl.removeEventListener("playing", check);
      clearTimeout(timer);
      clearInterval(poller);
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Give the camera sensor ~150ms to expose the first real frame
      setTimeout(resolve, 150);
    };

    const check = () => {
      if (isReady()) {
        if (videoEl.paused) {
          videoEl.play().catch(() => {});
        }
        finish();
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new CameraServiceError(
          "The camera took too long to become ready. Please try again.",
          "TIMEOUT"
        )
      );
    }, timeoutMs);

    const poller = setInterval(check, 80);

    videoEl.addEventListener("loadeddata", check);
    videoEl.addEventListener("canplay", check);
    videoEl.addEventListener("playing", check);
    videoEl.play().catch(() => {});
  });
}

function isFrameCompletelyBlank(
  source: HTMLVideoElement | HTMLImageElement,
  width: number,
  height: number
): boolean {
  try {
    const sampleCanvas = document.createElement("canvas");
    const sampleSize = 24;
    sampleCanvas.width = sampleSize;
    sampleCanvas.height = sampleSize;
    const sampleCtx = sampleCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!sampleCtx || width <= 0 || height <= 0) return false;

    sampleCtx.drawImage(source, 0, 0, sampleSize, sampleSize);
    const { data } = sampleCtx.getImageData(0, 0, sampleSize, sampleSize);

    let maxChannel = 0;
    let minChannel = 255;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = Math.max(r, g, b);
      if (lum > maxChannel) maxChannel = lum;
      if (Math.min(r, g, b) < minChannel) minChannel = Math.min(r, g, b);
    }

    // Pure zero black across all sampled pixels usually means an uninitialized sensor
    return maxChannel === 0 && minChannel === 0;
  } catch {
    return false;
  }
}

function resizeCanvasImage(
  source: HTMLVideoElement | HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number
): { base64Data: string; dataUrl: string; width: number; height: number } {
  if (!naturalWidth || !naturalHeight) {
    throw new CameraServiceError(
      "Could not read image dimensions for capture.",
      "CAPTURE_FAILED"
    );
  }

  if (isFrameCompletelyBlank(source, naturalWidth, naturalHeight)) {
    throw new CameraServiceError(
      "The captured frame was completely black or empty. Make sure the camera lens is uncovered and try again.",
      "CAPTURE_FAILED"
    );
  }

  const scale = Math.min(
    1,
    MAX_IMAGE_DIMENSION / Math.max(naturalWidth, naturalHeight)
  );
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new CameraServiceError(
      "Browser graphics context unavailable for image capture.",
      "CAPTURE_FAILED"
    );
  }

  ctx.drawImage(source, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const base64Data = dataUrl.split(",")[1] || "";

  if (!base64Data || base64Data.length < 100) {
    throw new CameraServiceError(
      "Captured frame data was empty. Please try capturing again.",
      "CAPTURE_FAILED"
    );
  }

  return { base64Data, dataUrl, width, height };
}

/**
 * Captures a single still frame from an active video element.
 */
export function captureFrameFromVideo(
  videoEl: HTMLVideoElement
): CapturedImage {
  if (
    !videoEl ||
    videoEl.readyState < 2 ||
    videoEl.videoWidth === 0 ||
    videoEl.videoHeight === 0
  ) {
    throw new CameraServiceError(
      "The camera feed is not ready yet. Wait a moment and try again.",
      "CAPTURE_FAILED"
    );
  }

  const { base64Data, dataUrl, width, height } = resizeCanvasImage(
    videoEl,
    videoEl.videoWidth,
    videoEl.videoHeight
  );

  return {
    mimeType: "image/jpeg",
    base64Data,
    previewUrl: dataUrl,
    width,
    height,
    label: `Camera capture (${new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })})`,
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new CameraServiceError(
          "Could not decode this image file. Please choose a JPG, PNG, or WEBP file.",
          "INVALID_FILE"
        )
      );
    img.src = src;
  });
}

/**
 * Accessible fallback for environments where live camera is unavailable or denied.
 */
export async function processImageFile(file: File): Promise<CapturedImage> {
  const normalizedType = file.type.toLowerCase();
  const ext = file.name.toLowerCase().split(".").pop() || "";
  const isAllowedByExt = ["jpg", "jpeg", "png", "webp"].includes(ext);

  if (
    !ALLOWED_IMAGE_TYPES.has(normalizedType) &&
    !normalizedType.startsWith("image/") &&
    !isAllowedByExt
  ) {
    throw new CameraServiceError(
      "Unsupported image format. Please choose a JPG, PNG, or WEBP photo.",
      "INVALID_FILE"
    );
  }

  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new CameraServiceError(
      "This image exceeds 20 MB. Please choose a smaller photo.",
      "FILE_TOO_LARGE"
    );
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const { base64Data, dataUrl, width, height } = resizeCanvasImage(
      img,
      img.naturalWidth,
      img.naturalHeight
    );

    return {
      mimeType: "image/jpeg",
      base64Data,
      previewUrl: dataUrl,
      width,
      height,
      label: file.name || "Uploaded image",
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function revokePreviewUrl(url?: string | null): void {
  if (url && url.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}
