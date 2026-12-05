// Streams an agent run to the browser as NDJSON: one {type:"step"} line per
// decision, then one {type:"result"} (or {type:"error"}) line at the end.

import type { StreamMsg, TraceStep } from "./types";
import { LLMUnavailable } from "./llm";

export type Emit = (step: TraceStep) => void;

export function streamRun<T>(run: (emit: Emit) => Promise<T>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (m: StreamMsg<T>) => controller.enqueue(enc.encode(JSON.stringify(m) + "\n"));
      try {
        const data = await run((step) => send({ type: "step", step }));
        send({ type: "result", data });
      } catch (e: any) {
        console.error("[agent] ERROR:", e?.message);
        send({
          type: "error",
          message: e?.message || "agent failed",
          rateLimited: e instanceof LLMUnavailable ? e.rateLimited : false,
        });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
