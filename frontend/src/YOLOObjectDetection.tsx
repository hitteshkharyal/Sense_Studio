import {
  Camera,
  CheckCircle2,
  CircleStop,
  Maximize2,
  Minimize2,
  Image,
  LoaderCircle,
  RefreshCw,
  ScanSearch,
  Upload,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InferenceSession } from "onnxruntime-web/wasm";
import {
  useVisitorAnalytics,
  VisitorAnalyticsPanel,
} from "./VisitorAnalytics";
import {
  decodeYOLOXOutput,
  prepareYOLOXInput,
  type ObjectDetection,
} from "./yolo";

export type DetectionMode = "objects" | "people" | "crowd" | "greeting";

const MODEL_URL =
  "https://huggingface.co/skillsafe-ai/yolox-nano/resolve/8e308810ede488f742901a4ac597dc7796798e46/yolox_nano.onnx";
const MODEL_SIZE_LABEL = "3.7 MB";

type ModelState = "idle" | "loading" | "ready";
type Activity = "image" | "camera" | null;

function defaultVoice(voices: SpeechSynthesisVoice[]) {
  const englishIndia = voices.filter((voice) =>
    /^en[-_]in$/i.test(voice.lang),
  );
  const english = voices.filter((voice) => /^en[-_]/i.test(voice.lang));
  const likelyFemale = (voice: SpeechSynthesisVoice) =>
    /female|woman|zira|samantha|veena|heera|priya|neerja/i.test(voice.name);

  return (
    englishIndia.find(likelyFemale) ??
    englishIndia[0] ??
    english.find(likelyFemale) ??
    english[0] ??
    voices[0]
  );
}

