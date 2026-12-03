"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Bot, Send } from "lucide-react";
import {
  chatAssistant,
  describeApiError,
  type AssistantChatResponse,
} from "@/lib/api";
import { clearSession, isSessionExpired, loadSession } from "@/lib/session";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const subscribeToNothing = () => () => {};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  meta?: AssistantChatResponse;
};

export function AssistantWorkspace() {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const session = mounted ? loadSession() : null;
  const token = session && !isSessionExpired(session) ? session.accessToken : null;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mounted) return;
    if (!token) {
      clearSession();
      router.replace("/login");
    }
  }, [mounted, token, router]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !prompt.trim()) return;
    const text = prompt.trim();
    setPrompt("");
    setError(null);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text },
    ]);
    setSending(true);
    try {
      const res = await chatAssistant({ message: text }, token);
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: res.reply, meta: res },
      ]);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setSending(false);
    }
  }

  if (!mounted || !token) {
    return (
      <div className="mx-auto max-w-4xl px-5 py-16 text-sm text-ink-muted sm:px-8">
        Checking workspace session...
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-5 py-10 sm:px-8">
      <div className="border-b border-line pb-5">
        <p className="text-eyebrow text-ink-muted">Local AI Intelligence Assistant</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
          Evidence-Grounded Investigation Copilot
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Powered by local Ollama &amp; grounded PostgreSQL/Graph evidence queries. Synthetic data
          indicators never establish criminal conduct.
        </p>
      </div>

      {error && (
        <Alert tone="error">
          <AlertTitle>Assistant error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <Bot className="size-4 text-accent" aria-hidden="true" />
          <CardTitle className="text-base">Investigation Chat</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="min-h-[260px] space-y-3 rounded-xl border border-line bg-surface-muted/30 p-4">
            {messages.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Ask about an account number, case number (CASE-...), or detection result ID to
                inspect grounded platform evidence.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.role === "user"
                      ? "ml-auto max-w-[85%] rounded-xl bg-accent px-4 py-2.5 text-sm text-white"
                      : "mr-auto max-w-[90%] space-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink"
                  }
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.meta && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-ink-muted">
                      <Badge tone="neutral">{m.meta.model}</Badge>
                      {m.meta.referencedEntities.map((ref) => (
                        <Badge key={ref} tone="accent">
                          {ref}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={(e) => void handleSend(e)} className="flex gap-2">
            <Input
              aria-label="Ask the assistant"
              placeholder="Ask about an account, case, or fraud pattern..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={sending}
            />
            <Button type="submit" disabled={sending || !prompt.trim()}>
              <Send className="size-4" aria-hidden="true" />
              {sending ? "Thinking..." : "Send"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
