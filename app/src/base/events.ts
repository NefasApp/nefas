// What happens in the house, told to every open window and to programs that listen.
import { EventEmitter } from "node:events";

export interface HouseEvent { kind: string; at: number; [more: string]: unknown }

const bus = new EventEmitter();
bus.setMaxListeners(0);

export function tell(kind: string, more: Record<string, unknown> = {}): void {
  bus.emit("event", { kind, at: Date.now(), ...more } satisfies HouseEvent);
}

export function listen(fn: (e: HouseEvent) => void): () => void {
  bus.on("event", fn);
  return () => bus.off("event", fn);
}
