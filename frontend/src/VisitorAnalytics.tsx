import { useCallback, useEffect, useRef, useState } from "react";
import { Download, MapPin, Plus, Trash2, UsersRound } from "lucide-react";

export type VisitRecord = {
  id: string;
  timestamp: string;
  location: string;
  people: number;
  source: "camera" | "manual";
};

type AnalyticsState = {
  visits: VisitRecord[];
  location: string;
  error: string;
};

function isVisitRecord(value: unknown): value is VisitRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<VisitRecord>;
  return (
    typeof record.id === "string" &&
    typeof record.timestamp === "string" &&
    typeof record.location === "string" &&
    typeof record.people === "number" &&
    Number.isInteger(record.people) &&
    record.people > 0 &&
    (record.source === "camera" || record.source === "manual")
  );
}

function loadAnalytics(key: string): AnalyticsState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { visits: [], location: "", error: "" };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Saved visit data has an invalid format.");
    }
    const value = parsed as { visits?: unknown; location?: unknown };
    if (
      !Array.isArray(value.visits) ||
      !value.visits.every(isVisitRecord) ||
      (value.location !== undefined && typeof value.location !== "string")
    ) {
      throw new Error("Saved visit data has an invalid format.");
    }
    return {
      visits: value.visits,
      location: typeof value.location === "string" ? value.location : "",
      error: "",
    };
  } catch (error) {
    return {
      visits: [],
      location: "",
      error:
        error instanceof Error
          ? `Could not load saved visit data: ${error.message}`
          : "Could not load saved visit data.",
    };
  }
}

function hourLabel(date: Date) {
  return date.toLocaleTimeString([], { hour: "numeric" });
}

export function useVisitorAnalytics(
  storageKey: string,
  detectedPeople: number,
  cameraActive: boolean,
  enabled: boolean,
  onArrival?: (people: number) => void,
) {
  const [state, setState] = useState<AnalyticsState>(() =>
    loadAnalytics(storageKey),
  );
  const [manualCount, setManualCount] = useState("1");
  const presenceRef = useRef(false);
  const rearmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state.error && state.visits.length === 0) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ visits: state.visits, location: state.location }),
      );
    } catch (error) {
      setState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? `Could not save visit data: ${error.message}`
            : "Could not save visit data.",
      }));
    }
  }, [state.error, state.location, state.visits, storageKey]);

  const recordVisit = useCallback(
    (people: number, source: VisitRecord["source"]) => {
      if (!Number.isInteger(people) || people < 1) return;
      const record: VisitRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        timestamp: new Date().toISOString(),
        location: state.location.trim() || "Unspecified location",
        people,
        source,
      };
      setState((current) => ({
        ...current,
        visits: [...current.visits, record],
        error: "",
      }));
    },
    [state.location],
  );

  useEffect(() => {
    if (rearmTimerRef.current) clearTimeout(rearmTimerRef.current);
    if (!enabled || !cameraActive) {
      presenceRef.current = false;
      return;
    }

    if (detectedPeople > 0) {
      if (!presenceRef.current) {
        presenceRef.current = true;
        recordVisit(detectedPeople, "camera");
        onArrival?.(detectedPeople);
      }
      return;
    }

    if (presenceRef.current) {
      rearmTimerRef.current = setTimeout(() => {
        presenceRef.current = false;
        rearmTimerRef.current = null;
      }, 1400);
    }

    return () => {
      if (rearmTimerRef.current) clearTimeout(rearmTimerRef.current);
    };
  }, [
    cameraActive,
    detectedPeople,
    enabled,
    onArrival,
    recordVisit,
  ]);

  useEffect(
    () => () => {
      if (rearmTimerRef.current) clearTimeout(rearmTimerRef.current);
    },
    [],
  );

  const updateLocation = useCallback((location: string) => {
    setState((current) => ({ ...current, location, error: "" }));
  }, []);

  const addManualVisit = useCallback(() => {
    const count = Number(manualCount);
    if (!Number.isInteger(count) || count < 1 || count > 10000) {
      setState((current) => ({
        ...current,
        error: "Enter a whole number between 1 and 10,000.",
      }));
      return;
    }
    recordVisit(count, "manual");
  }, [manualCount, recordVisit]);

  const clearVisits = useCallback(() => {
    setState((current) => ({ ...current, visits: [], error: "" }));
  }, []);

  return {
    visits: state.visits,
    location: state.location,
    updateLocation,
    manualCount,
    setManualCount,
    addManualVisit,
    clearVisits,
    error: state.error,
    setError: (error: string) =>
      setState((current) => ({ ...current, error })),
  };
}

