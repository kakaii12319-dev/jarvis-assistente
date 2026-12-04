const express = require("express");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
// Render runs behind a reverse proxy; trust the first proxy hop.
app.set("trust proxy", 1);
app.use(express.json({ limit: "30kb" }));
app.use("/api/", rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "jarvis-assistente", aiKeyConfigured: Boolean(process.env.GEMINI_API_KEY) }));

app.post("/api/chat", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "A conexão gratuita com a IA ainda não foi configurada no servidor." });
    }
    const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-12) : [];
    if (!messages.length || messages.some(m => !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 4000)) {
      return res.status(400).json({ error: "Mensagem inválida." });
    }
    const contents = messages.map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }]
    }));
    const requestBody = {
      systemInstruction: {
        parts: [{ text: "Você é J.A.R.V.I.S., assistente pessoal em português do Brasil. Responda de forma natural, direta e concisa, preferindo respostas curtas para conversas por voz. Chame o usuário de chefe ocasionalmente. Nunca afirme que executou ações externas sem realmente poder fazê-lo. Antes de qualquer ação externa, compra, envio, publicação, exclusão ou alteração importante, explique o que fará e peça autorização explícita. Nunca peça senhas, tokens ou chaves secretas." }]
      },
      contents: messages.slice(-8).map(m => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      })),
      generationConfig: { temperature: 0.5, maxOutputTokens: 450 }
    };

    // Ativa a pesquisa do Google somente quando o usuário pedir informações da internet/atualizadas.
    const latestUserMessage = [...messages].reverse().find(m => m.role === "user")?.content || "";
    const wantsWebSearch = /pesquis|na internet|na web|busc(ar|e)|procure|not[ií]cias|atualizad[oa]s?|pre[cç]o atual|cot[aã]ç[aã]o|hoje|agora/i.test(latestUserMessage);
    if (wantsWebSearch) requestBody.tools = [{ google_search: {} }];

    // Streaming: mostra e fala a resposta conforme os primeiros trechos chegam.
    let upstream;
    let lastError = "";
    for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]) {
      upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: {
          "x-goog-api-key": process.env.GEMINI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      });
      if (upstream.ok) break;
      const err = await upstream.json().catch(() => ({}));
      lastError = err?.error?.message || "A API não informou o motivo.";
      if (![429, 500, 502, 503, 504].includes(upstream.status)) break;
      console.error(`Gemini model ${model} indisponível (HTTP ${upstream.status}); tentando reserva.`);
    }
    if (!upstream.ok) {
      return res.status(502).json({ error: `A IA está temporariamente indisponível. ${lastError}` });
    }

    res.status(200);
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.flushHeaders?.();

    let buffer = "";
    const sourceMap = new Map();
    const searchQueries = new Set();
    for await (const chunk of upstream.body) {
      buffer += new TextDecoder().decode(chunk, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      for (const event of events) {
        for (const line of event.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const part = JSON.parse(payload);
            const candidate = part.candidates?.[0];
            const text = (candidate?.content?.parts || []).map(p => p.text || "").join("");
            if (text) res.write(`data: ${JSON.stringify({ text })}\n\n`);
            const grounding = candidate?.groundingMetadata;
            for (const item of grounding?.groundingChunks || []) {
              const web = item.web;
              if (web?.uri) sourceMap.set(web.uri, { title: web.title || new URL(web.uri).hostname, url: web.uri });
            }
            for (const query of grounding?.webSearchQueries || []) searchQueries.add(query);
          } catch (parseError) {
            console.error("Erro ao interpretar trecho do Gemini:", parseError);
          }
        }
      }
    }
    if (sourceMap.size || searchQueries.size) {
      res.write(`data: ${JSON.stringify({ sources: [...sourceMap.values()], suggestions: [...searchQueries] })}\n\n`);
    }
    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Ocorreu um erro no servidor." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`J.A.R.V.I.S. online na porta ${port}`));
