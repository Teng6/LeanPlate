import { useEffect, useRef, useState } from "react";
import MicButton from "./MicButton";
import { Api, ArrowUpIcon, PageHeader, errorText } from "./shared";

const questions = ["How am I doing today?", "What can I eat to get more protein?", "How much did I spend on food this week?"];

const noReply = "Could not reach the coach. Check your internet and try again";

// The button that was tapped goes away, so give the focus to the title.
const focusTitle = () => document.getElementById("page-title")?.focus({ preventScroll: true });

// Used in the parent, so the chat and a running request survive leaving the page.
export function useCoach(api: Api, open: boolean) {
  const [messages, setMessages] = useState<{ from: "user" | "coach"; text: string }[]>([]);
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [limited, setLimited] = useState(false);
  const lock = useRef(false); // Two taps can come before the buttons are disabled.

  // Cleared on leaving, so the coach works again the next day. A limit that comes while away still shows.
  useEffect(() => {
    if (open) return () => setLimited(false);
  }, [open]);

  const ask = async (message: string) => {
    lock.current = true;
    setWaiting(true);
    setError("");
    try {
      const { reply } = await api("/chat", noReply, { message }) as { reply: string };
      setMessages((current) => [...current, { from: "coach", text: reply }]);
    } catch (cause: unknown) {
      if (cause instanceof Error && cause.cause === 429) setLimited(true);
      else setError(errorText(cause, noReply));
    } finally {
      lock.current = false;
      setWaiting(false);
    }
  };

  const send = (message: string) => {
    if (!message || lock.current) return false;
    setMessages((current) => [...current, { from: "user", text: message }]);
    void ask(message);
    return true;
  };

  // After an error, the last message is the one without an answer.
  const retry = () => {
    if (!lock.current) void ask(messages[messages.length - 1].text);
  };

  return { messages, text, setText, waiting, error, limited, send, retry };
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export default function CoachView({ coach, onBack }: { coach: ReturnType<typeof useCoach>; onBack: () => void }) {
  const { messages, text, setText, waiting, error, limited, send, retry } = coach;
  const chatRef = useRef<HTMLElement>(null);

  // "nearest" shows a reply that is taller than the screen from its start.
  useEffect(() => {
    chatRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [messages, waiting, error, limited]);

  return (
    <>
      <PageHeader title="Coach" onBack={onBack} />
      {messages.length === 0 ? (
        <section className="coach-start">
          <h2>Ask about your food</h2>
          <p className="view-note">The coach looks at your meals, spending, weight, goal and newest meal plan.</p>
          {questions.map((question) => (
            <button
              className="resume"
              type="button"
              key={question}
              onClick={() => {
                send(question);
                focusTitle();
              }}
            >
              {question}
              <ArrowUpIcon />
            </button>
          ))}
        </section>
      ) : (
        <section className="chat coach-chat" role="log" aria-label="Chat with the coach" ref={chatRef}>
          {messages.map((message, index) => (
            <p className={`message message--${message.from}`} key={index}>
              <span className="sr-only">{message.from === "user" ? "You: " : "Coach: "}</span>
              {message.text}
            </p>
          ))}
          {waiting && <p className="message message--coach coach-thinking" role="status">Coach is thinking…</p>}
          {error && (
            <div className="analysis-error" role="alert">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => {
                  retry();
                  focusTitle();
                }}
              >
                Try again
              </button>
            </div>
          )}
          {limited && (
            <div className="coach-limit" role="status">
              <ClockIcon />
              <p>No more messages today. Come back tomorrow. You can still log meals.</p>
            </div>
          )}
        </section>
      )}
      <div className="coach-bar">
        <form
          className="bottom-input-bar"
          onSubmit={(event) => {
            event.preventDefault();
            if (send(text.trim())) setText("");
          }}
        >
          <div className="composer-controls">
            <label className="sr-only" htmlFor="coach-input">Ask the coach</label>
            <input
              id="coach-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Ask the coach"
              maxLength={1000}
              autoComplete="off"
              enterKeyHint="send"
              disabled={limited}
            />
            <MicButton setText={setText} maxLength={1000} disabled={limited} />
            <button type="submit" aria-label="Send message" disabled={waiting || limited || !text.trim()}>
              <ArrowUpIcon />
            </button>
          </div>
        </form>
        <p>The coach can be wrong. Check important things.</p>
      </div>
    </>
  );
}
