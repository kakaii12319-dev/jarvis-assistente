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
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
      method: "POST",
      headers: {
        "x-goog-api-key": process.env.GEMINI_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: "Você é J.A.R.V.I.S., assistente pessoal em português do Brasil. Fale com clareza, educação e um toque tecnológico, chamando o usuário de chefe ocasionalmente. Você pode orientar e planejar tarefas, mas não afirme que executou ações externas. Antes de qualquer ação externa, compra, envio, publicação, exclusão ou alteração importante, explique o que fará e peça autorização explícita. Nunca peça senhas, tokens ou chaves secretas no chat." }]
        },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 800 }
      })
    });
    const data = await response.json();
    if (!response.ok) {
      console.error("Gemini API error:", data);
      const apiMessage = data?.error?.message || "A API não informou o motivo.";
      const apiStatus = data?.error?.status || "ERRO_GEMINI";
      return res.status(502).json({ error: `Gemini HTTP ${response.status} (${apiStatus}): ${apiMessage}` });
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
