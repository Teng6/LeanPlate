import Image from "next/image";
import { ComponentProps, Dispatch, KeyboardEvent, SetStateAction, useLayoutEffect, useRef } from "react";
import MicButton from "./MicButton";
import { ArrowUpIcon, CameraIcon, CloseIcon } from "./shared";

// Up to four lines (the CSS has the limit), then it scrolls.
function fit(box: HTMLTextAreaElement) {
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight}px`;
  // Spoken words are added at the end, when the box has no focus.
  if (document.activeElement !== box) box.scrollTop = box.scrollHeight;
}

// The chat box of the meal chat and the coach. Other props go to the text box.
export default function Composer({ label, text, setText, hint, micDisabled, canSend, sendLabel, onSend, onPhoto, photo, onRemovePhoto, ...box }: {
  label: string;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  hint?: string;
  micDisabled?: boolean;
  canSend: boolean;
  sendLabel: string;
  onSend: () => void;
  onPhoto?: () => void; // Without it there is no camera button.
  photo?: { url: string; name: string } | null;
  onRemovePhoto?: () => void;
} & ComponentProps<"textarea">) {
  const formRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (boxRef.current) fit(boxRef.current);
  }, [text]);

  // The page and its messages keep clear of the chat box, so the CSS needs its real height.
  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const page = document.documentElement;
    let width = form.offsetWidth;
    const measure = () => {
      if (form.offsetWidth !== width && boxRef.current) {
        width = form.offsetWidth;
        fit(boxRef.current);
      }
      // At the end of the page, a taller box would hide the last message. Home at its top stays where it is.
      const atEnd = (page.scrollTop > 0 || document.querySelector(".chat")) && page.scrollTop + page.clientHeight >= page.scrollHeight - 1;
      page.style.setProperty("--composer-box", `${form.offsetHeight}px`);
      if (atEnd) page.scrollTop = page.scrollHeight;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(form);
    return () => {
      observer.disconnect();
      page.style.removeProperty("--composer-box");
    };
  }, []);

  const sendOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While a word is being composed, Enter accepts the word. Safari only tells by the 229.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (canSend) event.currentTarget.form?.requestSubmit();
  };

  // Read-only keeps the focus in the box, disabled drops it.
  const off = box.disabled || box.readOnly;

  return (
    <form
      className="bottom-input-bar"
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      {photo && (
        <div className="composer-photo">
          <Image src={photo.url} alt={`Selected meal photo: ${photo.name}`} width={64} height={64} unoptimized />
          <button type="button" onClick={onRemovePhoto} aria-label="Remove selected photo">
            <CloseIcon />
          </button>
        </div>
      )}
      {hint && <p className="grams-hint" role="status">{hint}</p>}
      <label className="sr-only" htmlFor={box.id}>{label}</label>
      <textarea
        {...box}
        ref={boxRef}
        aria-disabled={box.readOnly || undefined}
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={sendOnEnter}
        autoComplete="off"
        enterKeyHint="send"
      />
      {onPhoto && (
        <button
          className={photo ? "composer-button composer-button--photo" : "composer-button"}
          type="button"
          onClick={onPhoto}
          disabled={off}
          aria-label={photo ? "Change meal photo" : "Add meal photo"}
        >
          <CameraIcon />
        </button>
      )}
      <MicButton setText={setText} maxLength={box.maxLength} disabled={off || micDisabled} />
      <button className="composer-button composer-send" type="submit" aria-label={sendLabel} disabled={!canSend}>
        <ArrowUpIcon />
      </button>
    </form>
  );
}
