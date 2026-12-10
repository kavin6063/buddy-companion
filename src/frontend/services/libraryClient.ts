// Chat history and memories, the home page's suggestions and import / export over HTTP.
import { z } from "zod";
import type { Suggestion } from "@lib/suggestion";
import { req } from "@lib/net/sidecar";

const Message = z.object({ id: z.number(), role: z.string(), content: z.string(), created_at: z.string() });
export type ChatMessage = z.infer<typeof Message>;
const MemoryList = z.array(z.object({ id: z.number(), kind: z.string(), content: z.string(), created_at: z.string() }));

export const memories = {
  recentMessages: async (n: number): Promise<ChatMessage[]> => z.array(Message).parse(await req<unknown>("GET", `/chat/messages?n=${n}`)),
  /** A line the buddy said in chat outside a turn (a draft card's answer), kept in the history. */
  addAssistantMessage: (content: string): Promise<void> => req("POST", "/chat/messages", { content }),
  clearChat: (): Promise<void> => req("DELETE", "/chat/messages"),
  listMemories: async (limit = 100) => MemoryList.parse(await req<unknown>("GET", `/memories?limit=${limit}`)),
  deleteMemory: (id: number): Promise<void> => req("DELETE", `/memories/${id}`),
};

export type { Suggestion };
const Suggestions = z.array(z.object({ text: z.string(), kind: z.enum(["task", "habit", "recipe", "info"]), accept: z.string().optional() }));

export const proactivity = {
  suggestions: async (): Promise<Suggestion[]> => Suggestions.parse(await req<unknown>("GET", "/proactivity/suggestions")),
  /** A one-line status from the local model (the plain facts when it can't be reached). */
  summarizeDay: async (): Promise<string> => z.object({ text: z.string() }).parse(await req<unknown>("POST", "/proactivity/summary", undefined, { timeoutMs: 60_000 })).text,
};

export const io = {
  exportText: async (what: "tasks" | "habits", kind: "csv" | "md"): Promise<string> => z.object({ text: z.string() }).parse(await req<unknown>("GET", `/io/export?what=${what}&kind=${kind}`)).text,
  /** How many tasks or habits were imported. */
  importText: async (what: "tasks" | "habits", kind: "csv" | "md", text: string): Promise<number> =>
    z.object({ count: z.number() }).parse(await req<unknown>("POST", "/io/import", { what, kind, text }, { timeoutMs: 120_000 })).count,
};
