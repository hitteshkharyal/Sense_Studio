import { useState } from "react";
import { Download } from "lucide-react";

type Props = {
  api: string;
  projectId: number;
  modelId: number;
  kind: "image" | "audio" | "pose" | "nlp";
  onNotice: (message: string) => void;
};

export default function ModelExportButton({
  api,
  projectId,
  modelId,
  kind,
  onNotice,
}: Props) {
  const [busy, setBusy] = useState(false);

  async function exportModel() {
    setBusy(true);
    try {
      const token = localStorage.getItem("sense_studio_token");
      const modelPath =
        kind === "nlp"
          ? `models/${modelId}/export`
          : `feature-models/${modelId}/export`;
      const response = await fetch(
        `${api}/api/projects/${projectId}/${modelPath}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      if (!response.ok) {
        const error = (await response.json().catch(() => null)) as
          | { detail?: string }
          | null;
        throw new Error(error?.detail || `Export failed (${response.status})`);
      }

      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sense-studio-project-${projectId}-model-${modelId}.joblib`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotice("Model export downloaded.");
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      className={`auth-trigger export-button${busy ? " is-loading" : ""}`}
      disabled={busy}
      onClick={exportModel}
      title="Download the trained model"
    >
      <Download size={14} />
      <span>{busy ? "Exporting…" : "Export model"}</span>
    </button>
  );
}
