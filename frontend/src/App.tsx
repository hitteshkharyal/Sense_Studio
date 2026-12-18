import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  FolderKanban,
  Image as ImageIcon,
  LoaderCircle,
  Mail,
  MessageSquareText,
  Mic,
  Plus,
  RefreshCw,
  ScanFace,
  ScanSearch,
  Search,
  Sparkles,
  ShieldCheck,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import AuthPanel from "./AuthPanel";
import ModelExportButton from "./ModelExportButton";
import MultimodalStudio from "./MultimodalStudio";
import ThemeToggle from "./ThemeToggle";
import YOLOObjectDetection from "./YOLOObjectDetection";

const API = import.meta.env.VITE_API_URL || "http://localhost:8001";
type TaskType = "image" | "audio" | "pose" | "nlp";
type Page =
  | "overview"
  | "projects"
  | "models"
  | "admin"
  | "object-detection"
  | "person-detection"
  | "crowd-counting"
  | "greeting";
const pageTitles: Record<Page, string> = {
  overview: "Overview",
  projects: "My projects",
  models: "Trained models",
  admin: "Account management",
  "object-detection": "YOLO Object Detection",
  "person-detection": "Person Detection",
  "crowd-counting": "Crowd Counter",
  greeting: "Greeter",
};
type Project = {
  id: number;
  name: string;
  description: string;
  task_type: TaskType;
  status: string;
  created_at?: string;
};
type User = {
  id: number;
  name: string;
  email: string;
  is_superadmin: boolean;
};
type ModelInfo = {
  model_id: number;
  algorithm: string;
  samples: number;
  accuracy?: number | null;
  metrics?: { accuracy?: number | null };
};

const studios: {
  type: TaskType;
  name: string;
  description: string;
  label: string;
  image: string;
  icon: typeof ImageIcon;
  color: string;
}[] = [
  {
    type: "image",
    name: "Image Studio",
    description: "Teach a model to recognize objects and visual categories.",
    label: "VISION",
    image:
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=85",
    icon: ImageIcon,
    color: "purple",
  },
  {
    type: "audio",
    name: "Audio Studio",
    description: "Classify sounds and recordings with labeled examples.",
    label: "SOUND",
    image:
      "https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=900&q=85",
    icon: Mic,
    color: "cyan",
  },
  {
    type: "pose",
    name: "Pose Studio",
    description: "Recognize body poses using live camera landmarks.",
    label: "MOVEMENT",
    image:
      "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=900&q=85",
    icon: ScanFace,
    color: "orange",
  },
  {
    type: "nlp",
    name: "Text Studio",
    description: "Train a text classifier from your own examples.",
    label: "LANGUAGE",
    image:
      "https://images.unsplash.com/photo-1456324504439-367cee3b3c32?auto=format&fit=crop&w=900&q=85",
    icon: BrainCircuit,
    color: "green",
  },
];

const liveTools: {
  page: Page;
  name: string;
  label: string;
  description: string;
  icon: typeof ScanSearch;
}[] = [
  {
    page: "object-detection",
    name: "Object detection",
    label: "YOLO · REAL-TIME",
    description: "Identify 80 common object classes in images and live camera video.",
    icon: ScanSearch,
  },
  {
    page: "person-detection",
    name: "Person detection",
    label: "PEOPLE · LIVE",
    description: "Highlight people in an image or live camera view.",
    icon: UserRound,
  },
  {
    page: "crowd-counting",
    name: "Crowd counter",
    label: "PEOPLE · COUNT",
    description: "Count people in view and track hourly visitor estimates.",
    icon: UsersRound,
  },
  {
    page: "greeting",
    name: "Greeter",
    label: "PEOPLE · GREET",
    description: "Welcome visitors automatically and track hourly people counts.",
    icon: MessageSquareText,
  },
];

async function request<T>(
  path: string,
  init: RequestInit = {},
  token = localStorage.getItem("sense_studio_token"),
): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || `Request failed (${response.status})`);
  }
  return data as T;
}