export default function YOLOObjectDetection({
  mode = "objects",
}: {
  mode?: DetectionMode;
}) {
  const [modelState, setModelState] = useState<ModelState>("idle");
  const [activity, setActivity] = useState<Activity>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [detections, setDetections] = useState<ObjectDetection[]>([]);
  const [hasRun, setHasRun] = useState(false);
  const [threshold, setThreshold] = useState(0.35);
  const [error, setError] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [liveStatus, setLiveStatus] = useState("Camera is off");
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [welcomeMessage, setWelcomeMessage] = useState(
    () => localStorage.getItem("sense_studio_welcome_message") || "Welcome! We're glad you're here.",
  );
  const [autoGreet, setAutoGreet] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const [greetingStatus, setGreetingStatus] = useState("");
  const speechIdRef = useRef(0);
  const sessionRef = useRef<InferenceSession | null>(null);
  const sessionPromiseRef = useRef<Promise<InferenceSession> | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inferenceBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const speakGreeting = useCallback(() => {
    const text = welcomeMessage.trim();
    if (!text) {
      setError("Enter a welcome message before testing or enabling auto-greet.");
      return;
    }
    if (!("speechSynthesis" in window)) {
      setError("This browser does not support built-in speech synthesis.");
      return;
    }
    const utteranceId = ++speechIdRef.current;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = voices.find((item) => item.voiceURI === selectedVoiceURI);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = "en-IN";
    }
    utterance.rate = 0.94;
    utterance.pitch = 1.08;
    utterance.volume = 1;
    utterance.onend = () => {
      if (speechIdRef.current === utteranceId) setGreetingStatus("Welcome message finished.");
    };
    utterance.onerror = (event) => {
      if (
        speechIdRef.current === utteranceId &&
        event.error !== "canceled" &&
        event.error !== "interrupted"
      ) {
        setError(`Speech playback failed: ${event.error}.`);
      }
    };
    setError("");
    setGreetingStatus("Speaking welcome message…");
    try {
      window.speechSynthesis.speak(utterance);
    } catch (speechError) {
      setError(
        speechError instanceof Error
          ? speechError.message
          : "Could not start speech playback.",
      );
    }
  }, [selectedVoiceURI, voices, welcomeMessage]);

  const handleArrival = useCallback(
    (people: number) => {
      if (mode !== "greeting") return;
      if (autoGreet) speakGreeting();
      setGreetingStatus(
        autoGreet
          ? `Welcoming ${people} ${people === 1 ? "person" : "people"}.`
          : `${people} ${people === 1 ? "person" : "people"} detected.`,
      );
    },
    [autoGreet, mode, speakGreeting],
  );

  const loadModel = useCallback(async () => {
    if (sessionRef.current) return sessionRef.current;
    if (sessionPromiseRef.current) return sessionPromiseRef.current;

    setModelState("loading");
    setError("");
    const modelPromise = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(MODEL_URL, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      if (!mountedRef.current) {
        await session.release();
        throw new Error("The detector closed before its model finished loading.");
      }
      if (session.inputNames.length === 0 || session.outputNames.length === 0) {
        await session.release();
        throw new Error("The downloaded model does not have a usable input/output.");
      }
      sessionRef.current = session;
      if (mountedRef.current) setModelState("ready");
      return session;
    })();

    sessionPromiseRef.current = modelPromise;
    try {
      return await modelPromise;
    } catch (loadError) {
      sessionPromiseRef.current = null;
      if (mountedRef.current) {
        setModelState("idle");
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the object detection model.",
        );
      }
      throw loadError;
    }
  }, []);

  const runInference = useCallback(
    async (
      source: CanvasImageSource,
      width: number,
      height: number,
      currentThreshold: number,
    ) => {
      if (inferenceBusyRef.current) return [];
      inferenceBusyRef.current = true;
      try {
        const session = await loadModel();
        const { data, scale } = prepareYOLOXInput(source, width, height);
        const ort = await import("onnxruntime-web/wasm");
        const tensor = new ort.Tensor("float32", data, [1, 3, 416, 416]);
        const outputs = await session.run({
          [session.inputNames[0]]: tensor,
        });
        const output = outputs[session.outputNames[0]]?.data;
        if (!(output instanceof Float32Array)) {
          throw new Error("The object detection model returned invalid results.");
        }
        return decodeYOLOXOutput(
          output,
          width,
          height,
          scale,
          currentThreshold,
        );
      } finally {
        inferenceBusyRef.current = false;
      }
    },
    [loadModel],
  );

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
    setLiveStatus("Camera is off");
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      speechIdRef.current++;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) void session.release();
    };
  }, []);

  useEffect(() => {
    if (mode !== "greeting" || !("speechSynthesis" in window)) return;
    const updateVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      setVoices(availableVoices);
      setSelectedVoiceURI((current) =>
        current && availableVoices.some((voice) => voice.voiceURI === current)
          ? current
          : defaultVoice(availableVoices)?.voiceURI ?? "",
      );
    };
    updateVoices();
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices);
    return () =>
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices);
  }, [mode]);

  useEffect(() => {
    if (mode !== "greeting") return;
    try {
      localStorage.setItem("sense_studio_welcome_message", welcomeMessage);
    } catch (storageError) {
      setError(
        storageError instanceof Error
          ? `Could not save the welcome message: ${storageError.message}`
          : "Could not save the welcome message.",
      );
    }
  }, [mode, welcomeMessage]);

  useEffect(() => {
    const updateFullscreen = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      setStageSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch((playError: unknown) => {
      if (mountedRef.current) {
        setError(
          playError instanceof Error
            ? playError.message
            : "Could not start the camera preview.",
        );
        stopCamera();
      }
    });
  }, [cameraActive, stopCamera]);

  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const predict = async () => {
      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        timer = setTimeout(predict, 250);
        return;
      }
      try {
        const result = await runInference(
          video,
          video.videoWidth,
          video.videoHeight,
          threshold,
        );
        if (cancelled) return;
        setDetections(result);
        setHasRun(true);
        const relevantCount =
          mode === "objects"
            ? result.length
            : result.filter((detection) => detection.label === "person").length;
        const unit =
          mode === "objects"
            ? relevantCount === 1
              ? "object"
              : "objects"
            : relevantCount === 1
              ? "person"
              : "people";
        setLiveStatus(
          `${relevantCount} ${unit} detected · live`,
        );
        timer = setTimeout(predict, mode === "greeting" ? 200 : 450);
      } catch (inferenceError) {
        if (!cancelled) {
          setError(
            inferenceError instanceof Error
              ? inferenceError.message
              : "Live detection stopped unexpectedly.",
          );
          stopCamera();
        }
      }
    };

    timer = setTimeout(predict, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cameraActive, mode, runInference, stopCamera, threshold]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleImageSelection = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file to detect objects.");
      return;
    }
    stopCamera();
    setError("");
    setDetections([]);
    setHasRun(false);
    setActivity("image");
    setPreviewUrl(URL.createObjectURL(file));
  };

  const detectImage = async () => {
    const image = imageRef.current;
    if (!image || !image.complete || image.naturalWidth === 0) {
      setError("The selected image is not ready yet. Choose it again and retry.");
      return;
    }
    setError("");
    setActivity("image");
    try {
      const result = await runInference(
        image,
        image.naturalWidth,
        image.naturalHeight,
        threshold,
      );
      setDetections(result);
      setHasRun(true);
    } catch (inferenceError) {
      setError(
        inferenceError instanceof Error
          ? inferenceError.message
          : "Could not detect objects in this image.",
      );
    } finally {
      setActivity(null);
    }
  };

  const startCamera = async () => {
    setError("");
    setActivity("camera");
    try {
      await loadModel();
      if (!mountedRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is not available in this browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "environment" },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setDetections([]);
      setHasRun(false);
      setLiveStatus("Starting live detection…");
      setCameraActive(true);
    } catch (cameraError) {
      if (mountedRef.current) {
        setError(
          cameraError instanceof Error
            ? cameraError.message
            : "Could not start the camera.",
        );
        stopCamera();
      }
    } finally {
      if (mountedRef.current) setActivity(null);
    }
  };

  const visibleDetections =
    mode === "objects"
      ? detections
      : detections.filter((detection) => detection.label === "person");
  const visitorAnalytics = useVisitorAnalytics(
    `sense_studio_visits_${mode}`,
    visibleDetections.length,
    cameraActive,
    mode === "crowd" || mode === "greeting",
    handleArrival,
  );
  const uniqueClasses = new Set(
    visibleDetections.map((detection) => detection.label),
  );
  const config = {
    objects: {
      eyebrow: "LIVE AI · MODULE 01",
      title: "YOLO Object Detection",
      description:
        "Find and label everyday objects in an image or live camera view. Everything is processed in your browser.",
      resultTitle: "Detected objects",
      countLabel: "objects",
      singularLabel: "object",
    },
    people: {
      eyebrow: "LIVE AI · MODULE 02",
      title: "Person Detection",
      description:
        "Detect and highlight people in an image or live camera view. Processing stays in your browser.",
      resultTitle: "People detected",
      countLabel: "people",
      singularLabel: "person",
    },
    crowd: {
      eyebrow: "LIVE AI · MODULE 03",
      title: "Crowd Counter",
      description:
        "Count people in view and track hourly visitor estimates locally on this device.",
      resultTitle: "People in view",
      countLabel: "people",
      singularLabel: "person",
    },
    greeting: {
      eyebrow: "LIVE AI · MODULE 04",
      title: "Greeter",
      description:
        "Greet arrivals automatically, count visitors, and review hourly activity. Camera processing stays on this device.",
      resultTitle: "People in view",
      countLabel: "people",
      singularLabel: "person",
    },
  }[mode];

  const toggleFullscreen = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) {
        await document.exitFullscreen();
      } else {
        await stage.requestFullscreen();
      }
    } catch (fullscreenError) {
      setError(
        fullscreenError instanceof Error
          ? `Could not change fullscreen mode: ${fullscreenError.message}`
          : "Could not change fullscreen mode.",
      );
    }
  };

  return (
    <div className="yolo-page">
      <div className="yolo-heading">
        <div>
          <div className="yolo-eyebrow">
            <ScanSearch size={16} aria-hidden="true" />
            <span>{config.eyebrow}</span>
          </div>
          <h1>{config.title}</h1>
          <p>{config.description}</p>
        </div>
        <div className={`yolo-model-badge is-${modelState}`}>
          {modelState === "loading" ? (
            <LoaderCircle className="is-spinning" size={16} aria-hidden="true" />
          ) : modelState === "ready" ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <span className="yolo-status-dot" />
          )}
          <span>
            {modelState === "ready"
              ? "Model ready"
              : modelState === "loading"
                ? "Loading model"
                : "Ready to load"}
          </span>
        </div>
      </div>

      <div className="yolo-workspace">
        <section className="yolo-panel yolo-input-panel" aria-label="Detection input">
          <div className="yolo-panel-heading">
            <div>
              <span className="yolo-step">01</span>
              <h2>Choose your input</h2>
            </div>
            <span className="yolo-private-tag">Private · on-device</span>
          </div>

          <input
            ref={fileInputRef}
            className="yolo-file-input"
            type="file"
            accept="image/*"
            aria-label="Choose an image"
            onChange={(event) => handleImageSelection(event.target.files?.[0])}
          />
          <div className="yolo-action-row">
            <button
              className="yolo-button yolo-button-primary"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={activity !== null}
            >
              <Upload size={17} aria-hidden="true" />
              Choose image
            </button>
            {cameraActive ? (
              <button
                className="yolo-button yolo-button-secondary"
                type="button"
                onClick={stopCamera}
              >
                <CircleStop size={17} aria-hidden="true" />
                Stop camera
              </button>
            ) : (
              <button
                className="yolo-button yolo-button-secondary"
                type="button"
                onClick={startCamera}
                disabled={activity !== null}
              >
                {activity === "camera" ? (
                  <LoaderCircle className="is-spinning" size={17} aria-hidden="true" />
                ) : (
                  <Camera size={17} aria-hidden="true" />
                )}
                Live camera
              </button>
            )}
          </div>

          {mode === "greeting" && (
            <div className="greeter-controls">
              <label htmlFor="greeter-welcome-message">ON-SCREEN WELCOME MESSAGE</label>
              <textarea
                id="greeter-welcome-message"
                maxLength={500}
                value={welcomeMessage}
                onChange={(event) => {
                  setWelcomeMessage(event.target.value);
                  setError("");
                  setGreetingStatus("");
                }}
                placeholder="Welcome! We're glad you're here."
              />
              <div className="greeter-options">
                <label className="greeter-auto-toggle">
                  <input
                    type="checkbox"
                    checked={autoGreet}
                    onChange={(event) => setAutoGreet(event.target.checked)}
                  />
                  <span>Automatically speak when people arrive</span>
                </label>
                <button
                  className="yolo-button yolo-button-secondary"
                  type="button"
                  onClick={speakGreeting}
                  disabled={!welcomeMessage.trim()}
                >
                  <Volume2 size={16} aria-hidden="true" />
                  Test voice
                </button>
              </div>
              <label className="greeter-voice-label" htmlFor="greeter-voice">
                DEVICE VOICE
              </label>
              <select
                id="greeter-voice"
                value={selectedVoiceURI}
                onChange={(event) => setSelectedVoiceURI(event.target.value)}
                disabled={voices.length === 0}
              >
                {voices.length === 0 ? (
                  <option value="">Loading device voices…</option>
                ) : (
                  voices.map((voice) => (
                    <option key={voice.voiceURI} value={voice.voiceURI}>
                      {voice.name} · {voice.lang}
                    </option>
                  ))
                )}
              </select>
              {greetingStatus && (
                <p className="greeter-status" role="status">{greetingStatus}</p>
              )}
            </div>
          )}

          <div className="yolo-threshold">
            <div className="yolo-threshold-label">
              <label htmlFor="yolo-threshold">Confidence threshold</label>
              <output htmlFor="yolo-threshold">{Math.round(threshold * 100)}%</output>
            </div>
            <input
              id="yolo-threshold"
              type="range"
              min="10"
              max="80"
              step="5"
              value={Math.round(threshold * 100)}
              onChange={(event) => setThreshold(Number(event.target.value) / 100)}
            />
            <div className="yolo-range-hints">
              <span>More detections</span>
              <span>Higher certainty</span>
            </div>
          </div>

          <div className="yolo-model-note">
            <Image size={17} aria-hidden="true" />
            <p>
              First run downloads the {MODEL_SIZE_LABEL} YOLOX-nano model. It
              recognizes 80 common object classes.
            </p>
          </div>
          <p className="yolo-privacy-note">
            Camera frames and images stay on this device; they are not sent to
            the Sense Studio server. Visitor totals are saved locally in this browser.
          </p>
        </section>

        <section className="yolo-panel yolo-preview-panel" aria-label="Detection preview">
          <div className="yolo-panel-heading">
            <div>
              <span className="yolo-step">02</span>
              <h2>Preview &amp; results</h2>
            </div>
            {cameraActive && (
              <span className="yolo-live-indicator">
                <span />
                LIVE
              </span>
            )}
          </div>

          <div
            ref={stageRef}
            className={`yolo-stage ${cameraActive ? "is-live" : ""}`}
          >
            {cameraActive ? (
              <video
                ref={videoRef}
                className="yolo-media"
                autoPlay
                muted
                playsInline
                aria-label="Live camera preview"
              />
            ) : previewUrl ? (
              <img
                ref={imageRef}
                className="yolo-media"
                src={previewUrl}
                alt={`Selected image for ${
                  mode === "objects"
                    ? "object detection"
                    : mode === "people"
                      ? "person detection"
                      : mode === "greeting"
                        ? "visitor greeting"
                        : "crowd counting"
                }`}
                onLoad={() => {
                  if (activity === "image") setActivity(null);
                }}
                onError={() => {
                  setActivity(null);
                  setError("This image could not be opened by your browser.");
                }}
              />
            ) : (
              <div className="yolo-empty-state">
                <span className="yolo-empty-icon">
                  <ScanSearch size={25} aria-hidden="true" />
                </span>
                <strong>Your preview appears here</strong>
                <span>Choose an image or start your camera to begin.</span>
              </div>
            )}
            {cameraActive && liveStatus !== "Camera is off" && (
              <div className="yolo-live-status">{liveStatus}</div>
            )}
            <button
              className="yolo-fullscreen-button"
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? "Exit fullscreen preview" : "Show fullscreen preview"}
              title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? (
                <Minimize2 size={17} aria-hidden="true" />
              ) : (
                <Maximize2 size={17} aria-hidden="true" />
              )}
            </button>
            {mode === "greeting" && cameraActive && welcomeMessage.trim() && (
              <div className="greeter-welcome-overlay" aria-live="polite">
                {welcomeMessage.trim()}
              </div>
            )}
            {(cameraActive || previewUrl) &&
              visibleDetections.map((detection, index) => {
                const stageWidth =
                  cameraActive
                    ? videoRef.current?.videoWidth ?? 0
                    : imageRef.current?.naturalWidth ?? 0;
                const stageHeight =
                  cameraActive
                    ? videoRef.current?.videoHeight ?? 0
                    : imageRef.current?.naturalHeight ?? 0;
                if (!stageWidth || !stageHeight) return null;
                const stageBounds = stageSize;
                if (!stageBounds.width || !stageBounds.height) return null;
                const scale = Math.min(
                  stageBounds.width / stageWidth,
                  stageBounds.height / stageHeight,
                );
                const leftOffset = (stageBounds.width - stageWidth * scale) / 2;
                const topOffset = (stageBounds.height - stageHeight * scale) / 2;
                return (
                  <div
                    className="yolo-box"
                    key={`${detection.classId}-${index}`}
                    style={{
                      left: `${((leftOffset + detection.x * scale) / stageBounds.width) * 100}%`,
                      top: `${((topOffset + detection.y * scale) / stageBounds.height) * 100}%`,
                      width: `${(detection.width * scale / stageBounds.width) * 100}%`,
                      height: `${(detection.height * scale / stageBounds.height) * 100}%`,
                    }}
                  >
                    <span>
                      {detection.label} {Math.round(detection.confidence * 100)}%
                    </span>
                  </div>
                );
              })}
          </div>

          {previewUrl && !cameraActive && (
            <button
              className="yolo-button yolo-button-primary yolo-detect-button"
              type="button"
              onClick={detectImage}
              disabled={activity !== null}
            >
              {activity === "image" ? (
                <LoaderCircle className="is-spinning" size={17} aria-hidden="true" />
              ) : (
                <ScanSearch size={17} aria-hidden="true" />
              )}
              {activity === "image"
                ? "Detecting…"
                : mode === "objects"
                  ? "Detect objects"
                  : mode === "people"
                    ? "Detect people"
                    : "Count people"}
            </button>
          )}

          <div className="yolo-results" aria-live="polite">
            <div className="yolo-results-heading">
              <div>
                <h3>{config.resultTitle}</h3>
                <span>
                  {mode === "crowd" ? (
                    <strong className="yolo-crowd-count">
                      {visibleDetections.length}
                    </strong>
                  ) : (
                    <>
                      {visibleDetections.length}{" "}
                      {visibleDetections.length === 1
                        ? config.singularLabel
                        : config.countLabel}
                      {uniqueClasses.size > 0 && ` · ${uniqueClasses.size} classes`}
                    </>
                  )}
                </span>
              </div>
              {(detections.length > 0 || error) && (
                <button
                  type="button"
                  className="yolo-clear-button"
                  onClick={() => {
                    setDetections([]);
                    setHasRun(false);
                    setError("");
                  }}
                  aria-label="Clear detection results"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {mode === "crowd" && (
              <p className="yolo-crowd-note">
                Live counts show people visible in the current frame. Visit analytics
                count people once at the start of each arrival; a 1.4-second clear
                period re-arms the counter. Occlusion can affect estimates.
              </p>
            )}
            {error && <p className="yolo-error" role="alert">{error}</p>}
            {visibleDetections.length > 0 ? (
              <div className="yolo-detection-list">
                {visibleDetections.map((detection, index) => (
                  <div
                    className="yolo-detection-row"
                    key={`${detection.classId}-${index}`}
                  >
                    <span className="yolo-detection-marker" />
                    <span>{detection.label}</span>
                    <span className="yolo-detection-confidence">
                      {Math.round(detection.confidence * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            ) : !error ? (
              <p className="yolo-results-empty">
                {hasRun
                  ? mode === "objects"
                    ? "No objects were found above this confidence threshold. Try lowering it."
                    : "No people were found above this confidence threshold. Try lowering it."
                  : cameraActive
                    ? `Looking for ${mode === "objects" ? "objects" : "people"} in the camera view…`
                    : "Results will appear after detection starts."}
              </p>
            ) : null}
          </div>
        </section>
      </div>
      {(mode === "crowd" || mode === "greeting") && (
        <VisitorAnalyticsPanel
          visits={visitorAnalytics.visits}
          location={visitorAnalytics.location}
          onLocationChange={visitorAnalytics.updateLocation}
          manualCount={visitorAnalytics.manualCount}
          onManualCountChange={visitorAnalytics.setManualCount}
          onAddManualVisit={visitorAnalytics.addManualVisit}
          onClearVisits={visitorAnalytics.clearVisits}
          error={visitorAnalytics.error}
          onError={visitorAnalytics.setError}
        />
      )}
    </div>
  );
}
