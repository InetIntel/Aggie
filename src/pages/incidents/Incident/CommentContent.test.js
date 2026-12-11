import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import CommentContent, { EMBED_SANDBOX, parseIframeEmbed } from "./CommentContent";

const src = "https://radar.cloudflare.com/embed/DnsVolumeByAsXY?theme=light&location=ir&ref=%2Fdns%2Fir&dateRange=7d&dateEnd=2026-10-08T16%3A30%3A00.000Z";
const snippet = `<iframe class="cf-radar-embed" width="800" height="443" src="${src}" title="Cloudflare Radar - DNS query volume by autonomous system" loading="lazy" scrolling="no" style="border:0;max-width:100%;"></iframe>`;

test("accepts the issue's Radar snippet and HTML-encoded query separators", () => {
  expect(parseIframeEmbed(snippet)).toEqual({ src, title: "Cloudflare Radar - DNS query volume by autonomous system", width: 800, height: 443 });
  expect(parseIframeEmbed(snippet.replaceAll("&", "&amp;"))).toEqual(parseIframeEmbed(snippet));
});

test.each([
  ["Cloudflare Radar", src],
  ["YouTube", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
  ["IODA", "https://ioda.inetintel.cc.gatech.edu/country/IR"],
  ["Google Maps", "https://www.google.com/maps/embed?pb=!1m18"],
  ["Datawrapper", "https://datawrapper.dwcdn.net/AbCdE/1/"],
])("accepts external https iframes (%s)", (_name, url) => {
  expect(parseIframeEmbed(`<iframe src="${url}"></iframe>`, "https://aggie.example")?.src).toBe(new URL(url).href);
});

test("uses the source host as the title when none is given", () => {
  expect(parseIframeEmbed('<iframe src="https://www.youtube.com/embed/x"></iframe>').title)
    .toBe("Embedded content from www.youtube.com");
});

test.each([
  "http://radar.cloudflare.com/embed/Chart",
  "https://user@radar.cloudflare.com/embed/Chart",
  "https://radar.cloudflare.com@evil.test:pw@x/embed/Chart",
  "//radar.cloudflare.com/embed/Chart",
  "/incidents/1",
  "javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "blob:https://aggie.example/1234",
  "",
])("rejects unsafe source %s", (url) => {
  expect(parseIframeEmbed(`<iframe src="${url}"></iframe>`, "https://aggie.example")).toBeNull();
});

test("rejects iframes pointing at Aggie itself (sandbox escape)", () => {
  expect(parseIframeEmbed('<iframe src="https://aggie.example/settings"></iframe>', "https://aggie.example")).toBeNull();
});

let container;
beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); });
afterEach(() => { act(() => ReactDOM.unmountComponentAtNode(container)); container.remove(); });
const render = (text) => act(() => ReactDOM.render(<CommentContent text={text} />, container));

test("preserves text, newlines, automatic links, and multiple embeds in order", () => {
  render(`Before\nhttps://example.com\n${snippet}Between${snippet}After`);
  expect(Array.from(container.children).map((element) => element.tagName)).toEqual(["P", "IFRAME", "P", "IFRAME", "P"]);
  expect(container.firstChild.textContent).toBe("Before\nhttps://example.com\n");
  expect(container.querySelector("a").href).toBe("https://example.com/");
  expect(container.lastChild.textContent).toBe("After");
});

test("rebuilds trusted embeds without attacker-controlled attributes", () => {
  render(`<iframe src="${src}" srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;" onload="alert(1)" style="position:fixed" allow="camera;microphone" sandbox="allow-top-navigation" width="99999" height="-1"></iframe>`);
  const iframe = container.querySelector("iframe");
  expect(iframe.src).toBe(src);
  for (const attribute of ["srcdoc", "onload", "style", "allow"]) expect(iframe.hasAttribute(attribute)).toBe(false);
  expect(iframe.getAttribute("sandbox")).toBe(EMBED_SANDBOX);
  expect(iframe.getAttribute("sandbox")).not.toContain("allow-top-navigation");
  expect(iframe.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
  expect(iframe.getAttribute("loading")).toBe("lazy");
  expect(iframe.title).toBe("Embedded content from radar.cloudflare.com");
  expect(iframe.width).toBe("1200");
  expect(iframe.height).toBe("443");
});

test.each([
  '<script>alert(1)</script><img src=x onerror="alert(1)">',
  '<iframe src="http://insecure.test"></iframe>',
  `<iframe src="${src}">fallback text</iframe>`,
  `<iframe src="${src}"`,
  '&lt;iframe src="https://radar.cloudflare.com/embed/Chart"&gt;&lt;/iframe&gt;',
])("keeps unsupported HTML as literal text: %s", (text) => {
  render(text);
  expect(container.textContent).toBe(text);
  expect(container.querySelector("iframe, script, img")).toBeNull();
});

test("rerendering updated comment content removes old embeds", () => {
  render(snippet);
  expect(container.querySelectorAll("iframe")).toHaveLength(1);
  render("Updated comment");
  expect(container.querySelector("iframe")).toBeNull();
  expect(container.textContent).toBe("Updated comment");
});
