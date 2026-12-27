import { common, createLowlight } from "lowlight";
const light = createLowlight(common);
export default (lang: string, code: string) => { try { return (light.registered(lang) ? light.highlight(lang, code) : lang ? null : code.length < 6000 ? light.highlightAuto(code) : null) as never; } catch { return null; } };
