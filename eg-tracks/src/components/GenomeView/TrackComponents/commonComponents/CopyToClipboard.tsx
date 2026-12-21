import { useEffect, useState } from "react";

export function CopyToClip({ value }: { value: string }) {
  const [feedback, setFeedback] = useState<"copied" | "failed">();
  useEffect(() => {
    if (feedback !== "copied") return;
    const timer = window.setTimeout(() => setFeedback(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  }

  return (
    <>
      <button type="button" className="eg-action eg-outline" title="Copy to clipboard" onClick={copy}>Copy</button>
      {feedback === "copied" && <span role="status">Copied</span>}
      {feedback === "failed" && <span role="alert">Could not copy. Select the text and copy it manually.</span>}
    </>
  );
}
