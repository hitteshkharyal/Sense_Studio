import { useEffect, useRef, useState } from "react";
import {
  BrainCircuit,
  CheckCircle2,
  Image as ImageIcon,
  Mic,
  Play,
  ScanFace,
  Upload,
} from "lucide-react";
import LiveCapture from "./LiveCapture";

type CaptureKind = "image" | "audio" | "pose";
type TrainedModel = {
  model_id: number;
  algorithm: string;
  samples: number;
  metrics: { accuracy?: number | null };
};
type ClassProbability = { label: string; probability: number };
type PredictionResult = {
  prediction: string;
  confidence: number;
  class_probabilities?: ClassProbability[];
};

function ClassProbabilityBars({
  probabilities,
}: {
  probabilities: ClassProbability[];
}) {
  const classes = [...probabilities].sort(
    (first, second) => second.probability - first.probability,
  );
  return (
    <div
      className="class-probability-chart"
      role="list"
      aria-label="Prediction confidence by class"
    >
      {classes.map(({ label, probability }) => {
        const percentage = Math.round(
          Math.max(0, Math.min(1, probability)) * 100,
        );
        return (
          <div
            className="class-probability-column"
            key={label}
            role="listitem"
            aria-label={`${label}: ${percentage}%`}
            title={`${label}: ${percentage}%`}
          >
            <span>{percentage}%</span>
            <div className="class-probability-track">
              <i style={{ height: `${percentage}%` }} />
            </div>
            <small>{label}</small>
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  project: { id: number; task_type: CaptureKind | "nlp" };
  api: string;
  onNotice: (message: string) => void;
  onTrained?: (model: TrainedModel) => void;
  onReady?: () => void;
};

export default function MultimodalStudio({
  project,
  api,
  onNotice,
  onTrained,
  onReady,
}: Props) {
  const [labels, setLabels] = useState("Class A");
  const [sampleFiles, setSampleFiles] = useState<File[]>([]);
  const sampleFilesRef = useRef<File[]>([]);
  const [testFile, setTestFile] = useState<File | null>(null);
  const [algorithm, setAlgorithm] = useState("Random Forest");
  const [summary, setSummary] = useState<any>({ total: 0, classes: {} });
  const [trained, setTrained] = useState<any>(null);
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [pose, setPose] = useState("");
  const [busyAction, setBusyAction] = useState<
    "sample" | "train" | "predict" | null
  >(null);
  const [poseTest, setPoseTest] = useState("");
  const predictionInProgressRef = useRef(false);
  const busy = busyAction !== null;

  async function request<T = any>(path: string, init: RequestInit = {}): Promise<T> {
    const token = localStorage.getItem("sense_studio_token");
    const response = await fetch(api + path, {
      ...init,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || "Request failed");
    return data;
  }

  async function refresh() {
    try {
      setSummary(
        await request(`/api/projects/${project.id}/samples/summary`),
      );
    } catch (error) {
      onNotice(String(error));
    }
  }

  async function loadExistingModel() {
    try {
      const models = await request(
        `/api/projects/${project.id}/feature-models`,
      );
      const latest = models[0];
      setTrained(
        latest
          ? {
              model_id: latest.id,
              algorithm: latest.algorithm,
              samples: latest.samples,
              metrics: latest.metrics,
            }
          : null,
      );
    } catch (error) {
      onNotice(String(error));
    }
  }

  useEffect(() => {
    void refresh();
    void loadExistingModel();
    setResult(null);
    sampleFilesRef.current = [];
    setSampleFiles([]);
    setTestFile(null);
    setPose("");
    setPoseTest("");
  }, [project.id]);

  if (project.task_type === "nlp") {
    throw new Error("NLP projects use the text studio, not multimodal capture.");
  }
  const kind = project.task_type;

  function chooseSampleFiles(files: File[]) {
    if (files.length > 50) {
      onNotice("Choose 50 images or fewer in one batch.");
      return;
    }
    sampleFilesRef.current = files;
    setSampleFiles(files);
  }

  function addCapturedFile(file: File): boolean {
    const next =
      kind === "image" ? [...sampleFilesRef.current, file] : [file];
    if (next.length > 50) {
      onNotice("A batch can contain at most 50 images.");
      return false;
    }
    sampleFilesRef.current = next;
    setSampleFiles(next);
    return true;
  }

  async function addSample() {
    if (!labels.trim()) {
      onNotice("Enter a class label");
      return;
    }
    setBusyAction("sample");
    try {
      if (kind === "pose") {
        const values = JSON.parse(pose);
        await request(`/api/projects/${project.id}/samples/pose`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: labels, landmarks: values }),
        });
      } else if (kind === "image") {
        if (sampleFiles.length === 0) {
          throw Error("Choose or capture at least one image first");
        }
        if (sampleFiles.some((file) => file.size > 8 * 1024 * 1024)) {
          throw Error("Each image must be 8 MB or smaller");
        }
        if (sampleFiles.reduce((total, file) => total + file.size, 0) > 40 * 1024 * 1024) {
          throw Error("A batch cannot exceed 40 MB total");
        }
        const body = new FormData();
        body.append("label", labels);
        sampleFiles.forEach((file) => body.append("files", file));
        await request(`/api/projects/${project.id}/samples/image/bulk`, {
          method: "POST",
          body,
        });
      } else {
        const sampleFile = sampleFiles[0];
        if (!sampleFile) throw Error("Choose or capture an audio sample first");
        const body = new FormData();
        body.append("label", labels);
        body.append("file", sampleFile);
        await request(`/api/projects/${project.id}/samples/audio`, {
          method: "POST",
          body,
        });
      }
      sampleFilesRef.current = [];
      setSampleFiles([]);
      setPose("");
      onNotice("Sample added to dataset.");
      await refresh();
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function train() {
    setBusyAction("train");
    try {
      const data = await request(
        `/api/projects/${project.id}/train-multimodal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ algorithm }),
        },
      );
      setTrained(data);
      onTrained?.(data);
      onReady?.();
      onNotice("Training completed.");
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function predictImageFile(file: File) {
    const body = new FormData();
    body.append("file", file);
    return request<PredictionResult>(`/api/projects/${project.id}/predict-upload`, {
      method: "POST",
      body,
    });
  }

  async function predictPoseFeatures(features: number[]) {
    return request<PredictionResult>(`/api/projects/${project.id}/predict-features`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ features }),
    });
  }

  async function predictLiveImage(file: File) {
    if (predictionInProgressRef.current) return;
    predictionInProgressRef.current = true;
    try {
      setResult(await predictImageFile(file));
    } finally {
      predictionInProgressRef.current = false;
    }
  }

  async function predictLivePose(features: number[]) {
    if (predictionInProgressRef.current) return;
    predictionInProgressRef.current = true;
    try {
      setResult(await predictPoseFeatures(features));
    } finally {
      predictionInProgressRef.current = false;
    }
  }

  async function predict() {
    if (predictionInProgressRef.current) return;
    predictionInProgressRef.current = true;
    setBusyAction("predict");
    try {
      if (kind === "pose") {
        const features = JSON.parse(poseTest);
        setResult(await predictPoseFeatures(features));
      } else {
        if (!testFile) throw Error("Choose or capture a test file first");
        setResult(await predictImageFile(testFile));
      }
    } catch (error) {
      onNotice(String(error));
    } finally {
      predictionInProgressRef.current = false;
      setBusyAction(null);
    }
  }

  const Icon =
    kind === "image" ? ImageIcon : kind === "audio" ? Mic : ScanFace;
  const canTrain =
    Object.values(summary.classes || {}).filter((count) => Number(count) >= 2)
      .length >= 2;

  return (
    <div className="multi-grid">
      <section className="panel">
        <div className="multi-heading">
          <span className="studioicon purple">
            <Icon />
          </span>
          <div>
            <h3>01 · Collect training samples</h3>
            <p>Gather labeled examples. Use consistent labels across samples.</p>
          </div>
        </div>
        <label>CLASS LABEL</label>
        <input
          className="multi-input"
          value={labels}
          onChange={(event) => setLabels(event.target.value)}
          placeholder="e.g. Cat, Dog, Standing"
        />
        {kind === "pose" ? (
          <>
            <label>POSE LANDMARKS · JSON ARRAY</label>
            <textarea
              className="multi-textarea"
              value={pose}
              onChange={(event) => setPose(event.target.value)}
              placeholder="Capture a pose with your camera, or paste 99 landmark values."
            />
          </>
        ) : (
          <>
            <label>{kind === "image" ? "IMAGE FILE" : "AUDIO FILE"}</label>
            <div className="uploadbox">
              <Upload />
              <span>
                {kind === "image"
                  ? `${sampleFiles.length} image${sampleFiles.length === 1 ? "" : "s"} selected`
                  : sampleFiles[0]?.name || "Choose an audio file"}
              </span>
              <input
                type="file"
                multiple={kind === "image"}
                accept={
                  kind === "image"
                    ? "image/png,image/jpeg,image/webp"
                    : "audio/*"
                }
                onChange={(event) => {
                  chooseSampleFiles(Array.from(event.currentTarget.files || []));
                  event.currentTarget.value = "";
                }}
              />
            </div>
            <small className="upload-hint">
              {kind === "image"
                ? "Select multiple images or hold Capture image for a burst. Maximum 50 images per batch."
                : "Select one audio sample or record it from your microphone."}
            </small>
          </>
        )}
        <LiveCapture
          key={`sample-${project.id}`}
          kind={kind}
          onFile={addCapturedFile}
          onPose={(landmarks) => setPose(JSON.stringify(landmarks))}
          onNotice={onNotice}
        />
        <button
          className={busyAction === "sample" ? "primary is-loading" : "primary"}
          disabled={busy}
          onClick={addSample}
        >
          {busyAction === "sample" ? "Adding sample…" : "Add labeled sample"}
        </button>
        <div className="sample-summary">
          <b>{summary.total || 0} samples collected</b>
          <div>
            {Object.entries(summary.classes || {}).map(([label, count]) => (
              <span key={label}>
                {label}: {String(count)}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div>
        <section className="panel">
          <h3>02 · Train your model</h3>
          <p>Feature extraction runs on the API. Training uses scikit-learn.</p>
          <label>ALGORITHM</label>
          <select
            className="multi-input"
            value={algorithm}
            onChange={(event) => setAlgorithm(event.target.value)}
          >
            <option>Random Forest</option>
            <option>SVM</option>
            <option>KNN</option>
          </select>
          <button
            className={busyAction === "train" ? "primary is-loading" : "primary"}
            disabled={busy || !canTrain}
            onClick={train}
          >
            <BrainCircuit size={15} />
            {busyAction === "train" ? "Training…" : "Train model"}
          </button>
          {trained && (
            <div className="result">
              <small>TRAINING COMPLETE</small>
              <h2>
                {trained.metrics.accuracy == null
                  ? "Evaluation unavailable"
                  : `${Math.round(trained.metrics.accuracy * 100)}% accuracy`}
              </h2>
              <p>
                {trained.samples} training samples · {trained.algorithm}
              </p>
            </div>
          )}
        </section>

        <section className="panel">
          <h3>03 · Test prediction</h3>
          <p>
            {kind === "pose"
              ? "Capture a pose or paste a matching landmark vector."
              : "Choose a file or capture a live sample to classify."}
          </p>
          {kind === "pose" ? (
            <textarea
              className="multi-textarea"
              value={poseTest}
              onChange={(event) => setPoseTest(event.target.value)}
              placeholder="Capture a pose with your camera, or paste 99 landmark values."
            />
          ) : (
            <div className="uploadbox">
              <Upload />
              <span>{testFile?.name || "Choose a test file"}</span>
              <input
                type="file"
                accept={kind === "image" ? "image/*" : "audio/*"}
                onChange={(event) =>
                  setTestFile(event.target.files?.[0] || null)
                }
              />
            </div>
          )}
          <LiveCapture
            key={`test-${project.id}`}
            kind={kind}
            onFile={setTestFile}
            onPose={(landmarks) => setPoseTest(JSON.stringify(landmarks))}
            onNotice={onNotice}
            livePrediction={Boolean(
              trained && (kind === "image" || kind === "pose"),
            )}
            onLiveImage={
              kind === "image" && trained ? predictLiveImage : undefined
            }
            onLivePose={
              kind === "pose" && trained ? predictLivePose : undefined
            }
          />
          {trained && (kind === "image" || kind === "pose") && (
            <p className="live-prediction-hint">
              Open the camera to classify continuously. Prediction starts when
              a person appears in frame.
            </p>
          )}
          <button
            className={
              busyAction === "predict" ? "secondary is-loading" : "secondary"
            }
            disabled={!trained || busy}
            onClick={predict}
          >
            <Play size={14} />
            {busyAction === "predict" ? "Predicting…" : "Predict"}
          </button>
          {result && (
            <div className="result">
              <small>PREDICTED CLASS</small>
              <h2>{result.prediction}</h2>
              <p>{Math.round(result.confidence * 100)}% model confidence</p>
              {result.class_probabilities?.length ? (
                <ClassProbabilityBars
                  probabilities={result.class_probabilities}
                />
              ) : null}
            </div>
          )}
        </section>
      </div>

      <p className="multi-note">
        <CheckCircle2 size={14} />
        {kind === "image"
          ? "Live image prediction starts after a person is detected. Camera frames are sent to your model API until you stop the camera."
          : kind === "pose"
            ? "Pose detection runs in your browser. Landmarks are sent to your model API for live prediction until you stop the camera."
            : "Audio recordings stay in your browser until you choose Add labeled sample or Predict."}
      </p>
    </div>
  );
}
