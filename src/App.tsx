import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Aperture,
  Camera,
  CameraOff,
  CheckCircle2,
  HelpCircle,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Settings,
  Volume2,
  XCircle,
} from "lucide-react";
import type {
  AppStatus,
  CapturedImage,
  PermissionState,
  SpeechSettings,
  TextScale,
  ThemeMode,
  VisionAnalysisResult,
} from "./types/sightmate";
import {
  CameraServiceError,
  captureFrameFromVideo,
  checkCameraPermission,
  isCameraSupported,
  processImageFile,
  revokePreviewUrl,
  startCamera,
  stopCamera,
  waitForVideoReady,
} from "./services/cameraService";
import {
  VisionServiceError,
  buildFullDescriptionSpeech,
  buildSummarySpeech,
  defaultVisionProvider,
} from "./services/visionService";
import {
  checkMicrophonePermission,
  getAvailableVoices,
  getLastSpokenText,
  isVoiceRecognitionSupported,
  parseVoiceCommand,
  playAudioCue,
  speakText,
  startListening,
  stopListening,
  stopSpeaking,
  type VoiceCommandAction,
} from "./services/speechService";
import { AnalysisPanel } from "./components/AnalysisPanel";
import { SettingsModal } from "./components/SettingsModal";
import { HelpModal } from "./components/HelpModal";

const LIMITATION_STATEMENT =
  "SightMate AI provides AI-generated visual descriptions. It may make mistakes and should not replace a white cane, guide dog or established mobility aid. Do not rely on it alone to navigate safely.";

const PERMISSION_LABEL: Record<PermissionState, string> = {
  unknown: "Not requested",
  granted: "Granted",
  denied: "Denied",
  unavailable: "Unavailable",
};

