import Linkify from "linkify-react";

// Sandbox for third-party embeds: scripts run in the embed's own origin (charts and
// players need them), links may open in a new tab, but the embed can never navigate
// or script the Aggie page. Same-origin sources are rejected below, because
// allow-scripts + allow-same-origin on our own origin would let the frame escape.
export const EMBED_SANDBOX =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";

// Parse only complete iframe snippets. All other content remains escaped text.
// The inert document is used solely to read attributes, never inserted into the DOM.
// Any external https source is allowed; the iframe is rebuilt from src/title/size only.
export function parseIframeEmbed(
  snippet: string,
  appOrigin: string = window.location.origin,
) {
  const document = new DOMParser().parseFromString(snippet, "text/html");
  const iframe = document.body.firstElementChild;
  if (iframe?.tagName !== "IFRAME" || document.body.childNodes.length !== 1 ||
      iframe.textContent?.trim()) return null;
  try {
    const src = new URL(iframe.getAttribute("src") || "");
    if (src.protocol !== "https:" || src.username || src.password ||
        src.origin === appOrigin) return null;
    const dimension = (name: string, fallback: number) => {
      const value = iframe.getAttribute(name) || "";
      return /^\d+$/.test(value)
        ? Math.max(200, Math.min(1200, Number(value))) : fallback;
    };
    return {
      src: src.href,
      title: iframe.getAttribute("title") || `Embedded content from ${src.hostname}`,
      width: dimension("width", 800),
      height: dimension("height", 443),
    };
  } catch {
    return null;
  }
}

export default function CommentContent({ text }: { text: string }) {
  const parts = [];
  const snippets = /<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi;
  let offset = 0;
  let match;
  while ((match = snippets.exec(text)) !== null) {
    const embed = parseIframeEmbed(match[0]);
    if (!embed) continue;
    if (match.index > offset) {
      parts.push(<p key={offset}><Linkify>{text.slice(offset, match.index)}</Linkify></p>);
    }
    parts.push(
      <iframe
        key={`embed-${match.index}`}
        {...embed}
        loading="lazy"
        sandbox={EMBED_SANDBOX}
        // Send only our origin: some players (e.g. YouTube) refuse to load with no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        className="max-w-full border-0"
      />
    );
    offset = match.index + match[0].length;
  }
  if (offset < text.length || parts.length === 0) {
    parts.push(<p key={offset}><Linkify>{text.slice(offset)}</Linkify></p>);
  }
  return <>{parts}</>;
}
