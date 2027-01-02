import { Dispatch, RefObject, SetStateAction, useEffect, useRef, useState, useSyncExternalStore } from "react";

// TypeScript has types for the results, but not for the recognition itself.
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const failed = "Voice typing failed. You can still type.";
const errors: Record<string, string> = {
  "not-allowed": "Mic is blocked. Allow it in your browser settings.",
  "service-not-allowed": "Voice typing is off on this device or browser. On iPhone, turn on Siri.",
  "audio-capture": "No microphone found.",
  "no-speech": "No speech heard. Tap the mic to try again.",
  network: "Voice typing could not connect. Check your internet.",
  "language-not-supported": "This browser cannot listen in Filipino. You can still type.",
};

const getRecognition = () => {
  const speech = window as unknown as SpeechWindow;
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
};
const noChanges = () => () => {};

// Without its handlers, late words and errors go nowhere.
function drop(ref: RefObject<Recognition | null>) {
  const old = ref.current;
  if (!old) return;
  ref.current = null;
  old.onstart = old.onresult = old.onerror = old.onend = null;
  old.abort();
}

// Adds spoken words to the message box. It never sends. It must be inside the form of that box.
export default function MicButton({ setText, maxLength, disabled = false }: {
  setText: Dispatch<SetStateAction<string>>;
  maxLength?: number;
  disabled?: boolean;
}) {
  const supported = useSyncExternalStore(noChanges, () => Boolean(getRecognition()), () => false);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const recognitionRef = useRef<Recognition | null>(null);

  // Stops on send, on leaving the screen, and when the box gets disabled.
  useEffect(() => {
    const form = buttonRef.current?.form;
    const reset = () => {
      drop(recognitionRef);
      setListening(false);
      setNote("");
    };
    form?.addEventListener("submit", reset);
    return () => {
      form?.removeEventListener("submit", reset);
      reset();
    };
  }, [supported, disabled]);

  const ended = () => {
    // The Stop button goes away, so its focus goes to the mic button.
    if (stopRef.current && stopRef.current === document.activeElement) buttonRef.current?.focus();
    setListening(false);
  };

  const toggle = () => {
    if (listening) {
      // Not dropped, so the last words still come in.
      recognitionRef.current?.stop();
      ended();
      return;
    }
    drop(recognitionRef);
    setNote("");
    const SpeechRecognition = getRecognition();
    if (!SpeechRecognition) return;
    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = "fil-PH";
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onstart = () => setListening(true);
      recognition.onresult = ({ resultIndex, results }) => {
        const words = Array.from(results)
          .slice(resultIndex)
          .filter((result) => result.isFinal)
          .map((result) => result[0].transcript.trim())
          .filter(Boolean)
          .join(" ");
        if (words) setText((current) => `${current.trimEnd()} ${words}`.trimStart().slice(0, maxLength));
      };
      recognition.onerror = ({ error }) => {
        if (error !== "aborted") setNote(errors[error] ?? failed);
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        ended();
      };
      recognition.start();
    } catch {
      drop(recognitionRef);
      setNote(failed);
    }
  };

  if (!supported) return null;
  return (
    <>
      <div className={listening || note ? "mic-row" : "sr-only"}>
        {listening && <span className="pulse-dot" aria-hidden="true" />}
        <span className={listening ? "accent" : undefined} role="status">{listening ? "Listening…" : note}</span>
        {listening && (
          <button type="button" ref={stopRef} onClick={toggle}>
            <StopIcon />Stop
          </button>
        )}
      </div>
      <button
        className={listening ? "composer-button mic-button--on" : "composer-button"}
        type="button"
        ref={buttonRef}
        onClick={toggle}
        disabled={disabled}
        aria-label={listening ? "Stop voice typing" : "Start voice typing"}
      >
        <MicIcon />
      </button>
    </>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="1" />
    </svg>
  );
}