export default function App() {
  // Modals & Preferences
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("minimal");
  const [textScale, setTextScale] = useState<TextScale>("normal");
  const [speechSettings, setSpeechSettings] = useState<SpeechSettings>({
    rate: 1.0,
    voiceURI: "",
    language: "en-US",
    audioCues: true,
    continuousListening: true,
  });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Permissions & Hardware State
  const [micPermission, setMicPermission] =
    useState<PermissionState>("unknown");
  const [cameraPermission, setCameraPermission] =
    useState<PermissionState>("unknown");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [capturedImage, setCapturedImage] = useState<CapturedImage | null>(
    null
  );
  const [previewMode, setPreviewMode] = useState<"live" | "captured">("live");

  // Voice & Analysis Runtime State
  const [status, setStatus] = useState<AppStatus>("idle");
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastHeardTranscript, setLastHeardTranscript] = useState<string>("");
  const [commandInput, setCommandInput] = useState("");
  const [analysisResult, setAnalysisResult] =
    useState<VisionAnalysisResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<(() => void) | null>(
    null
  );
  const [hasSpokenAnything, setHasSpokenAnything] = useState(false);

  // Refs for race-free async operations and unmount cleanup
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const capturedImageRef = useRef<CapturedImage | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const operationLockRef = useRef<boolean>(false);
  const operationGenRef = useRef<number>(0);
  const listeningDesiredRef = useRef<boolean>(false);
  const resumeListeningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const speechSettingsRef = useRef<SpeechSettings>(speechSettings);
  const beginVoiceListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    cameraStreamRef.current = cameraStream;
  }, [cameraStream]);

  useEffect(() => {
    capturedImageRef.current = capturedImage;
  }, [capturedImage]);

  useEffect(() => {
    speechSettingsRef.current = speechSettings;
  }, [speechSettings]);

  // Apply theme & typography scale
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "high-contrast");
    if (theme === "high-contrast") {
      root.classList.add("high-contrast");
    }
  }, [theme]);

  useEffect(() => {
    const scaleMap: Record<TextScale, string> = {
      normal: "1",
      large: "1.15",
      xlarge: "1.3",
    };
    document.documentElement.style.setProperty(
      "--sm-scale",
      scaleMap[textScale]
    );
  }, [textScale]);

  // Load voices & initial permission states (without triggering prompt)
  useEffect(() => {
    const loadVoices = () => setVoices(getAvailableVoices());
    loadVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    }

    void checkMicrophonePermission().then(setMicPermission);
    void checkCameraPermission().then(setCameraPermission);

    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      }
    };
  }, []);

  // Attach live camera stream to <video> whenever it changes or preview switches to live
  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = cameraStream;
      if (cameraStream) {
        videoEl.play().catch(() => {});
      }
    }
  }, [cameraStream, previewMode]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (resumeListeningTimerRef.current) {
        clearTimeout(resumeListeningTimerRef.current);
      }
      listeningDesiredRef.current = false;
      abortRef.current?.abort();
      stopCamera(cameraStreamRef.current);
      revokePreviewUrl(capturedImageRef.current?.previewUrl);
      stopSpeaking();
      stopListening();
    };
  }, []);

  const clearResumeTimer = useCallback(() => {
    if (resumeListeningTimerRef.current) {
      clearTimeout(resumeListeningTimerRef.current);
      resumeListeningTimerRef.current = null;
    }
  }, []);

  const scheduleResumeListening = useCallback(() => {
    clearResumeTimer();
    if (
      !listeningDesiredRef.current ||
      !speechSettingsRef.current.continuousListening ||
      operationLockRef.current
    ) {
      return;
    }
    resumeListeningTimerRef.current = setTimeout(() => {
      resumeListeningTimerRef.current = null;
      if (
        listeningDesiredRef.current &&
        speechSettingsRef.current.continuousListening &&
        !operationLockRef.current
      ) {
        beginVoiceListeningRef.current();
      }
    }, 300);
  }, [clearResumeTimer]);

  const speakNow = useCallback(
    (text: string, options?: { recordAsLast?: boolean; resumeAfter?: boolean }) => {
      const recordAsLast = options?.recordAsLast ?? true;
      const resumeAfter = options?.resumeAfter ?? true;

      // Suspend recognition while speaking so SightMate does not hear itself
      clearResumeTimer();
      stopListening();
      setIsListening(false);
      setHasSpokenAnything(true);

      speakText(
        text,
        speechSettingsRef.current,
        {
          onStart: () => {
            setIsSpeaking(true);
          },
          onEnd: () => {
            setIsSpeaking(false);
            if (resumeAfter) {
              scheduleResumeListening();
            }
          },
          onError: () => {
            setIsSpeaking(false);
            if (resumeAfter) {
              scheduleResumeListening();
            }
          },
        },
        recordAsLast
      );
    },
    [clearResumeTimer, scheduleResumeListening]
  );

  const handleStopSpeech = useCallback(() => {
    stopSpeaking();
    setIsSpeaking(false);
    playAudioCue("stop", speechSettingsRef.current.audioCues);
    scheduleResumeListening();
  }, [scheduleResumeListening]);

  const handleCameraDisconnected = useCallback(() => {
    cameraStreamRef.current = null;
    setCameraStream(null);
    setCameraPermission("unavailable");
    setErrorMessage(
      "The camera was disconnected. Reconnect your camera or upload an image file instead."
    );
    setStatus("error");
    playAudioCue("error", speechSettingsRef.current.audioCues);
    speakNow(
      "The camera was disconnected. Reconnect your camera or upload an image file.",
      { recordAsLast: false }
    );
  }, [speakNow]);

  const ensureCameraStream = useCallback(
    async (gen: number): Promise<MediaStream> => {
      if (cameraStreamRef.current) {
        const activeTracks = cameraStreamRef.current
          .getVideoTracks()
          .filter((t) => t.readyState === "live");
        if (activeTracks.length > 0) {
          return cameraStreamRef.current;
        }
        stopCamera(cameraStreamRef.current);
        cameraStreamRef.current = null;
        setCameraStream(null);
      }

      setStatus("camera_starting");
      setPreviewMode("live");

      const stream = await startCamera(handleCameraDisconnected);
      if (gen !== operationGenRef.current) {
        stopCamera(stream);
        throw new Error("CANCELLED");
      }

      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraPermission("granted");

      // Wait a tick for React to mount/attach <video> if needed
      await new Promise((r) => setTimeout(r, 40));
      if (gen !== operationGenRef.current) {
        throw new Error("CANCELLED");
      }

      if (!videoRef.current) {
        throw new CameraServiceError(
          "Camera preview element is unavailable.",
          "CAPTURE_FAILED"
        );
      }
      videoRef.current.srcObject = stream;
      await waitForVideoReady(videoRef.current, 6000);

      if (gen !== operationGenRef.current) {
        throw new Error("CANCELLED");
      }

      setStatus("camera_ready");
      return stream;
    },
    [handleCameraDisconnected]
  );

  const handleStartCamera = useCallback(async () => {
    if (operationLockRef.current) return;
    operationLockRef.current = true;
    const gen = ++operationGenRef.current;

    setErrorMessage(null);
    setLastRetryAction(null);

    try {
      await ensureCameraStream(gen);
      playAudioCue("success", speechSettingsRef.current.audioCues);
      speakNow(
        "Camera is ready. Say SightMate, capture and analyse, or press Capture and Analyse.",
        { recordAsLast: false }
      );
    } catch (err) {
      if (err instanceof Error && err.message === "CANCELLED") return;
      if (err instanceof CameraServiceError) {
        if (err.code === "PERMISSION_DENIED") {
          setCameraPermission("denied");
          setStatus("camera_permission_required");
        } else if (err.code === "NO_CAMERA" || err.code === "UNSUPPORTED") {
          setCameraPermission("unavailable");
          setStatus("error");
        } else {
          setStatus("error");
        }
        setErrorMessage(err.message);
        playAudioCue("error", speechSettingsRef.current.audioCues);
        speakNow(err.message, { recordAsLast: false });
      } else {
        const msg =
          "Could not start the camera. Check permissions or use the image upload fallback.";
        setErrorMessage(msg);
        setStatus("error");
        playAudioCue("error", speechSettingsRef.current.audioCues);
        speakNow(msg, { recordAsLast: false });
      }
    } finally {
      operationLockRef.current = false;
    }
  }, [ensureCameraStream, speakNow]);

  const handleStopCamera = useCallback(() => {
    stopCamera(cameraStreamRef.current);
    cameraStreamRef.current = null;
    setCameraStream(null);
    if (!operationLockRef.current) {
      setStatus(listeningDesiredRef.current ? "listening" : "idle");
    }
    playAudioCue("stop", speechSettingsRef.current.audioCues);
    speakNow("Camera stopped.", { recordAsLast: false });
  }, [speakNow]);

  const analyseImage = useCallback(
    async (image: CapturedImage, gen: number) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStatus("analysing");
      playAudioCue("processing", speechSettingsRef.current.audioCues);
      speakNow("Image captured. Analysing your surroundings.", {
        recordAsLast: false,
        resumeAfter: false,
      });

      const result = await defaultVisionProvider.analyze({
        media: image,
        language: speechSettingsRef.current.language,
        signal: controller.signal,
      });

      if (gen !== operationGenRef.current) return;

      setAnalysisResult(result);
      setStatus("completed");
      setLastRetryAction(null);
      playAudioCue("success", speechSettingsRef.current.audioCues);

      const spokenSummary = buildSummarySpeech(result);
      speakNow(spokenSummary, { recordAsLast: true, resumeAfter: true });
    },
    [speakNow]
  );

  const handleCaptureAndAnalyse = useCallback(async () => {
    if (operationLockRef.current) {
      return;
    }

    operationLockRef.current = true;
    const gen = ++operationGenRef.current;

    clearResumeTimer();
    stopListening();
    setIsListening(false);
    setErrorMessage(null);
    setLastRetryAction(null);

    try {
      await ensureCameraStream(gen);

      if (!videoRef.current) {
        throw new CameraServiceError(
          "Camera preview is not available for capture.",
          "CAPTURE_FAILED"
        );
      }

      setStatus("capturing");
      playAudioCue("capture", speechSettingsRef.current.audioCues);

      const captured = captureFrameFromVideo(videoRef.current);
      if (gen !== operationGenRef.current) return;

      revokePreviewUrl(capturedImageRef.current?.previewUrl);
      setCapturedImage(captured);
      setPreviewMode("captured");
      setStatus("image_captured");

      await analyseImage(captured, gen);
    } catch (err) {
      if (
        (err instanceof Error && err.message === "CANCELLED") ||
        (err instanceof VisionServiceError && err.code === "CANCELLED")
      ) {
        return;
      }

      if (err instanceof CameraServiceError) {
        if (err.code === "PERMISSION_DENIED") {
          setCameraPermission("denied");
          setStatus("camera_permission_required");
        } else if (err.code === "NO_CAMERA" || err.code === "UNSUPPORTED") {
          setCameraPermission("unavailable");
          setStatus("error");
        } else {
          setStatus("error");
        }
        setErrorMessage(err.message);
        setLastRetryAction(() => () => {
          void handleCaptureAndAnalyse();
        });
        playAudioCue("error", speechSettingsRef.current.audioCues);
        speakNow(err.message, { recordAsLast: false, resumeAfter: true });
        return;
      }

      const msg =
        err instanceof Error
          ? err.message
          : "Visual analysis failed. Please try again.";
      setErrorMessage(msg);
      setStatus("error");

      if (!(err instanceof VisionServiceError) || err.retryable) {
        const snapshot = capturedImageRef.current;
        setLastRetryAction(() => () => {
          if (snapshot) {
            void (async () => {
              if (operationLockRef.current) return;
              operationLockRef.current = true;
              const retryGen = ++operationGenRef.current;
              setErrorMessage(null);
              try {
                await analyseImage(snapshot, retryGen);
              } catch (retryErr) {
                if (
                  retryErr instanceof VisionServiceError &&
                  retryErr.code === "CANCELLED"
                ) {
                  return;
                }
                const retryMsg =
                  retryErr instanceof Error
                    ? retryErr.message
                    : "Visual analysis failed. Please try again.";
                setErrorMessage(retryMsg);
                setStatus("error");
                playAudioCue("error", speechSettingsRef.current.audioCues);
                speakNow(retryMsg, { recordAsLast: false, resumeAfter: true });
              } finally {
                operationLockRef.current = false;
              }
            })();
          } else {
            void handleCaptureAndAnalyse();
          }
        });
      }

      playAudioCue("error", speechSettingsRef.current.audioCues);
      speakNow(msg, { recordAsLast: false, resumeAfter: true });
    } finally {
      operationLockRef.current = false;
    }
  }, [analyseImage, clearResumeTimer, ensureCameraStream, speakNow]);

  const handleFallbackFileSelected = useCallback(
    async (file: File | undefined) => {
      if (!file || operationLockRef.current) return;
      operationLockRef.current = true;
      const gen = ++operationGenRef.current;

      clearResumeTimer();
      stopListening();
      setIsListening(false);
      setErrorMessage(null);
      setLastRetryAction(null);

      try {
        const image = await processImageFile(file);
        if (gen !== operationGenRef.current) return;

        revokePreviewUrl(capturedImageRef.current?.previewUrl);
        setCapturedImage(image);
        setPreviewMode("captured");
        setStatus("image_captured");

        await analyseImage(image, gen);
      } catch (err) {
        if (err instanceof VisionServiceError && err.code === "CANCELLED") {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : "Could not process the selected image.";
        setErrorMessage(msg);
        setStatus("error");
        playAudioCue("error", speechSettingsRef.current.audioCues);
        speakNow(msg, { recordAsLast: false, resumeAfter: true });
      } finally {
        operationLockRef.current = false;
      }
    },
    [analyseImage, clearResumeTimer, speakNow]
  );

  const handleCancelOperation = useCallback(() => {
    operationGenRef.current += 1;
    operationLockRef.current = false;
    abortRef.current?.abort();
    clearResumeTimer();
    stopSpeaking();
    setIsSpeaking(false);
    setStatus("cancelled");
    playAudioCue("stop", speechSettingsRef.current.audioCues);
    speakNow("Cancelled.", { recordAsLast: false, resumeAfter: true });
  }, [clearResumeTimer, speakNow]);

  const handleRepeatSummary = useCallback(() => {
    if (analysisResult) {
      speakNow(buildSummarySpeech(analysisResult), { recordAsLast: true });
      return;
    }
    const last = getLastSpokenText();
    if (last) {
      speakNow(last, { recordAsLast: false });
      return;
    }
    speakNow(
      "There is no analysis to repeat yet. Say SightMate, capture and analyse to begin.",
      { recordAsLast: false }
    );
  }, [analysisResult, speakNow]);

  const handleSpeakFullDescription = useCallback(() => {
    if (!analysisResult) {
      speakNow(
        "No analysis is available yet. Say SightMate, capture and analyse to inspect your surroundings.",
        { recordAsLast: false }
      );
      return;
    }
    speakNow(buildFullDescriptionSpeech(analysisResult), {
      recordAsLast: true,
    });
  }, [analysisResult, speakNow]);

  const handleSpeakHelpSummary = useCallback(() => {
    const msg =
      "Say SightMate, capture and analyse to capture your surroundings and hear a description. You can also say repeat, full description, stop speaking, cancel, start camera, stop camera, or stop listening.";
    speakNow(msg, { recordAsLast: false });
  }, [speakNow]);

  const handleStopListening = useCallback(() => {
    listeningDesiredRef.current = false;
    clearResumeTimer();
    stopListening();
    setIsListening(false);
    if (!operationLockRef.current) {
      setStatus(cameraStreamRef.current ? "camera_ready" : "idle");
    }
    playAudioCue("stop", speechSettingsRef.current.audioCues);
  }, [clearResumeTimer]);

  const executeVoiceAction = useCallback(
    (action: VoiceCommandAction) => {
      switch (action.type) {
        case "capture_and_analyse":
          void handleCaptureAndAnalyse();
          break;
        case "repeat":
          handleRepeatSummary();
          break;
        case "full_description":
          handleSpeakFullDescription();
          break;
        case "stop_speech":
          handleStopSpeech();
          break;
        case "cancel":
          handleCancelOperation();
          break;
        case "start_camera":
          void handleStartCamera();
          break;
        case "stop_camera":
          handleStopCamera();
          break;
        case "stop_listening":
          handleStopListening();
          speakNow("Voice listening stopped.", {
            recordAsLast: false,
            resumeAfter: false,
          });
          break;
        case "help":
          setShowHelp(true);
          handleSpeakHelpSummary();
          break;
        case "unrecognised": {
          const msg = `I heard "${action.transcript}", which is not a recognised command. Say SightMate, capture and analyse, repeat, full description, stop speaking, or help.`;
          setErrorMessage(msg);
          speakNow(msg, { recordAsLast: false, resumeAfter: true });
          break;
        }
      }
    },
    [
      handleCancelOperation,
      handleCaptureAndAnalyse,
      handleRepeatSummary,
      handleSpeakFullDescription,
      handleSpeakHelpSummary,
      handleStartCamera,
      handleStopCamera,
      handleStopListening,
      handleStopSpeech,
      speakNow,
    ]
  );

  const beginVoiceListening = useCallback(() => {
    if (!isVoiceRecognitionSupported()) {
      setMicPermission("unavailable");
      listeningDesiredRef.current = false;
      setIsListening(false);
      const msg =
        "Voice commands are not supported in this browser. Use the Capture and Analyse button or type a command below.";
      setErrorMessage(msg);
      setStatus("error");
      playAudioCue("error", speechSettingsRef.current.audioCues);
      speakNow(msg, { recordAsLast: false, resumeAfter: false });
      return;
    }

    stopSpeaking();
    setIsSpeaking(false);
    setErrorMessage(null);
    setIsListening(true);
    setStatus("listening");

    startListening({
      language: speechSettingsRef.current.language,
      continuous: speechSettingsRef.current.continuousListening,
      onResult: (transcript, action) => {
        setLastHeardTranscript(transcript);
        setMicPermission("granted");
        if (!speechSettingsRef.current.continuousListening) {
          listeningDesiredRef.current = false;
          setIsListening(false);
        }
        executeVoiceAction(action);
      },
      onError: (msg, reason) => {
        setIsListening(false);
        if (reason === "permission_denied") {
          listeningDesiredRef.current = false;
          setMicPermission("denied");
          setStatus("mic_permission_required");
        } else if (reason === "unavailable") {
          listeningDesiredRef.current = false;
          setMicPermission("unavailable");
          setStatus("error");
        } else if (reason === "no_speech") {
          if (!speechSettingsRef.current.continuousListening) {
            listeningDesiredRef.current = false;
            setStatus(cameraStreamRef.current ? "camera_ready" : "idle");
          }
        } else {
          setStatus("error");
        }
        setErrorMessage(msg);
        playAudioCue("error", speechSettingsRef.current.audioCues);
        speakNow(msg, {
          recordAsLast: false,
          resumeAfter:
            reason !== "permission_denied" && reason !== "unavailable",
        });
      },
      onEnd: () => {
        setIsListening(false);
        if (
          listeningDesiredRef.current &&
          speechSettingsRef.current.continuousListening &&
          !operationLockRef.current &&
          !window.speechSynthesis?.speaking
        ) {
          scheduleResumeListening();
          return;
        }
        if (!operationLockRef.current) {
          setStatus((prev) =>
            prev === "listening"
              ? cameraStreamRef.current
                ? "camera_ready"
                : "idle"
              : prev
          );
        }
      },
    });
  }, [executeVoiceAction, scheduleResumeListening, speakNow]);

  useEffect(() => {
    beginVoiceListeningRef.current = beginVoiceListening;
  }, [beginVoiceListening]);

  const handleToggleVoiceListening = useCallback(() => {
    if (isListening || listeningDesiredRef.current) {
      handleStopListening();
      return;
    }

    listeningDesiredRef.current = true;
    playAudioCue("listening", speechSettingsRef.current.audioCues);
    beginVoiceListening();
  }, [beginVoiceListening, handleStopListening, isListening]);

  const handleCommandSubmit = useCallback(() => {
    const raw = commandInput.trim();
    if (!raw) return;
    setCommandInput("");
    setLastHeardTranscript(raw);
    executeVoiceAction(parseVoiceCommand(raw));
  }, [commandInput, executeVoiceAction]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showSettings) {
          setShowSettings(false);
          return;
        }
        if (showHelp) {
          setShowHelp(false);
          return;
        }
        if (operationLockRef.current) {
          handleCancelOperation();
          return;
        }
        handleStopSpeech();
        return;
      }

      if (showSettings || showHelp) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.code === "Space" && tag !== "button" && tag !== "a") {
        e.preventDefault();
        void handleCaptureAndAnalyse();
      } else if (e.key.toLowerCase() === "v") {
        e.preventDefault();
        handleToggleVoiceListening();
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        handleRepeatSummary();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        handleSpeakFullDescription();
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (cameraStreamRef.current) {
          handleStopCamera();
        } else {
          void handleStartCamera();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showSettings,
    showHelp,
    handleCancelOperation,
    handleStopSpeech,
    handleCaptureAndAnalyse,
    handleToggleVoiceListening,
    handleRepeatSummary,
    handleSpeakFullDescription,
    handleStopCamera,
    handleStartCamera,
  ]);

  const statusDisplay = (() => {
    switch (status) {
      case "mic_permission_required":
        return {
          label: "Microphone permission required",
          Icon: MicOff,
          spin: false,
        };
      case "listening":
        return {
          label: 'Listening — Say "SightMate, capture and analyse"',
          Icon: Mic,
          spin: false,
        };
      case "camera_permission_required":
        return {
          label: "Camera permission required",
          Icon: CameraOff,
          spin: false,
        };
      case "camera_starting":
        return {
          label: "Starting camera…",
          Icon: Loader2,
          spin: true,
        };
      case "camera_ready":
        return {
          label: "Camera ready",
          Icon: Camera,
          spin: false,
        };
      case "capturing":
        return {
          label: "Capturing image…",
          Icon: Aperture,
          spin: false,
        };
      case "image_captured":
        return {
          label: "Image captured",
          Icon: CheckCircle2,
          spin: false,
        };
      case "analysing":
        return {
          label: "Analysing surroundings…",
          Icon: Loader2,
          spin: true,
        };
      case "completed":
        return {
          label: isSpeaking ? "Speaking description" : "Analysis complete",
          Icon: isSpeaking ? Volume2 : CheckCircle2,
          spin: false,
        };
      case "cancelled":
        return {
          label: "Operation cancelled",
          Icon: XCircle,
          spin: false,
        };
      case "error":
        return {
          label: "Attention needed",
          Icon: AlertTriangle,
          spin: false,
        };
      case "idle":
      default:
        return {
          label: isSpeaking ? "Speaking" : "Ready",
          Icon: isSpeaking ? Volume2 : CheckCircle2,
          spin: false,
        };
    }
  })();

  const StatusIcon = statusDisplay.Icon;
  const isBusy =
    status === "camera_starting" ||
    status === "capturing" ||
    status === "analysing";
  const showUploadFallback =
    cameraPermission === "denied" ||
    cameraPermission === "unavailable" ||
    !isCameraSupported();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--sm-bg)] text-[var(--sm-text)]">
      <a href="#main-workspace" className="skip-link">
        Skip to main workspace
      </a>

      {/* Minimalist Top Bar */}
      <header className="border-b border-[var(--sm-border)] bg-[var(--sm-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <span className="text-lg sm:text-xl font-extrabold tracking-tight">
              SightMate AI
            </span>
            <span className="hidden sm:inline text-xs font-medium tracking-[0.06em] uppercase text-[var(--sm-text-muted)]">
              Voice-First Visual Intelligence
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="min-h-[42px] px-3.5 py-2 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface)] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[var(--sm-surface-muted)] transition-colors whitespace-nowrap"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
              <span>Help</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Open accessibility and voice settings"
              className="min-h-[42px] px-3.5 py-2 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="main-workspace"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8"
      >
        {/* Editorial Hero + Primary Voice-First Actions */}
        <section
          aria-labelledby="hero-heading"
          className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
        >
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
              Speak · Capture · Analyse · Understand
            </p>
            <h1
              id="hero-heading"
              className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] text-balance"
            >
              Understand your surroundings through voice.
            </h1>
            <p className="text-base text-[var(--sm-text-muted)] leading-relaxed">
              Say{" "}
              <strong className="font-semibold text-[var(--sm-text)]">
                &ldquo;SightMate, capture and analyse&rdquo;
              </strong>{" "}
              to activate the camera, capture a frame, and hear a structured
              description of what is in front of you.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleToggleVoiceListening}
              aria-pressed={isListening}
              className={`min-h-[54px] px-6 py-3 rounded-md font-semibold text-base inline-flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap ${
                isListening
                  ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)] ring-2 ring-[var(--sm-focus)] ring-offset-2"
                  : "border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] text-[var(--sm-text)] hover:bg-[var(--sm-surface-muted)]"
              }`}
            >
              {isListening ? (
                <MicOff className="w-5 h-5 shrink-0" aria-hidden="true" />
              ) : (
                <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {isListening ? "Stop Listening" : "Start Voice Listening"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCaptureAndAnalyse()}
              disabled={isBusy}
              className="min-h-[54px] px-6 py-3 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] font-semibold text-base inline-flex items-center justify-center gap-2.5 hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity whitespace-nowrap"
            >
              <Aperture className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Capture &amp; Analyse</span>
            </button>

            {isBusy && (
              <button
                type="button"
                onClick={handleCancelOperation}
                className="min-h-[54px] px-5 py-3 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--sm-surface-muted)] whitespace-nowrap"
              >
                <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </section>

        {/* System Status & Permission Bar */}
        <section
          aria-label="System state and hardware permissions"
          className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 text-sm sm:text-base font-semibold"
          >
            <StatusIcon
              className={`w-5 h-5 shrink-0 ${
                statusDisplay.spin ? "animate-spin" : ""
              }`}
              aria-hidden="true"
            />
            <span>{statusDisplay.label}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-[var(--sm-text-muted)]">
            <div>
              <span className="uppercase tracking-[0.08em] font-semibold">
                Mic:{" "}
              </span>
              <span className="font-mono text-[var(--sm-text)]">
                {isListening ? "Listening" : PERMISSION_LABEL[micPermission]}
              </span>
            </div>
            <div>
              <span className="uppercase tracking-[0.08em] font-semibold">
                Camera:{" "}
              </span>
              <span className="font-mono text-[var(--sm-text)]">
                {cameraStream ? "Active" : PERMISSION_LABEL[cameraPermission]}
              </span>
            </div>
            {lastHeardTranscript && (
              <div className="max-w-xs truncate">
                <span className="uppercase tracking-[0.08em] font-semibold">
                  Heard:{" "}
                </span>
                <span className="text-[var(--sm-text)]">
                  &ldquo;{lastHeardTranscript}&rdquo;
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Error / Permission Recovery Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--sm-danger-border)] bg-[var(--sm-danger-bg)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="w-5 h-5 shrink-0 mt-0.5 text-[var(--sm-danger)]"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                <p className="text-sm sm:text-base font-semibold text-[var(--sm-text)]">
                  Action requires attention
                </p>
                <p className="text-sm text-[var(--sm-text-muted)] leading-relaxed">
                  {errorMessage}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 shrink-0">
              {lastRetryAction && (
                <button
                  type="button"
                  onClick={lastRetryAction}
                  className="min-h-[42px] px-4 py-2 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
              {showUploadFallback && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[42px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <ImagePlus className="w-4 h-4" aria-hidden="true" />
                  <span>Upload Image Instead</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Primary 2-Column Visual + Intelligence Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Camera Preview / Captured Image + Controls */}
          <div className="lg:col-span-5 space-y-6">
            <section
              aria-labelledby="camera-section-heading"
              className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
                    Visual Frame
                  </p>
                  <h2
                    id="camera-section-heading"
                    className="mt-0.5 text-lg font-bold"
                  >
                    {previewMode === "captured" && capturedImage
                      ? "Captured Frame"
                      : "Live Camera"}
                  </h2>
                </div>

                {cameraStream && capturedImage && (
                  <div
                    role="group"
                    aria-label="Switch visual view"
                    className="inline-flex rounded-md border border-[var(--sm-border)] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewMode("live")}
                      aria-pressed={previewMode === "live"}
                      className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                        previewMode === "live"
                          ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)]"
                          : "bg-[var(--sm-surface)] text-[var(--sm-text-muted)] hover:text-[var(--sm-text)]"
                      }`}
                    >
                      Live
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode("captured")}
                      aria-pressed={previewMode === "captured"}
                      className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                        previewMode === "captured"
                          ? "bg-[var(--sm-accent)] text-[var(--sm-accent-text)]"
                          : "bg-[var(--sm-surface)] text-[var(--sm-text-muted)] hover:text-[var(--sm-text)]"
                      }`}
                    >
                      Captured
                    </button>
                  </div>
                )}
              </div>

              <div className="relative w-full aspect-[4/3] rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] overflow-hidden flex items-center justify-center">
                {previewMode === "captured" && capturedImage ? (
                  <img
                    src={capturedImage.previewUrl}
                    alt={`Captured surroundings frame: ${capturedImage.label}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : cameraStream ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    aria-label="Live camera preview"
                    className="w-full h-full object-cover"
                  />
                ) : capturedImage ? (
                  <img
                    src={capturedImage.previewUrl}
                    alt={`Captured surroundings frame: ${capturedImage.label}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-6 text-center max-w-xs space-y-2.5">
                    <Camera
                      className="w-8 h-8 mx-auto text-[var(--sm-text-muted)]"
                      aria-hidden="true"
                    />
                    <p className="text-base font-semibold">Camera on standby</p>
                    <p className="text-sm text-[var(--sm-text-muted)] leading-relaxed">
                      The camera starts automatically when you say
                      &ldquo;SightMate, capture and analyse&rdquo;, or when you
                      press Start Camera.
                    </p>
                  </div>
                )}

                {/* Hidden video mount so camera can capture even while captured preview is shown */}
                {cameraStream && previewMode === "captured" && (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="sr-only"
                  />
                )}
              </div>

              {capturedImage && (
                <p className="text-xs font-mono text-[var(--sm-text-muted)]">
                  Latest capture: {capturedImage.label}
                  {capturedImage.width && capturedImage.height
                    ? ` · ${capturedImage.width}×${capturedImage.height}`
                    : ""}
                </p>
              )}

              {/* Hidden fallback upload input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label="Upload an image file for visual analysis"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleFallbackFileSelected(file);
                }}
              />

              {/* Secondary Camera & Fallback Controls */}
              <div className="flex flex-wrap gap-2.5 pt-1">
                {cameraStream ? (
                  <button
                    type="button"
                    onClick={handleStopCamera}
                    className="flex-1 min-h-[46px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--sm-surface-muted)] whitespace-nowrap"
                  >
                    <CameraOff className="w-4 h-4" aria-hidden="true" />
                    <span>Stop Camera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleStartCamera()}
                    disabled={isBusy}
                    className="flex-1 min-h-[46px] px-4 py-2 rounded-md border border-[var(--sm-border-strong)] bg-[var(--sm-surface)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--sm-surface-muted)] disabled:opacity-45 whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Start Camera</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                  className="min-h-[46px] px-4 py-2 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:border-[var(--sm-border-strong)] disabled:opacity-45 whitespace-nowrap"
                >
                  <ImagePlus className="w-4 h-4" aria-hidden="true" />
                  <span>Upload Image</span>
                </button>
              </div>
            </section>

            {/* Accessible Text Command Fallback */}
            <section
              aria-labelledby="text-command-heading"
              className="rounded-lg border border-[var(--sm-border)] bg-[var(--sm-surface)] p-6 space-y-3"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sm-text-muted)]">
                  Accessible Fallback
                </p>
                <h2
                  id="text-command-heading"
                  className="mt-0.5 text-base font-bold"
                >
                  Type a Command
                </h2>
              </div>
              <p className="text-sm text-[var(--sm-text-muted)]">
                Try &ldquo;capture and analyse&rdquo;, &ldquo;repeat&rdquo;,
                &ldquo;full description&rdquo;, or &ldquo;stop speaking&rdquo;.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCommandSubmit();
                }}
                className="flex gap-2.5"
              >
                <label htmlFor="text-command-input" className="sr-only">
                  Type a voice command
                </label>
                <input
                  id="text-command-input"
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder="SightMate, capture and analyse"
                  className="flex-1 min-h-[46px] px-3.5 py-2 rounded-md border border-[var(--sm-border)] bg-[var(--sm-surface-muted)] text-sm text-[var(--sm-text)] placeholder:text-[var(--sm-text-muted)]"
                />
                <button
                  type="submit"
                  disabled={!commandInput.trim()}
                  className="min-h-[46px] px-4 py-2 rounded-md bg-[var(--sm-accent)] text-[var(--sm-accent-text)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>Run</span>
                </button>
              </form>
            </section>
          </div>

          {/* Right Column: Structured 6-Section Analysis Output */}
          <div className="lg:col-span-7">
            <AnalysisPanel
              status={status}
              result={analysisResult}
              isSpeaking={isSpeaking}
              errorMessage={errorMessage}
              onRetry={lastRetryAction}
              onRepeatSummary={handleRepeatSummary}
              onSpeakFullDescription={handleSpeakFullDescription}
              onStopSpeech={handleStopSpeech}
              onCancelAnalysis={handleCancelOperation}
            />
          </div>
        </div>
      </main>

      {/* Footer Safety & Privacy Statement */}
      <footer className="border-t border-[var(--sm-border)] bg-[var(--sm-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 flex flex-col md:flex-row md:items-center justify-between gap-4 text-sm text-[var(--sm-text-muted)]">
          <p className="max-w-3xl leading-relaxed">{LIMITATION_STATEMENT}</p>
          <p className="text-xs font-mono shrink-0">
            In-memory only · Zero raw image storage
          </p>
        </div>
      </footer>

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        theme={theme}
        onThemeChange={setTheme}
        textScale={textScale}
        onTextScaleChange={setTextScale}
        speechSettings={speechSettings}
        onSpeechSettingsChange={setSpeechSettings}
        voices={voices}
        onTestSpeech={() =>
          speakNow(
            "SightMate voice output is active and ready. Say SightMate, capture and analyse to describe your surroundings.",
            { recordAsLast: false }
          )
        }
        onReplayLast={handleRepeatSummary}
        hasLastSpoken={hasSpokenAnything || Boolean(analysisResult)}
      />

      <HelpModal
        isOpen={showHelp}
        onClose={() => setShowHelp(false)}
        onSpeakHelp={handleSpeakHelpSummary}
      />
    </div>
  );
}
