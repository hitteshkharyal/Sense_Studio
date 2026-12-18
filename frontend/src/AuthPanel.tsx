import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, LoaderCircle, X } from "lucide-react";

type AuthMode = "login" | "register";
type Step =
  | "login"
  | "register"
  | "verify-registration"
  | "request-reset"
  | "complete-reset";
type User = {
  id: number;
  name: string;
  email: string;
  is_superadmin: boolean;
};

type Props = {
  api: string;
  initialMode?: AuthMode;
  onClose: () => void;
  onAuthenticated: (token: string, user: User) => void;
};

export default function AuthPanel({
  api,
  initialMode = "login",
  onClose,
  onAuthenticated,
}: Props) {
  const [step, setStep] = useState<Step>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function send(path: string, body: Record<string, string>) {
    const response = await fetch(`${api}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const retryAfter = Number(response.headers.get("Retry-After"));
      const retryMessage =
        response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0
          ? ` Try again in ${Math.ceil(retryAfter / 60)} minute(s).`
          : "";
      throw new Error(`${data.detail || `Request failed (${response.status})`}${retryMessage}`);
    }
    return data;
  }

  function changeStep(next: Step) {
    setStep(next);
    setError("");
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (step === "login") {
        const data = await send("/api/auth/login", { email, password });
        onAuthenticated(data.access_token, data.user);
        onClose();
      } else if (step === "register") {
        const data = await send("/api/auth/register/request-otp", {
          name,
          email,
          password,
        });
        setStep("verify-registration");
        setMessage(data.message);
      } else if (step === "verify-registration") {
        const data = await send("/api/auth/register/verify-otp", { email, otp });
        onAuthenticated(data.access_token, data.user);
        onClose();
      } else if (step === "request-reset") {
        const data = await send("/api/auth/password-reset/request-otp", { email });
        setStep("complete-reset");
        setMessage(data.message);
      } else {
        const data = await send("/api/auth/password-reset/verify-otp", {
          email,
          otp,
          new_password: password,
        });
        setPassword("");
        setOtp("");
        setStep("login");
        setMessage(data.message);
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The request could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }

  const registration = step === "register" || step === "verify-registration";
  const reset = step === "request-reset" || step === "complete-reset";
  const title =
    step === "login"
      ? "Welcome back"
      : step === "register"
        ? "Create your account"
        : step === "verify-registration"
          ? "Verify your email"
          : step === "request-reset"
            ? "Reset your password"
            : "Choose a new password";

  return (
    <div className="overlay">
      <form className="modal auth-modal" onSubmit={submit}>
        <button type="button" className="close" onClick={onClose} aria-label="Close">
          <X />
        </button>
        <small>YOUR SENSE STUDIO ACCOUNT</small>
        <h2>{title}</h2>
        <p>
          {step === "verify-registration"
            ? "Enter the 6-digit code sent to your email address."
            : step === "complete-reset"
              ? "Enter the code sent to your registered email, then choose a new password."
              : step === "request-reset"
                ? "We’ll email a one-time code if this address has an account."
                : "Sign in to your Sense Studio workspace."}
        </p>

        {registration && step === "register" && (
          <>
            <label htmlFor="auth-name">NAME</label>
            <input
              id="auth-name"
              required
              minLength={2}
              maxLength={120}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your name"
            />
          </>
        )}

        {(step === "login" || step === "register" || reset || step === "verify-registration") && (
          <>
            <label htmlFor="auth-email">EMAIL</label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              readOnly={step === "verify-registration"}
            />
          </>
        )}

        {(step === "login" || step === "register") && (
          <>
            <label htmlFor="auth-password">PASSWORD</label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={step === "register" ? 10 : 1}
              maxLength={128}
              autoComplete={step === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={step === "register" ? "At least 10 characters" : "Your password"}
            />
          </>
        )}

        {(step === "verify-registration" || step === "complete-reset") && (
          <>
            <label htmlFor="auth-otp">EMAIL CODE</label>
            <input
              id="auth-otp"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="6-digit code"
            />
          </>
        )}

        {step === "complete-reset" && (
          <>
            <label htmlFor="new-password">NEW PASSWORD</label>
            <input
              id="new-password"
              type="password"
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 10 characters"
            />
          </>
        )}

        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="auth-message" role="status">{message}</p>}

        <button className="primary submit" disabled={busy}>
          {busy ? <LoaderCircle className="spin" /> : null}
          {busy
            ? "Please wait…"
            : step === "login"
              ? "Sign in"
              : step === "register"
                ? "Email me a verification code"
                : step === "verify-registration"
                  ? "Verify and create account"
                  : step === "request-reset"
                    ? "Request password reset"
                    : "Save new password"}
        </button>

        <div className="auth-links">
          {step === "login" && (
            <>
              <button type="button" className="auth-switch" onClick={() => changeStep("register")}>
                Create an account
              </button>
              <button type="button" className="auth-switch" onClick={() => changeStep("request-reset")}>
                Request password reset
              </button>
              <button type="button" className="auth-switch" onClick={() => changeStep("complete-reset")}>
                I already have a reset code
              </button>
            </>
          )}
          {step === "register" && (
            <button type="button" className="auth-switch" onClick={() => changeStep("login")}>
              <ArrowLeft size={13} /> Back to sign in
            </button>
          )}
          {step === "verify-registration" && (
            <button type="button" className="auth-switch" onClick={() => changeStep("register")}>
              Use a different email
            </button>
          )}
          {step === "request-reset" && (
            <button type="button" className="auth-switch" onClick={() => changeStep("login")}>
              <ArrowLeft size={13} /> Back to sign in
            </button>
          )}
          {step === "complete-reset" && (
            <button type="button" className="auth-switch" onClick={() => changeStep("request-reset")}>
              Request another code
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
