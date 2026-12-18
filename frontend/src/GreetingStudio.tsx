import { MessageSquareText, Mic, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

function chooseDefaultVoice(voices: SpeechSynthesisVoice[]) {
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

export default function GreetingStudio() {
  const [message, setMessage] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const utteranceIdRef = useRef(0);

  useEffect(() => {
    if (!("speechSynthesis" in window)) {
      setError("This browser does not support built-in speech synthesis.");
      return;
    }

    const updateVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      setVoices(availableVoices);
      setSelectedVoiceURI((current) => {
        if (current && availableVoices.some((voice) => voice.voiceURI === current)) {
          return current;
        }
        return chooseDefaultVoice(availableVoices)?.voiceURI ?? "";
      });
    };

    updateVoices();
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices);
    return () => {
      utteranceIdRef.current++;
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices);
      window.speechSynthesis.cancel();
    };
  }, []);

  const selectedVoice = useMemo(
    () => voices.find((voice) => voice.voiceURI === selectedVoiceURI),
    [selectedVoiceURI, voices],
  );

  const speakMessage = () => {
    const text = message.trim();
    if (!text) {
      setError("Write a greeting before starting playback.");
      setStatus("");
      return;
    }
    if (!("speechSynthesis" in window)) {
      setError("This browser does not support built-in speech synthesis.");
      return;
    }

    const utteranceId = ++utteranceIdRef.current;
    window.speechSynthesis.cancel();
    setError("");
    setStatus("");
    const utterance = new SpeechSynthesisUtterance(text);
    if (selectedVoice) {
      utterance.voice = selectedVoice;
      utterance.lang = selectedVoice.lang;
    } else {
      utterance.lang = "en-IN";
    }
    utterance.rate = 0.94;
    utterance.pitch = 1.08;
    utterance.volume = 1;
    utterance.onend = () => {
      if (utteranceIdRef.current !== utteranceId) return;
      setSpeaking(false);
      setStatus("Greeting finished.");
    };
    utterance.onerror = (event) => {
      if (
        utteranceIdRef.current !== utteranceId ||
        event.error === "canceled" ||
        event.error === "interrupted"
      ) {
        return;
      }
      setSpeaking(false);
      setError(`Speech playback failed: ${event.error}.`);
    };
    setSpeaking(true);
    try {
      window.speechSynthesis.speak(utterance);
    } catch (speechError) {
      setSpeaking(false);
      setError(
        speechError instanceof Error
          ? speechError.message
          : "Could not start speech playback.",
      );
    }
  };

  const stopSpeaking = () => {
    utteranceIdRef.current++;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setStatus("Playback stopped.");
  };

  return (
    <div className="greeting-page">
      <header className="greeting-heading">
        <div>
          <div className="greeting-eyebrow">
            <MessageSquareText size={16} aria-hidden="true" />
            <span>LIVE AI · MODULE 04</span>
          </div>
          <h1>Voice Greeting</h1>
          <p>
            Write a message and hear it spoken with a built-in English voice.
            No audio is sent to a server.
          </p>
        </div>
        <span className="greeting-local-tag">On this device</span>
      </header>

      <div className="greeting-layout">
        <section className="greeting-panel" aria-label="Compose greeting">
          <label htmlFor="greeting-message">YOUR MESSAGE</label>
          <textarea
            id="greeting-message"
            maxLength={500}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              setError("");
              setStatus("");
            }}
            placeholder="Write the greeting you want spoken…"
          />
          <div className="greeting-character-count">{message.length}/500</div>

          <label htmlFor="greeting-voice">DEVICE VOICE</label>
          <select
            id="greeting-voice"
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

          <div className="greeting-voice-note">
            <Volume2 size={17} aria-hidden="true" />
            <p>
              A feminine English (India) voice is preferred when available,
              with the closest English voice as fallback. Voice quality and
              accent depend on the voices installed on this device.
            </p>
          </div>

          <div className="greeting-actions">
            <button
              className="yolo-button yolo-button-primary"
              type="button"
              onClick={speakMessage}
              disabled={speaking || !message.trim()}
            >
              <Mic size={17} aria-hidden="true" />
              {speaking ? "Speaking…" : "Speak greeting"}
            </button>
            {speaking && (
              <button
                className="yolo-button yolo-button-secondary"
                type="button"
                onClick={stopSpeaking}
              >
                Stop
              </button>
            )}
          </div>
          {error && <p className="yolo-error" role="alert">{error}</p>}
          {status && <p className="greeting-status" role="status">{status}</p>}
        </section>

        <aside className="greeting-preview" aria-label="Greeting preview">
          <span className="greeting-preview-icon">
            <Volume2 size={23} aria-hidden="true" />
          </span>
          <small>PREVIEW</small>
          <p>{message.trim() || "Your written greeting will appear here."}</p>
          <span className="greeting-voice-selected">
            {selectedVoice
              ? `${selectedVoice.name} · ${selectedVoice.lang}`
              : "Browser speech voice"}
          </span>
        </aside>
      </div>
    </div>
  );
}