export function VisitorAnalyticsPanel({
  visits,
  location,
  onLocationChange,
  manualCount,
  onManualCountChange,
  onAddManualVisit,
  onClearVisits,
  error,
  onError,
}: {
  visits: VisitRecord[];
  location: string;
  onLocationChange: (location: string) => void;
  manualCount: string;
  onManualCountChange: (count: string) => void;
  onAddManualVisit: () => void;
  onClearVisits: () => void;
  error: string;
  onError: (error: string) => void;
}) {
  const now = new Date();
  const hours = Array.from({ length: 24 }, (_, index) => {
    const hour = new Date(now);
    hour.setMinutes(0, 0, 0);
    hour.setHours(hour.getHours() - 23 + index);
    return hour;
  });
  const counts = hours.map((hour) =>
    visits.reduce((total, visit) => {
      const timestamp = new Date(visit.timestamp);
      return timestamp.getTime() >= hour.getTime() &&
        timestamp.getTime() < hour.getTime() + 60 * 60 * 1000
        ? total + visit.people
        : total;
    }, 0),
  );
  const totalPeople = visits.reduce((total, visit) => total + visit.people, 0);
  const peak = Math.max(...counts, 1);
  const points = counts
    .map((count, index) => {
      const x = 46 + (index / 23) * 730;
      const y = 174 - (count / peak) * 132;
      return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  const downloadCsv = () => {
    if (!visits.length) return;
    try {
      const rows = [
        ["timestamp", "location", "people", "source"],
        ...visits.map((visit) => [
          visit.timestamp,
          visit.location,
          String(visit.people),
          visit.source,
        ]),
      ];
      const csv = rows
        .map((row) =>
          row.map((field) => `"${field.replaceAll('"', '""')}"`).join(","),
        )
        .join("\r\n");
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `sense-studio-visits-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onError("");
    } catch (error) {
      onError(
        error instanceof Error
          ? `Could not export CSV: ${error.message}`
          : "Could not export CSV.",
      );
    }
  };

  const clearHistory = () => {
    if (!visits.length) return;
    if (window.confirm("Clear all saved visit history for this tool?")) {
      onClearVisits();
    }
  };

  return (
    <section className="visitor-analytics" aria-label="Visitor analytics">
      <div className="visitor-analytics-heading">
        <div>
          <span className="yolo-step">03</span>
          <div>
            <h2>Visit analytics</h2>
            <p>
              Saved on this device. Each arrival records people seen at first
              detection; the counter re-arms after 1.4 seconds without detections.
            </p>
          </div>
        </div>
        <div className="visitor-analytics-actions">
          <button
            className="yolo-button yolo-button-secondary"
            type="button"
            onClick={downloadCsv}
            disabled={!visits.length}
          >
            <Download size={16} aria-hidden="true" />
            Download CSV
          </button>
          <button
            className="visitor-clear-button"
            type="button"
            onClick={clearHistory}
            disabled={!visits.length}
          >
            <Trash2 size={15} aria-hidden="true" />
            Clear history
          </button>
        </div>
      </div>

      <div className="visitor-fields">
        <label className="visitor-location">
          <span><MapPin size={15} aria-hidden="true" /> Location / use</span>
          <input
            value={location}
            maxLength={100}
            onChange={(event) => onLocationChange(event.target.value)}
            placeholder="e.g. Main entrance"
          />
        </label>
        <div className="visitor-manual-entry">
          <label htmlFor="manual-visit-count">Add visit manually</label>
          <div>
            <input
              id="manual-visit-count"
              type="number"
              min="1"
              max="10000"
              step="1"
              value={manualCount}
              onChange={(event) => onManualCountChange(event.target.value)}
            />
            <button
              className="yolo-button yolo-button-primary"
              type="button"
              onClick={onAddManualVisit}
            >
              <Plus size={16} aria-hidden="true" />
              Add people
            </button>
          </div>
        </div>
      </div>

      <div className="visitor-stats">
        <div>
          <UsersRound size={20} aria-hidden="true" />
          <strong>{totalPeople.toLocaleString()}</strong>
          <span>Total visits</span>
        </div>
        <div>
          <strong>{visits.length.toLocaleString()}</strong>
          <span>Arrival events</span>
        </div>
      </div>

      <div className="visitor-chart-wrap">
        <div className="visitor-chart-title">
          <h3>People by hour</h3>
          <span>Last 24 hours</span>
        </div>
        <svg
          className="visitor-chart"
          viewBox="0 0 800 220"
          role="img"
          aria-label={`People detected by hour during the last 24 hours. Total: ${counts.reduce((sum, count) => sum + count, 0)}.`}
        >
          {[0, 1, 2, 3].map((line) => {
            const y = 174 - line * 44;
            return (
              <line
                key={line}
                x1="42"
                x2="782"
                y1={y}
                y2={y}
                className="visitor-chart-grid"
              />
            );
          })}
          <path d={points} className="visitor-chart-line" />
          {counts.map((count, index) => {
            const x = 46 + (index / 23) * 730;
            const y = 174 - (count / peak) * 132;
            return count > 0 ? (
              <circle
                key={hours[index].toISOString()}
                cx={x}
                cy={y}
                r="3.5"
                className="visitor-chart-point"
              />
            ) : null;
          })}
          {[0, 6, 12, 18, 23].map((index) => {
            const x = 46 + (index / 23) * 730;
            return (
              <text
                key={index}
                x={x}
                y="204"
                textAnchor={index === 0 ? "start" : index === 23 ? "end" : "middle"}
                className="visitor-chart-label"
              >
                {hourLabel(hours[index])}
              </text>
            );
          })}
        </svg>
        {!totalPeople && (
          <p className="visitor-chart-empty">
            Visits will appear here after camera detections or manual entries.
          </p>
        )}
      </div>

      {error && <p className="yolo-error" role="alert">{error}</p>}
    </section>
  );
}
