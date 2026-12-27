import { serve } from "../../../packages/mcp/src/tools.ts";
import { VERSION } from "../version.ts";
export async function mcp(): Promise<number> { await serve(VERSION); return 0; }
