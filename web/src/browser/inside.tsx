// nefas.app/inside, and the same page on Hugging Face: the real window of Nefas with nothing behind it but a recording. The questions, answers, files and
// plans were made by the real program (tools/inside.ts) and are played back here. What a visitor does stays in this tab.
import { render } from "preact";
import { useState } from "preact/hooks";
import { App } from "../../../app/ui/app.tsx";
import { guide, listenOn, watchWay, wear, type Theme } from "../../../app/ui/state.ts";
import { carryWith, type Reply } from "../../../app/ui/talk.ts";
import { play, type Record } from "./play.ts";
import "../../../app/ui/style.css";
import "../../style/inside.css";

let t: Theme = "system";
try { t = (localStorage.getItem("nefas-theme") as Theme) ?? "system"; } catch { /* fine */ }
wear(t);

// on Hugging Face the same page stands in a frame, so its two links lead to nefas.app in a tab of their own (tools/space.ts)
const site = document.getElementById("nefas")!.dataset.site ?? "", away = site ? { target: "_blank", rel: "noopener" } : {};

function Strip({ model }: { model: string }) {
  const [done, setDone] = useState(false);
  const copy = () => void navigator.clipboard.writeText("npx nefas").then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {});
  return <div class="strip"><a href={`${site}/`} {...away} class="home">nefas.app</a><p><b>This is Nefas from the inside.</b> <span>{model} wrote every answer here on a laptop. This page plays them back, only faster.</span></p><button type="button" onClick={copy} aria-label="Copy the command npx nefas"><code>npx nefas</code><i>{done ? "Copied" : "Copy"}</i></button><a class="start" href={`${site}/start`} {...away}>Get it</a></div>;
}

void (async () => {
  const at = document.getElementById("nefas")!, r = await fetch(at.dataset.record!).catch(() => null);
  if (!r?.ok) { at.textContent = "The recording did not load. Reload the page to try again."; return; }
  const p = play(await r.json() as Record);
  guide.on = p.guide;
  carryWith({ far: false, call: (method, path, body, signal): Promise<Reply> => p.call(method, path, body, signal) });
  watchWay();
  render(<><Strip model={p.model} /><App /></>, at);
  void listenOn();
})();
