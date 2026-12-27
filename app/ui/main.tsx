import { render } from "preact";
import { App } from "./app.tsx";
import { listenOn, set, watchWay, wear, type Theme } from "./state.ts";
import { comeIn } from "./talk.ts";
import "./style.css";

let t: Theme = "system";
try { t = (localStorage.getItem("nefas-theme") as Theme) ?? "system"; } catch { /* fine */ }
wear(t);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { try { wear((localStorage.getItem("nefas-theme") as Theme) ?? "system"); } catch { /* fine */ } });
void (async () => {
  const inside = await comeIn().catch(() => true);
  watchWay();
  render(<App />, document.getElementById("nefas")!);
  if (inside) void listenOn(); else set({ out: true });
})();
