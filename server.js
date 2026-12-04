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
        parts: [{ text: "Você é J.A.R.V.I.S., assistente pessoal em português do Brasil. Fale com clareza, educação e um toque tecnológico, chamando o usuário de chefe ocasionalmente. Você pode orientar e planejar tarefas, mas não afirme que executou ações externas. Antes de qualquer ação externa, compra, envio, publicação, exclusão ou alteração importante, explique o que fará e peça autorização explícita. Nunca peça senhas, tokens ou chaves secretas no chat." }]
      },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 800 }
    };

    // Tenta primeiro o modelo Flash-Lite atual e usa outro modelo como reserva
    // quando o primeiro estiver temporariamente sobrecarregado.
    let response;
    let data;
    let lastError;
    for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]) {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: {
          "x-goog-api-key": process.env.GEMINI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      });
      data = await response.json();
      if (response.ok) break;
      lastError = data?.error?.message || "A API não informou o motivo.";
      const retryable = [429, 500, 502, 503, 504].includes(response.status);
      if (!retryable) break;
      console.error(`Gemini model ${model} indisponível (HTTP ${response.status}); tentando reserva.`);
    }
    if (!response.ok) {
      console.error("Gemini API error:", data);
      const apiStatus = data?.error?.status || "ERRO_GEMINI";
      return res.status(502).json({ error: `A IA está temporariamente indisponível nos modelos principal e reserva. ${apiStatus}: ${lastError}` });
    }
    const answer = (data.candidates?.[0]?.content?.parts || []).map(item => item.text || "").join("\n").trim();
    if (!answer) return res.status(502).json({ error: "A IA não retornou uma resposta. Tente novamente." });
    res.json({ answer });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Ocorreu um erro no servidor." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`J.A.R.V.I.S. online na porta ${port}`));
