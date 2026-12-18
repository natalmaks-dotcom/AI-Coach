import { NextResponse } from "next/server";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      messages?: ChatMessage[];
      model?: string;
    };

    const messages = Array.isArray(body.messages) ? body.messages : [];
    const model = typeof body.model === "string" && body.model ? body.model : "llama3.2:3b";

    if (messages.length === 0) {
      return NextResponse.json(
        { error: "No messages provided." },
        { status: 400 }
      );
    }

    const ollamaHost = process.env.OLLAMA_HOST || "http://localhost:11434";
    const res = await fetch(`${ollamaHost}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json(
        {
          error:
            "Local model server did not respond successfully. Is Ollama running and does the model exist?",
          details: text || undefined,
        },
        { status: 502 }
      );
    }

    const data = (await res.json()) as {
      message?: { role?: string; content?: string };
    };

    const content =
      typeof data?.message?.content === "string" ? data.message.content : "";

    return NextResponse.json({ content });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      {
        error:
          "Could not reach local model server. Install/start Ollama and try again.",
        details: message,
      },
      { status: 503 }
    );
  }
}