function storedUser(): User | null {
  try {
    const raw = localStorage.getItem("sense_studio_user");
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function ProjectList({
  title,
  subtitle,
  projects,
  totalCount,
  authenticated,
  loading,
  search,
  openingId,
  deletingId,
  onSearch,
  onCreate,
  onOpen,
  onDelete,
  onSignIn,
  onViewAll,
  compact = false,
}: {
  title: string;
  subtitle: string;
  projects: Project[];
  totalCount: number;
  authenticated: boolean;
  loading: boolean;
  search: string;
  openingId: number | null;
  deletingId: number | null;
  onSearch: (value: string) => void;
  onCreate: () => void;
  onOpen: (project: Project) => void;
  onDelete: (project: Project) => void;
  onSignIn: () => void;
  onViewAll?: () => void;
  compact?: boolean;
}) {
  return (
    <section className={`projects${compact ? " projects-compact" : ""}`}>
      <div className="sectionhead">
        <div>
          <small>YOUR WORKSPACE</small>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {onViewAll ? (
          <button className="section-link" onClick={onViewAll}>
            View all projects
          </button>
        ) : (
          <button className="primary create-project-inline" onClick={onCreate}>
            <Plus size={15} /> New project
          </button>
        )}
      </div>

      <label className="search" aria-label="Search projects">
        <Search />
        <input
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search projects..."
        />
      </label>

      {!authenticated ? (
        <div className="empty">
          <FolderKanban />
          <b>Sign in to see your projects</b>
          <p>Projects are saved to your account and available across devices.</p>
          <button className="primary" onClick={onSignIn}>
            Sign in
          </button>
        </div>
      ) : loading ? (
        <div className="empty loading-panel" role="status">
          <LoaderCircle className="spin" />
          <b>Loading projects…</b>
        </div>
      ) : projects.length ? (
        <div className="project-list">
          {projects.map((project) => {
            const studio = studios.find((item) => item.type === project.task_type);
            const Icon = studio?.icon || BrainCircuit;
            return (
              <article className="projectrow" key={project.id}>
                <span className="projecticon">
                  <Icon />
                </span>
                <div className="projectname">
                  <b>{project.name}</b>
                  <small>
                    {studio?.name || "Project"}
                    {project.description ? ` · ${project.description}` : ""}
                  </small>
                </div>
                <label>{project.status === "ready" ? "MODEL READY" : "IN PROGRESS"}</label>
                <button
                  className="open-project"
                  disabled={openingId !== null}
                  onClick={() => onOpen(project)}
                >
                  {openingId === project.id ? (
                    <LoaderCircle className="spin" size={15} />
                  ) : (
                    "Open"
                  )}
                </button>
                <button
                  className="delete"
                  title={`Delete ${project.name}`}
                  aria-label={`Delete ${project.name}`}
                  disabled={deletingId === project.id}
                  onClick={() => onDelete(project)}
                >
                  {deletingId === project.id ? (
                    <LoaderCircle className="spin" size={15} />
                  ) : (
                    <Trash2 size={15} />
                  )}
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <FolderKanban />
          <b>
            {search
              ? "No projects match your search"
              : totalCount
                ? "No trained models yet"
                : "No projects yet"}
          </b>
          <p>
            {search
              ? "Try a different project name."
              : totalCount
                ? "Train a project to see it in this list."
                : "Create a project to start collecting examples and training models."}
          </p>
          {!totalCount && (
            <button className="primary" onClick={onCreate}>
              <Plus size={15} /> Create a project
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function LandingPage({
  onSignIn,
  onRegister,
}: {
  onSignIn: () => void;
  onRegister: () => void;
}) {
  return (
    <div className="landing-shell">
      <nav className="landing-nav">
        <div className="landing-brand">
          <span className="brandicon"><BrainCircuit size={20} /></span>
          <span>Sense<span>.</span><small>STUDIO</small></span>
        </div>
        <div className="landing-nav-actions">
          <ThemeToggle />
          <button className="landing-signin" onClick={onSignIn}>Sign in</button>
          <button className="landing-register" onClick={onRegister}>
            Create account <ArrowUpRight size={15} />
          </button>
        </div>
      </nav>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <div className="landing-eyebrow"><span /> PERSONAL AI, BUILT BY YOU</div>
            <h1>Give your ideas<br />room to <span>learn.</span></h1>
            <p>
              Train useful machine-learning models with your own examples.
              No complicated setup—just your data, your ideas, your workspace.
            </p>
            <div className="landing-actions">
              <button className="landing-register landing-primary" onClick={onRegister}>
                Create your account <ArrowUpRight size={16} />
              </button>
              <button className="landing-signin landing-secondary" onClick={onSignIn}>
                I already have an account
              </button>
            </div>
            <div className="landing-meta">
              <span><ShieldCheck size={15} /> Private account workspaces</span>
              <span>IMAGE <i /> AUDIO <i /> POSE <i /> TEXT</span>
            </div>
          </div>

          <div className="landing-visual" aria-label="Sense Studio machine-learning workspace preview">
            <img
              src="https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=90"
              alt=""
              aria-hidden="true"
            />
            <div className="landing-visual-shade" />
            <div className="landing-blueprint-grid" />
            <div className="landing-art-frame">
              <div className="landing-float-card landing-card-back">
                <span>YOUR DATA</span>
                <div className="landing-card-lines"><i /><i /><i /><i /></div>
              </div>
              <div className="landing-float-card landing-card-front">
                <small>INTELLIGENCE, YOUR WAY</small>
                <BrainCircuit size={62} strokeWidth={1.4} />
                <b>Train something<br /><span>meaningful.</span></b>
                <div className="landing-mini-chips"><i>LEARN</i><i>CREATE</i></div>
              </div>
              <span className="landing-orbit orbit-one" />
              <span className="landing-orbit orbit-two" />
              <span className="landing-spark spark-one">✦</span>
              <span className="landing-spark spark-two">✧</span>
            </div>
            <div className="landing-image-caption">
              <span><i /> SENSE STUDIO</span>
              <span>IDEA → MODEL → INSIGHT</span>
            </div>
          </div>
        </section>

        <div className="landing-footer">
          <span>Build with images, audio, movement, or text.</span>
          <span>Sign in to enter your private workspace <ArrowUpRight size={13} /></span>
        </div>
      </main>
    </div>
  );
}

function AdminUsers({ onNotice }: { onNotice: (message: string) => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [resettingId, setResettingId] = useState<number | null>(null);

  async function loadUsers() {
    setLoading(true);
    try {
      setUsers(await request<User[]>("/api/admin/users"));
    } catch (error) {
      onNotice(String(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function sendResetCode(user: User) {
    setResettingId(user.id);
    try {
      const result = await request<{ message: string }>(
        `/api/admin/users/${user.id}/password-reset`,
        { method: "POST" },
      );
      onNotice(result.message);
    } catch (error) {
      onNotice(String(error));
    } finally {
      setResettingId(null);
    }
  }

  return (
    <section className="admin-panel">
      <div className="sectionhead">
        <div>
          <small>SUPER-ADMIN</small>
          <h2>Account management</h2>
          <p>Send a one-time password-reset code to a user’s registered email.</p>
        </div>
        <button className="secondary admin-refresh" onClick={() => void loadUsers()} disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
          Refresh
        </button>
      </div>
      {loading ? (
        <div className="empty loading-panel" role="status">
          <LoaderCircle className="spin" /><b>Loading accounts…</b>
        </div>
      ) : users.length ? (
        <div className="admin-user-list">
          {users.map((account) => (
            <article className="admin-user" key={account.id}>
              <span className="admin-user-icon">
                {account.is_superadmin ? <ShieldCheck /> : <Mail />}
              </span>
              <div className="admin-user-details">
                <b>{account.name}{account.is_superadmin && <em>SUPER ADMIN</em>}</b>
                <span>{account.email}</span>
              </div>
              <button
                className="secondary"
                disabled={resettingId !== null}
                onClick={() => void sendResetCode(account)}
              >
                {resettingId === account.id ? (
                  <LoaderCircle className="spin" size={15} />
                ) : (
                  <Mail size={15} />
                )}
                {resettingId === account.id ? "Sending…" : "Send reset code"}
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty"><ShieldCheck /><b>No accounts found</b></div>
      )}
      <p className="admin-help">
        The user verifies the code and chooses a new password. Passwords are never emailed.
        They can enter an admin-sent code with “I already have a reset code” on the sign-in form.
      </p>
    </section>
  );
}

function NLPWorkspace({
  project,
  trained,
  onTrained,
  onNotice,
  onReady,
}: {
  project: Project;
  trained: ModelInfo | null;
  onTrained: (model: ModelInfo | null) => void;
  onNotice: (message: string) => void;
  onReady: () => void;
}) {
  const [classes, setClasses] = useState<string[]>([]);
  const [summary, setSummary] = useState<{ total: number; classes: Record<string, number> }>({
    total: 0,
    classes: {},
  });
  const [newClass, setNewClass] = useState("");
  const [label, setLabel] = useState("");
  const [examples, setExamples] = useState("");
  const [testText, setTestText] = useState("");
  const [algorithm, setAlgorithm] = useState("Logistic Regression");
  const [prediction, setPrediction] = useState<{ prediction: string; confidence: number | null } | null>(null);
  const [busy, setBusy] = useState<"class" | "sample" | "train" | "predict" | null>(null);
  const [loading, setLoading] = useState(true);
  const canTrain = Object.values(summary.classes).filter((count) => count >= 2).length >= 2;

  async function refresh() {
    try {
      const [classData, summaryData] = await Promise.all([
        request<{ name: string }[]>(`/api/projects/${project.id}/classes`),
        request<{ total: number; classes: Record<string, number> }>(
          `/api/projects/${project.id}/nlp/summary`,
        ),
      ]);
      const names = classData.map((item) => item.name);
      setClasses(names.length ? names : ["Positive", "Negative"]);
      setLabel((current) => current || names[0] || "Positive");
      setSummary(summaryData);
    } catch (error) {
      onNotice(String(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    setClasses([]);
    setSummary({ total: 0, classes: {} });
    setPrediction(null);
    void refresh();
  }, [project.id]);

  async function addClass() {
    const clean = newClass.trim();
    if (!clean) return;
    if (classes.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      onNotice("That class already exists.");
      return;
    }
    setBusy("class");
    try {
      const result = await request<{ name: string }>(
        `/api/projects/${project.id}/classes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: clean }),
        },
      );
      setClasses((current) => [...current, result.name]);
      setLabel(result.name);
      setNewClass("");
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusy(null);
    }
  }

  async function addExamples() {
    const texts = examples.split(/\r?\n/).map((text) => text.trim()).filter(Boolean);
    if (!label || !texts.length) {
      onNotice("Choose a class and enter at least one text example.");
      return;
    }
    setBusy("sample");
    try {
      await request(`/api/projects/${project.id}/samples/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, texts }),
      });
      setExamples("");
      onNotice(`${texts.length} text example${texts.length === 1 ? "" : "s"} added.`);
      await refresh();
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusy(null);
    }
  }

  async function train() {
    setBusy("train");
    try {
      const data = await request<ModelInfo & { status: string }>(
        `/api/projects/${project.id}/train`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ algorithm }),
        },
      );
      onTrained(data);
      onReady();
      onNotice("Training completed.");
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusy(null);
    }
  }

  async function predict() {
    if (!testText.trim()) {
      onNotice("Enter text to classify.");
      return;
    }
    setBusy("predict");
    try {
      const data = await request<{ prediction: string; confidence: number | null }>(
        `/api/projects/${project.id}/predict`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: testText }),
        },
      );
      setPrediction(data);
    } catch (error) {
      onNotice(String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="workgrid">
      <section className="panel">
        <h3>01 · Collect text examples</h3>
        <p>Use at least two examples for each of two or more classes.</p>
        <label>CLASS</label>
        <div className="nlp-class-row">
          <select
            className="multi-input"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          >
            {classes.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <input
            className="multi-input"
            value={newClass}
            onChange={(event) => setNewClass(event.target.value)}
            placeholder="New class"
            aria-label="New class name"
          />
          <button className="secondary" disabled={busy !== null} onClick={addClass}>
            {busy === "class" ? <LoaderCircle className="spin" /> : <Plus />}
          </button>
        </div>
        <label>EXAMPLES · ONE PER LINE</label>
        <textarea
          className="multi-textarea"
          value={examples}
          onChange={(event) => setExamples(event.target.value)}
          placeholder={"I love this product.\nThis is a great experience."}
        />
        <button
          className="primary"
          disabled={busy !== null || !label}
          onClick={addExamples}
        >
          {busy === "sample" ? <LoaderCircle className="spin" /> : <Plus size={15} />}
          {busy === "sample" ? "Adding…" : "Add examples"}
        </button>
        <div className="sample-summary">
          <b>{loading ? "Loading dataset…" : `${summary.total} examples collected`}</b>
          <div>
            {Object.entries(summary.classes).map(([name, count]) => (
              <span key={name}>
                {name}: {count}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div>
        <section className="panel">
          <h3>02 · Train your model</h3>
          <p>Train a text classifier from the labeled examples in this project.</p>
          <label>ALGORITHM</label>
          <select
            className="multi-input"
            value={algorithm}
            onChange={(event) => setAlgorithm(event.target.value)}
          >
            <option>Logistic Regression</option>
            <option>Naive Bayes</option>
            <option>Linear SVM</option>
            <option>Random Forest</option>
            <option>KNN</option>
          </select>
          <button
            className="primary"
            disabled={busy !== null || !canTrain}
            onClick={train}
          >
            {busy === "train" ? <LoaderCircle className="spin" /> : <BrainCircuit size={15} />}
            {busy === "train" ? "Training…" : "Train model"}
          </button>
          {trained && (
            <div className="result">
              <small>TRAINING COMPLETE</small>
              <h2>
                {trained.accuracy == null
                  ? "Evaluation unavailable"
                  : `${Math.round(trained.accuracy * 100)}% accuracy`}
              </h2>
              <p>
                {trained.samples} training examples · {trained.algorithm}
              </p>
            </div>
          )}
        </section>

        <section className="panel">
          <h3>03 · Test a prediction</h3>
          <p>Try new text to see which class the model predicts.</p>
          <textarea
            className="multi-textarea"
            value={testText}
            onChange={(event) => setTestText(event.target.value)}
            placeholder="Enter text to classify..."
          />
          <button
            className="secondary"
            disabled={!trained || busy !== null}
            onClick={predict}
          >
            {busy === "predict" ? <LoaderCircle className="spin" /> : <Sparkles size={14} />}
            {busy === "predict" ? "Predicting…" : "Predict"}
          </button>
          {prediction && (
            <div className="result">
              <small>PREDICTED CLASS</small>
              <h2>{prediction.prediction}</h2>
              {prediction.confidence !== null && (
                <p>{Math.round(prediction.confidence * 100)}% model confidence</p>
              )}
            </div>
          )}
        </section>
      </div>
      <p className="multi-note">
        <CheckCircle2 size={14} />
        Examples and trained models are saved to this project in your account.
      </p>
    </div>
  );
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("sense_studio_token") || "");
  const [user, setUser] = useState<User | null>(storedUser);
  const [authReady, setAuthReady] = useState(
    () => !localStorage.getItem("sense_studio_token"),
  );
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [page, setPage] = useState<Page>("overview");
  const [active, setActive] = useState<Project | null>(null);
  const [projectLoading, setProjectLoading] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [trained, setTrained] = useState<ModelInfo | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<"login" | "register">("login");
  const [createOpen, setCreateOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [newProjectType, setNewProjectType] = useState<TaskType>("image");
  const [creating, setCreating] = useState(false);

  async function refreshProjects() {
    setProjectsLoading(true);
    if (!token) {
      setProjects([]);
      setProjectsLoading(false);
      return;
    }

    try {
      const health = await fetch(`${API}/health`);
      if (!health.ok) throw new Error(`API health check failed (${health.status})`);

      const response = await fetch(`${API}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        setProjects([]);
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Could not load projects");
      setProjects(data);
    } catch (error) {
      setProjects([]);
      setNotice(String(error));
    } finally {
      setProjectsLoading(false);
    }
  }

  useEffect(() => {
    void refreshProjects();
    if (!token) {
      setUser(null);
      setAuthReady(true);
      return;
    }
    setAuthReady(false);
    let cancelled = false;
    void request<User>("/api/auth/me", {}, token)
      .then((profile) => {
        if (cancelled) return;
        setUser(profile);
        localStorage.setItem("sense_studio_user", JSON.stringify(profile));
        setAuthReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem("sense_studio_token");
        localStorage.removeItem("sense_studio_user");
        setToken("");
        setUser(null);
        setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 275);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function openAuth(mode: "login" | "register" = "login") {
    setAuthInitialMode(mode);
    setAuthOpen(true);
  }

  function showCreate(type: TaskType = "image") {
    if (!authReady) {
      return (
        <div className="session-loading" role="status" aria-label="Checking your session">
          <LoaderCircle className="spin" size={25} />
        </div>
      );
    }

    if (!token || !user) {
      setNotice("Sign in to create a project.");
      openAuth("login");
      return;
    }
    setNewProjectType(type);
    setCreateOpen(true);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    try {
      const project = await request<Project>("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newProjectName.trim(),
          description: newProjectDescription.trim(),
          task_type: newProjectType,
        }),
      });
      setProjects((current) => [project, ...current]);
      setNewProjectName("");
      setNewProjectDescription("");
      setCreateOpen(false);
      setPage("overview");
      await openProject(project);
    } catch (error) {
      setNotice(String(error));
    } finally {
      setCreating(false);
    }
  }

  async function openProject(project: Project) {
    setActive(project);
    setPage("overview");
    setTrained(null);
    setProjectLoading(true);
    setOpeningId(project.id);
    try {
      const path =
        project.task_type === "nlp"
          ? `/api/projects/${project.id}/models`
          : `/api/projects/${project.id}/feature-models`;
      const models = await request<(ModelInfo & { id?: number; metrics?: { accuracy?: number | null } })[]>(path);
      const latest = models[0];
      if (latest) {
        setTrained({
          model_id: latest.model_id ?? latest.id!,
          algorithm: latest.algorithm,
          samples: latest.samples,
          accuracy: latest.accuracy ?? latest.metrics?.accuracy ?? null,
          metrics: latest.metrics,
        });
      }
    } catch (error) {
      setNotice(String(error));
    } finally {
      setProjectLoading(false);
      setOpeningId(null);
    }
  }

  async function deleteProject(project: Project) {
    if (!window.confirm(`Delete “${project.name}” and its saved data?`)) return;
    setDeletingId(project.id);
    try {
      await request(`/api/projects/${project.id}`, { method: "DELETE" });
      setProjects((current) => current.filter((item) => item.id !== project.id));
      if (active?.id === project.id) {
        setActive(null);
        setTrained(null);
      }
      setNotice("Project deleted.");
    } catch (error) {
      setNotice(String(error));
    } finally {
      setDeletingId(null);
    }
  }

  function handleAuthenticated(nextToken: string, profile: User) {
    localStorage.setItem("sense_studio_token", nextToken);
    localStorage.setItem("sense_studio_user", JSON.stringify(profile));
    setAuthReady(false);
    setToken(nextToken);
    setUser(profile);
    setNotice(`Welcome, ${profile.name}.`);
  }

  function logout() {
    localStorage.removeItem("sense_studio_token");
    localStorage.removeItem("sense_studio_user");
    setToken("");
    setUser(null);
    setProjects([]);
    setActive(null);
    setTrained(null);
    setPage("overview");
  }

  const isModelPage = page === "models";
  const eligibleProjects = isModelPage
    ? projects.filter((project) => project.status === "ready")
    : projects;
  const visibleProjects = eligibleProjects.filter((project) =>
    `${project.name} ${project.description} ${project.task_type}`
      .toLowerCase()
      .includes(debouncedSearch),
  );
  const trainedCount = projects.filter((project) => project.status === "ready").length;
  const pageTitle = pageTitles[page];

  if (!token || !user) {
    return (
      <>
        <LandingPage onSignIn={() => openAuth("login")} onRegister={() => openAuth("register")} />
        {authOpen && (
          <AuthPanel
            api={API}
            initialMode={authInitialMode}
            onClose={() => setAuthOpen(false)}
            onAuthenticated={handleAuthenticated}
          />
        )}
      </>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brandicon"><BrainCircuit size={20} /></span>
          <div><b>Sense<span>.</span></b><small>STUDIO</small></div>
        </div>
        <p className="navlabel">WORKSPACE</p>
        <button
          className={`nav${!active && page === "overview" ? " active" : ""}`}
          onClick={() => { setActive(null); setPage("overview"); }}
        >
          <Sparkles /> Overview
        </button>
        <button
          className={`nav${!active && page === "projects" ? " active" : ""}`}
          onClick={() => { setActive(null); setPage("projects"); setSearch(""); }}
        >
          <FolderKanban /> My projects <em>{projects.length}</em>
        </button>
        {user.is_superadmin && (
          <button
            className={`nav${!active && page === "admin" ? " active" : ""}`}
            onClick={() => { setActive(null); setPage("admin"); }}
          >
            <ShieldCheck /> Account management
          </button>
        )}
        <p className="navlabel">CREATE</p>
        {studios.map(({ type, name, icon: Icon }) => (
          <button className="nav" key={type} onClick={() => showCreate(type)}>
            <Icon /> {name}
          </button>
        ))}
        <p className="navlabel">LIVE AI</p>
        {liveTools.map(({ page: toolPage, name, icon: Icon }) => (
          <button
            className={`nav${!active && page === toolPage ? " active" : ""}`}
            key={toolPage}
            onClick={() => { setActive(null); setPage(toolPage); }}
          >
            <Icon /> {name}
          </button>
        ))}
        <div className="sidebottom">
          <div className="tip">
            <Sparkles />
            <b>Build something intelligent</b>
            <p>Start with examples. Your model learns from the data you collect.</p>
            <button onClick={() => showCreate("image")}>Create a project →</button>
          </div>
          <span className="user-chip side-user">{user.name}</span>
          <button className="nav logout" onClick={logout}>Sign out</button>
          <small>Sense Studio · Local workspace</small>
        </div>
      </aside>

      <main>
        <header>
          <div><span>Workspace</span> <b>/ {active?.name || pageTitle}</b></div>
          <nav className="mobile-nav" aria-label="Primary navigation">
            <button
              aria-label="Overview"
              className={!active && page === "overview" ? "active" : ""}
              onClick={() => { setActive(null); setPage("overview"); }}
            >
              <Sparkles size={14} /><span>Home</span>
            </button>
            <button
              aria-label="Projects"
              className={!active && page === "projects" ? "active" : ""}
              onClick={() => { setActive(null); setPage("projects"); setSearch(""); }}
            >
              <FolderKanban size={14} /><span>Projects</span>
            </button>
            <button
              aria-label="Models"
              className={!active && page === "models" ? "active" : ""}
              onClick={() => { setActive(null); setPage("models"); setSearch(""); }}
            >
              <BrainCircuit size={14} /><span>Models</span>
            </button>
            {liveTools.map(({ page: toolPage, name, icon: Icon }) => (
              <button
                aria-label={name}
                className={!active && page === toolPage ? "active" : ""}
                key={toolPage}
                onClick={() => { setActive(null); setPage(toolPage); }}
              >
                <Icon size={14} /><span>{name.split(" ")[0]}</span>
              </button>
            ))}
            {user.is_superadmin && (
              <button
                aria-label="Admin"
                className={!active && page === "admin" ? "active" : ""}
                onClick={() => { setActive(null); setPage("admin"); }}
              >
                <ShieldCheck size={14} /><span>Admin</span>
              </button>
            )}
          </nav>
          <div className="header-actions">
            <button
              className="header-create"
              onClick={() => showCreate()}
              aria-label="Create a new project"
              title="Create a new project"
            >
              <Plus size={14} />
              <span>New project</span>
            </button>
            {active && trained && (
              <ModelExportButton
                api={API}
                projectId={active.id}
                modelId={trained.model_id}
                kind={active.task_type}
                onNotice={setNotice}
              />
            )}
            <span className="user-chip">{user.name}</span>
            <ThemeToggle />
          </div>
        </header>

        <div className="content">
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={15} /></button>
            </div>
          )}

          {active ? (
            <>
              <button className="back" onClick={() => { setActive(null); setPage("projects"); }}>
                <ArrowLeft size={15} /> Back to projects
              </button>
              <div className="worktitle">
                <div>
                  <small>{active.task_type.toUpperCase()} STUDIO</small>
                  <h1>{active.name}</h1>
                  <p>{active.description || "Collect examples, train your model, and test predictions."}</p>
                </div>
                <span>{active.status === "ready" ? "MODEL READY" : "IN PROGRESS"}</span>
              </div>
              {projectLoading ? (
                <div className="empty loading-panel" role="status">
                  <LoaderCircle className="spin" />
                  <b>Loading your project…</b>
                </div>
              ) : active.task_type === "nlp" ? (
                <NLPWorkspace
                  key={active.id}
                  project={active}
                  trained={trained}
                  onTrained={setTrained}
                  onNotice={setNotice}
                  onReady={() => setProjects((current) =>
                    current.map((item) => item.id === active.id ? { ...item, status: "ready" } : item),
                  )}
                />
              ) : (
                <MultimodalStudio
                  key={active.id}
                  project={active}
                  api={API}
                  onNotice={setNotice}
                  onTrained={setTrained}
                  onReady={() => setProjects((current) =>
                    current.map((item) => item.id === active.id ? { ...item, status: "ready" } : item),
                  )}
                />
              )}
            </>
          ) : page === "admin" ? (
            <AdminUsers onNotice={setNotice} />
          ) : page === "object-detection" ? (
            <YOLOObjectDetection key={page} mode="objects" />
          ) : page === "person-detection" ? (
            <YOLOObjectDetection key={page} mode="people" />
          ) : page === "crowd-counting" ? (
            <YOLOObjectDetection key={page} mode="crowd" />
          ) : page === "greeting" ? (
            <YOLOObjectDetection key={page} mode="greeting" />
          ) : page === "overview" ? (
            <>
              <section className="hero">
                <div>
                  <div className="eyebrow"><Sparkles size={13} /> YOUR IDEAS, LEARNING FROM EXAMPLES</div>
                  <h1>Make your data<br /><span>make sense.</span></h1>
                  <p>Build and train custom machine-learning models with your own examples.</p>
                  <button className="primary" onClick={() => showCreate("image")}>
                    <Plus size={15} /> Create a project
                  </button>
                </div>
                <div className="heroart">
                  <img
                    className="hero-photo"
                    src="https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=1100&q=85"
                    alt=""
                    aria-hidden="true"
                  />
                  <span className="halo" aria-hidden="true" />
                  <BrainCircuit size={68} />
                  <span className="hero-label hero-label-train">TRAIN</span>
                  <span className="hero-label hero-label-learn">LEARN</span>
                  <span className="hero-label hero-label-create">CREATE</span>
                  <span className="hero-label hero-label-explore">EXPLORE</span>
                </div>
              </section>
              <div className="stats">
                <button className="stat-card" onClick={() => { setPage("projects"); setSearch(""); }}>
                  <FolderKanban /><b>{projects.length}</b><small>Total projects</small>
                </button>
                <button className="stat-card" onClick={() => { setPage("models"); setSearch(""); }}>
                  <BrainCircuit /><b>{trainedCount}</b><small>Trained models</small>
                </button>
              </div>
              <section>
                <div className="sectionhead">
                  <div><small>CHOOSE YOUR STARTING POINT</small><h2>Explore the studios</h2><p>Pick a model type and create a project to get started.</p></div>
                </div>
                <div className="grid">
                  {studios.map(({ type, name, description, label, image, icon: Icon, color }) => (
                    <button className="studio" key={type} onClick={() => showCreate(type)}>
                      <img className="studio-photo" src={image} alt="" loading="lazy" />
                      <span className={`studioicon ${color}`}><Icon /></span>
                      <small>{label}</small>
                      <h3>{name}</h3>
                      <p>{description}</p>
                      <b>Create project →</b>
                    </button>
                  ))}
                </div>
              </section>
              <section className="live-modules">
                <div className="sectionhead">
                  <div><small>RUN LOCALLY IN YOUR BROWSER</small><h2>Live AI tools</h2><p>Use a camera or image for instant, on-device analysis.</p></div>
                </div>
                <div className="live-module-grid">
                  {liveTools.map(({ page: toolPage, name, label, description, icon: Icon }) => (
                    <button
                      className="studio live-module-card"
                      key={toolPage}
                      onClick={() => setPage(toolPage)}
                    >
                      <span className="studioicon purple"><Icon /></span>
                      <small>{label}</small>
                      <h3>{name}</h3>
                      <p>{description}</p>
                      <b>Open tool →</b>
                    </button>
                  ))}
                </div>
              </section>
              <ProjectList
                title="Recent projects"
                subtitle="Pick up where you left off."
                projects={visibleProjects.slice(0, 4)}
                totalCount={projects.length}
                authenticated={Boolean(token)}
                loading={projectsLoading}
                search={search}
                openingId={openingId}
                deletingId={deletingId}
                onSearch={setSearch}
                onCreate={() => showCreate()}
                onOpen={openProject}
                onDelete={deleteProject}
                onSignIn={() => setAuthOpen(true)}
                onViewAll={() => { setPage("projects"); setSearch(""); }}
                compact
              />
            </>
          ) : (
            <ProjectList
              title={page === "models" ? "Trained models" : "My projects"}
              subtitle={page === "models" ? "Open a project to test or export its model." : "Your saved machine-learning projects."}
              projects={visibleProjects}
              totalCount={eligibleProjects.length}
              authenticated={Boolean(token)}
              loading={projectsLoading}
              search={search}
              openingId={openingId}
              deletingId={deletingId}
              onSearch={setSearch}
              onCreate={() => showCreate()}
              onOpen={openProject}
              onDelete={deleteProject}
              onSignIn={() => setAuthOpen(true)}
            />
          )}
        </div>
        <footer><span>Sense Studio</span><span>Collect examples · Train models · Explore ideas</span></footer>
      </main>

      {authOpen && (
        <AuthPanel
          api={API}
          initialMode={authInitialMode}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
      )}
      {createOpen && (
        <div className="overlay">
          <form className="modal" onSubmit={createProject}>
            <button type="button" className="close" onClick={() => setCreateOpen(false)}><X /></button>
            <small>NEW MACHINE-LEARNING PROJECT</small>
            <h2>Create a project</h2>
            <p>Choose a studio, name your project, and start collecting examples.</p>
            <label>PROJECT NAME</label>
            <input
              required
              maxLength={150}
              value={newProjectName}
              onChange={(event) => setNewProjectName(event.target.value)}
              placeholder="e.g. Product feedback classifier"
            />
            <label>DESCRIPTION · OPTIONAL</label>
            <textarea
              value={newProjectDescription}
              onChange={(event) => setNewProjectDescription(event.target.value)}
              placeholder="What are you building?"
            />
            <label>STUDIO</label>
            <div className="choices">
              {studios.map(({ type, name, icon: Icon }) => (
                <button
                  type="button"
                  className={newProjectType === type ? "chosen" : ""}
                  key={type}
                  onClick={() => setNewProjectType(type)}
                >
                  <Icon size={16} /> {name}
                </button>
              ))}
            </div>
            <button className="primary submit" disabled={creating}>
              {creating ? <LoaderCircle className="spin" /> : <Plus size={15} />}
              {creating ? "Creating…" : "Create project"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
