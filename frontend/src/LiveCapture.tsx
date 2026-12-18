import { useEffect, useRef, useState } from "react";
import { Camera, Mic, ScanFace, Square } from "lucide-react";
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

type CaptureKind = "image" | "audio" | "pose";

type Props = {
  kind: CaptureKind;
  onFile: (file: File) => boolean | void;
  onPose: (landmarks: number[]) => void;
  onNotice: (message: string) => void;
  livePrediction?: boolean;
  onLiveImage?: (file: File) => Promise<void>;
  onLivePose?: (landmarks: number[]) => Promise<void>;
};

const VISION_WASM =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const POSE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const MAX_RECORDING_MS = 10_000;
const MAX_BURST_IMAGES = 50;
const LIVE_PREDICTION_INTERVAL_MS = 900;

async function captureVideoFrame(
  video: HTMLVideoElement,
  maxDimension = 4096,
  quality = 0.92,
): Promise<File> {
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("Camera frame is not ready.");
  }
  const scale = Math.min(
    1,
    maxDimension / Math.max(video.videoWidth, video.videoHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the camera image.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!blob) throw new Error("Could not capture an image from the camera.");
  return new File([blob], `camera-${Date.now()}.jpg`, {
    type: "image/jpeg",
  });
}

function toWav(audio: AudioBuffer): Blob {
  const sampleCount = audio.length;
  const channels = audio.numberOfChannels;
  const bytesPerSample = 2;
  const buffer = new ArrayBuffer(44 + sampleCount * bytesPerSample);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + sampleCount * bytesPerSample, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, sampleCount * bytesPerSample, true);

  const channelData = Array.from({ length: channels }, (_, i) =>
    audio.getChannelData(i),
  );
  let offset = 44;
  for (let i = 0; i < sampleCount; i++) {
    let sample = 0;
    for (const channel of channelData) sample += channel[i] / channels;
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(
      offset,
      clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff,
      true,
    );
    offset += bytesPerSample;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export default function LiveCapture({
  kind,
  onFile,
  onPose,
  onNotice,
  livePrediction = false,
  onLiveImage,
  onLivePose,
}: Props) {
  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const captureInProgressRef = useRef(false);
  const burstCountRef = useRef(0);
  const mountedRef = useRef(true);
  const livePredictionRunningRef = useRef(false);
  const livePredictionPausedRef = useRef(false);
  const onLiveImageRef = useRef(onLiveImage);
  const onLivePoseRef = useRef(onLivePose);
  onLiveImageRef.current = onLiveImage;
  onLivePoseRef.current = onLivePose;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (recordingTimerRef.current !== null) {
        window.clearTimeout(recordingTimerRef.current);
      }
      if (captureTimerRef.current !== null) {
        window.clearInterval(captureTimerRef.current);
      }
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      audioStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
      }
      poseLandmarkerRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    const stream = cameraStreamRef.current;
    if (!cameraActive || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch((error: unknown) => {
      onNotice(`Could not start camera preview: ${String(error)}`);
    });
  }, [cameraActive, onNotice]);

  useEffect(() => {
    if (
      !cameraActive ||
      !livePrediction ||
      kind !== "image" ||
      poseLandmarkerRef.current
    ) {
      return;
    }
    let cancelled = false;
    async function loadPersonDetector() {
      setStatus("Loading person detector for live prediction…");
      try {
        const fileset = await FilesetResolver.forVisionTasks(VISION_WASM);
        const landmarker = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: POSE_MODEL, delegate: "CPU" },
          runningMode: "VIDEO",
          numPoses: 1,
        });
        if (cancelled || !mountedRef.current) {
          landmarker.close();
          return;
        }
        poseLandmarkerRef.current = landmarker;
        setStatus("Camera ready. Looking for a person…");
      } catch (error) {
        if (!cancelled) {
          livePredictionPausedRef.current = true;
          setStatus("Live prediction paused after an error.");
          onNotice(`Could not load person detector: ${String(error)}`);
        }
      }
    }
    void loadPersonDetector();
    return () => {
      cancelled = true;
    };
  }, [cameraActive, kind, livePrediction, onNotice]);

  useEffect(() => {
    if (!cameraActive || !livePrediction || kind === "audio") return;
    const timer = window.setInterval(() => {
      if (livePredictionPausedRef.current) return;
      if (livePredictionRunningRef.current) return;
      const video = videoRef.current;
      const landmarker = poseLandmarkerRef.current;
      if (
        !video ||
        !landmarker ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        return;
      }

      livePredictionRunningRef.current = true;
      void (async () => {
        try {
          const result = landmarker.detectForVideo(video, performance.now());
          const landmarks = result.landmarks[0];
          if (!landmarks || landmarks.length !== 33) {
            if (mountedRef.current) setStatus("Looking for a person in frame…");
            return;
          }

          if (kind === "pose") {
            await onLivePoseRef.current?.(
              landmarks.flatMap(({ x, y, z }) => [x, y, z]),
            );
          } else {
            const file = await captureVideoFrame(video, 320, 0.78);
            await onLiveImageRef.current?.(file);
          }
          if (mountedRef.current) setStatus("Live prediction running.");
        } catch (error) {
          livePredictionPausedRef.current = true;
          if (mountedRef.current) setStatus("Live prediction paused after an error.");
          onNotice(`Live prediction failed: ${String(error)}`);
        } finally {
          livePredictionRunningRef.current = false;
        }
      })();
    }, LIVE_PREDICTION_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [cameraActive, kind, livePrediction, onNotice]);

  async function startCamera() {
    setBusy(true);
    livePredictionPausedRef.current = false;
    setStatus("Requesting camera access…");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires HTTPS or localhost.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      cameraStreamRef.current = stream;

      if (kind === "pose" || livePrediction) {
        setStatus(
          kind === "pose"
            ? "Loading pose detector…"
            : "Loading person detector for live prediction…",
        );
        const fileset = await FilesetResolver.forVisionTasks(VISION_WASM);
        poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(
          fileset,
          {
            baseOptions: { modelAssetPath: POSE_MODEL, delegate: "CPU" },
            runningMode: "VIDEO",
            numPoses: 1,
          },
        );
      }
      setCameraActive(true);
      setStatus("Camera ready.");
    } catch (error) {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      setCameraActive(false);
      setStatus("");
      onNotice(`Could not start live capture: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function stopCamera() {
    stopImageBurst();
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    poseLandmarkerRef.current?.close();
    poseLandmarkerRef.current = null;
    setCameraActive(false);
    setStatus("Camera stopped.");
  }

  async function captureImage() {
    if (captureInProgressRef.current || burstCountRef.current >= MAX_BURST_IMAGES) {
      return;
    }
    captureInProgressRef.current = true;
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      captureInProgressRef.current = false;
      onNotice("Wait for the camera preview before capturing.");
      return;
    }
    try {
      const file = await captureVideoFrame(video);
      if (onFile(file) === false) {
        stopImageBurst();
        return;
      }
      burstCountRef.current += 1;
      setStatus(
        `${burstCountRef.current} image${burstCountRef.current === 1 ? "" : "s"} captured. Release to stop; add them to the dataset when ready.`,
      );
      if (burstCountRef.current >= MAX_BURST_IMAGES) stopImageBurst();
    } catch (error) {
      onNotice(String(error));
    } finally {
      captureInProgressRef.current = false;
    }
  }

  function startImageBurst() {
    if (captureTimerRef.current !== null) return;
    burstCountRef.current = 0;
    void captureImage();
    captureTimerRef.current = window.setInterval(() => {
      void captureImage();
    }, 700);
  }

  function stopImageBurst() {
    if (captureTimerRef.current !== null) {
      window.clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    if (burstCountRef.current > 0) {
      setStatus(
        `${burstCountRef.current} image${burstCountRef.current === 1 ? "" : "s"} captured. Add them to the dataset when ready.`,
      );
    }
  }

  function capturePose() {
    const video = videoRef.current;
    const landmarker = poseLandmarkerRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      onNotice("Wait for the camera preview before capturing.");
      return;
    }
    if (!landmarker) {
      onNotice("The pose detector is still loading.");
      return;
    }
    const result = landmarker.detectForVideo(video, performance.now());
    const landmarks = result.landmarks[0];
    if (!landmarks || landmarks.length !== 33) {
      onNotice("No full body pose was detected. Move into the camera view and try again.");
      return;
    }
    onPose(landmarks.flatMap(({ x, y, z }) => [x, y, z]));
    setStatus("Pose captured. Add it to the dataset to save it.");
  }

  async function startRecording() {
    setBusy(true);
    setStatus("Requesting microphone access…");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("Audio recording is not supported by this browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      chunksRef.current = [];
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/webm",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        audioStreamRef.current?.getTracks().forEach((track) => track.stop());
        audioStreamRef.current = null;
        if (recordingTimerRef.current !== null) {
          window.clearTimeout(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        if (mountedRef.current) {
          setRecording(false);
          setStatus("Preparing audio clip…");
        }
        try {
          const recorded = new Blob(chunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });
          const context = new AudioContext();
          try {
            const decoded = await context.decodeAudioData(
              await recorded.arrayBuffer(),
            );
            if (decoded.duration < 0.25) {
              throw new Error("Record at least 0.25 seconds of audio.");
            }
            const file = new File([toWav(decoded)], `recording-${Date.now()}.wav`, {
              type: "audio/wav",
            });
            if (mountedRef.current) {
              onFile(file);
              setStatus("Recording ready. Add it to the dataset to save it.");
            }
          } finally {
            await context.close();
          }
        } catch (error) {
          if (mountedRef.current) {
            setStatus("");
            onNotice(`Could not prepare microphone audio: ${String(error)}`);
          }
        }
      };
      recorder.onerror = () => {
        if (mountedRef.current) {
          setRecording(false);
          setStatus("");
          onNotice("The microphone recording failed.");
        }
      };
      recorder.start();
      setRecording(true);
      setStatus("Recording… maximum 10 seconds.");
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") {
          setStatus("Maximum length reached. Preparing audio clip…");
          recorder.stop();
        }
      }, MAX_RECORDING_MS);
    } catch (error) {
      audioStreamRef.current?.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
      setStatus("");
      onNotice(`Could not start microphone recording: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      setStatus("Preparing audio clip…");
      recorder.stop();
    }
  }

  return (
    <div className="live-capture">
      {kind === "audio" ? (
        <button
          className="secondary live-action"
          disabled={busy}
          onClick={recording ? stopRecording : startRecording}
        >
          {recording ? <Square size={14} /> : <Mic size={14} />}
          {busy ? "Starting…" : recording ? "Stop recording" : "Record from microphone"}
        </button>
      ) : (
        <>
          <div className="live-actions">
            {!cameraActive ? (
              <button
                className="secondary"
                disabled={busy}
                onClick={startCamera}
              >
                <Camera size={14} />
                {busy ? "Starting…" : "Open camera"}
              </button>
            ) : (
              <button className="secondary" onClick={stopCamera}>
                <Square size={14} />
                Stop camera
              </button>
            )}
            {cameraActive && (
              <button
                className={
                  kind === "image" ? "primary capture-button" : "primary"
                }
                disabled={busy}
                onPointerDown={
                  kind === "image"
                    ? (event) => {
                        event.preventDefault();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        startImageBurst();
                      }
                    : undefined
                }
                onPointerUp={kind === "image" ? stopImageBurst : undefined}
                onPointerCancel={kind === "image" ? stopImageBurst : undefined}
                onLostPointerCapture={
                  kind === "image" ? stopImageBurst : undefined
                }
                onKeyDown={
                  kind === "image"
                    ? (event) => {
                        if (
                          (event.key === " " || event.key === "Enter") &&
                          !event.repeat
                        ) {
                          event.preventDefault();
                          startImageBurst();
                        }
                      }
                    : undefined
                }
                onKeyUp={
                  kind === "image"
                    ? (event) => {
                        if (event.key === " " || event.key === "Enter") {
                          stopImageBurst();
                        }
                      }
                    : undefined
                }
                onClick={kind === "image" ? undefined : capturePose}
              >
                {kind === "image" ? (
                  <Camera size={14} />
                ) : (
                  <ScanFace size={14} />
                )}
                {kind === "image" ? "Capture image" : "Capture pose"}
              </button>
            )}
          </div>
          {cameraActive && (
            <video
              className="live-video"
              ref={videoRef}
              autoPlay
              muted
              playsInline
            />
          )}
        </>
      )}
      {status && <p className="live-status">{status}</p>}
      <small>
        {kind === "pose"
            ? livePrediction
              ? "Pose detection runs in your browser; live landmarks are sent to the model API."
              : "Pose detection runs in your browser; the detector downloads when first used."
          : kind === "image"
              ? livePrediction
                ? "Live image prediction starts after a person is detected. Frames are sent to your model API."
                : "Hold Capture image to take a burst (up to 50). Camera access requires permission and HTTPS or localhost."
          : "Camera and microphone access require permission and HTTPS or localhost."}
      </small>
    </div>
  );
}
