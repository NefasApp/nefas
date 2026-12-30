// The header, the footer and the head of every page. Used only while building.
export const NAV: [string, string][] = [["inside", "Look inside"], ["features", "Features"], ["start", "Start"], ["models", "Models"], ["your-phone", "Phone"], ["developers", "Developers"], ["roadmap", "Roadmap"]];
const ARROWLESS = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const GITHUB = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg>';
const X = '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 1.5h3.7l-8.1 9.2L24 22.5h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.9L0 1.5h7.6l5.3 7 6-7Zm-1.3 18.8h2L6.5 3.6H4.3Z"/></svg>';
const SUN = `<svg class="i-sun" width="21" height="21" viewBox="0 0 24 24" ${ARROWLESS}><path d="M12 7.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8ZM12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7"/></svg>`;
const MOON = `<svg class="i-moon" width="20" height="20" viewBox="0 0 24 24" ${ARROWLESS}><path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7Z"/></svg>`;

/** The four addresses the site points to, all in web/links.json. buy and token stay null until they exist. */
export interface Links { github: string; x: string; buy: string | null; token: string | null }
export interface Meta { name: string; title: string; desc: string }

export const top = (m: Meta, v: (f: string) => string) => `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${m.title}</title>
<meta name="description" content="${m.desc}">
<meta name="color-scheme" content="light dark">
<meta property="og:title" content="${m.title}">
<meta property="og:description" content="${m.desc}">
<meta property="og:type" content="website">
<meta property="og:image" content="https://nefas.app/photos/hero-day-1600.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="https://nefas.app/${m.name === "index" ? "" : m.name}">
<link rel="icon" href="/mark.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="alternate" type="application/rss+xml" title="Nefas updates" href="/updates.xml">
<script src="${v("early.js")}"></script>
<link rel="preload" href="/fonts/FunnelDisplay.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${v("site.css")}">
</head>
`;
const cur = (m: Meta, h: string) => m.name === h || (h === "developers" && m.name.startsWith("docs")) ? ' class="cur"' : "";
/** Below 1100 pixels the links stand in this menu, which opens without any script. */
const MENU: [string, string][] = [...NAV, ["connect", "Connect Nefas"], ["docs", "Docs"], ["token", "$NEFAS"], ["questions", "Questions"], ["updates", "Updates"]];
export const header = (m: Meta, l: Links) => `<header class="head${m.name === "index" ? "" : " solid"}">
  <a class="brand" href="/" aria-label="Nefas, home"><span id="logo"></span></a>
  <nav class="nav" aria-label="Main">${NAV.map(([h, t]) => `<a href="/${h}"${cur(m, h)}>${t}</a>`).join("")}</nav>
  <div class="tools">
    <a class="ico" href="${l.github}" aria-label="GitHub">${GITHUB}</a>
    <a class="ico" href="${l.x}" aria-label="X">${X}</a>
    <button class="theme" id="theme" aria-label="Change between light and dark">${MOON}${SUN}</button>
    <a class="buy" href="${l.buy ?? "/token"}">Buy $NEFAS</a>
    <details class="burger" id="burger"><summary aria-label="Menu"><i></i><i></i></summary><nav aria-label="Menu">${MENU.map(([h, t]) => `<a href="/${h}"${m.name === h || (h === "docs" && m.name.startsWith("docs")) ? ' class="cur"' : ""}>${t}</a>`).join("")}</nav></details>
  </div>
</header>
`;
export const footer = (l: Links, v: (f: string) => string, more: string[] = []) => `
<footer>
  <div class="foot-main">
    <div class="wrap">
      <div><a class="brand" href="/"><span id="logo2"></span>Nefas</a><p>Uncensored AI that runs on your own computer. Open source.</p></div>
      <div><h4>The house</h4><ul><li><a href="/inside">Look inside</a></li><li><a href="/features">Features</a></li><li><a href="/start">Start</a></li><li><a href="/models">Models</a></li><li><a href="/your-phone">Phone</a></li></ul></div>
      <div><h4>Build</h4><ul><li><a href="/connect">Connect Nefas</a></li><li><a href="/developers">Developers</a></li><li><a href="/docs">Docs</a></li><li><a href="/roadmap">Roadmap</a></li><li><a href="${l.github}">GitHub</a></li></ul></div>
      <div><h4>More</h4><ul><li><a href="/token">$NEFAS</a></li><li><a href="/questions">Questions</a></li><li><a href="/updates">Updates</a></li><li><a href="/status">Status</a></li><li><a href="${l.x}">X</a></li></ul></div>
      <div><h4>Small print</h4><ul><li><a href="/risk">Own risk</a></li><li><a href="/terms">Terms</a></li><li><a href="/privacy">Privacy</a></li></ul></div>
    </div>
  </div>
  <div class="legal"><div class="wrap"><span>nefas.app</span><span>Nefas is open source software, used at your own risk. $NEFAS is a token on Solana, not an investment.</span></div></div>
</footer>
<script src="${v("site.js")}" defer></script>
${more.map((f) => `<script src="${v(f)}" defer></script>
`).join("")}</body>
</html>
`;
