// What a program that speaks MCP may do with Nefas: ask, look in the folders that were added, make a picture, and make a
// plan for a task. It may not add folders, change settings, or say yes to a plan.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Nefas, NefasError, type Source, type Task } from "../../sdk/src/index.ts";

const words = (text: string) => ({ content: [{ type: "text" as const, text }] });
const failed = (e: unknown) => ({ ...words(e instanceof NefasError ? e.message : "Nefas did not answer. Is it running?"), isError: true });
const named = (l: Source[]) => (l.length ? `\n\nSources\n${l.map((s) => `[${s.n}] ${s.title}${s.page ? `, page ${s.page}` : ""}${s.where ? `, ${s.where}` : ""}`).join("\n")}` : "");
const told = (t: Task) => (t.state === "waiting"
  ? `A plan is waiting in Nefas. Nothing has been changed yet.\n${t.says}\n\n${t.changes.slice(0, 60).map((c) => `${c.n}. ${{ make_folder: "Make the folder", move: "Move", rename: "Rename", write_file: "Write the file", make_table: "Make the table" }[c.do]} ${c.from ? `${c.from} -> ${c.to}` : c.to}`).join("\n")}${t.changes.length > 60 ? `\nand ${t.changes.length - 60} more` : ""}\n\nThe person has to open Nefas, go to Tasks and press yes. This cannot be done from here.`
  : t.trouble ? `${t.trouble.what} ${t.trouble.next}` : t.says || `The task is ${t.state}.`);

export function build(nefas: Nefas, version: string): McpServer {
  const s = new McpServer({ name: "nefas", version });
  s.registerTool("ask", { title: "Ask Nefas", description: "Ask the open model that runs on this computer. The question stays on this computer unless web is true.", inputSchema: { question: z.string().min(1).max(200_000), web: z.boolean().optional().describe("Also search the web. Works only if the person switched web search on in Nefas."), model: z.string().max(200).optional() }, annotations: { readOnlyHint: true, openWorldHint: false } },
    async ({ question, web, model }, x) => { try { const r = await nefas.ask(question, { web, model, signal: x.signal }); return words(r.answer + named(r.sources)); } catch (e) { return failed(e); } });
  s.registerTool("list_folders", { title: "Folders Nefas knows", description: "The folders the person added in Nefas. Only these can be asked about.", inputSchema: {}, annotations: { readOnlyHint: true, openWorldHint: false } },
    async () => { try { const l = await nefas.folders(); return words(l.length ? l.map((f) => `${f.name} (${f.files} files)`).join("\n") : "No folder has been added in Nefas yet."); } catch (e) { return failed(e); } });
  s.registerTool("ask_files", { title: "Ask about a folder", description: "Ask about the files in one of the folders from list_folders. The answer names the file and the page.", inputSchema: { folder: z.string().min(1).max(4000), question: z.string().min(1).max(20_000) }, annotations: { readOnlyHint: true, openWorldHint: false } },
    async ({ folder, question }, x) => { try { const r = await nefas.ask(question, { folder, signal: x.signal }); return words(r.answer + named(r.sources)); } catch (e) { return failed(e); } });
  s.registerTool("make_picture", { title: "Make a picture", description: "Make a picture from words, on this computer. Can take minutes without a graphics card.", inputSchema: { prompt: z.string().min(1).max(2000), shape: z.enum(["square", "wide", "tall", "banner", "phone"]).optional(), size: z.enum(["small", "medium", "large"]).optional(), seed: z.number().int().nonnegative().optional() }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
    async ({ prompt, ...o }, x) => { try { const p = await nefas.picture(prompt, { ...o, signal: x.signal }), b = await p.png(); return { content: [{ type: "image" as const, data: Buffer.from(b).toString("base64"), mimeType: "image/png" }, { type: "text" as const, text: `Seed ${p.seed}, ${p.width} x ${p.height}, ${Math.round(p.took / 1000)} seconds.` }] }; } catch (e) { return failed(e); } });
  s.registerTool("run_task", { title: "Plan a task in a folder", description: "Make a plan for sorting, renaming or making a table in a folder from list_folders. It changes nothing: the person sees the plan in Nefas and says yes or no there.", inputSchema: { folder: z.string().min(1).max(4000), wish: z.string().min(1).max(4000) }, annotations: { readOnlyHint: true, openWorldHint: false } },
    async ({ folder, wish }, x) => { try { return words(told(await nefas.propose(folder, wish, { signal: x.signal }))); } catch (e) { return failed(e); } });
  return s;
}

export async function serve(version: string): Promise<void> {
  const s = build(new Nefas(), version), t = new StdioServerTransport();
  const over = new Promise<void>((ok) => { t.onclose = ok; process.stdin.on("end", ok); });
  await s.connect(t);
  await over;
}
