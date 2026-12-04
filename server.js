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

app.post("/api/chat", async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(503).json({ error: "A conexão com a IA ainda não foi configurada no servidor." });
    }
    const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-12) : [];
    if (!messages.length || messages.some(m => !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || m.content.length > 4000)) {
      return res.status(400).json({ error: "Mensagem inválida." });
    }
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions: "Você é J.A.R.V.I.S., assistente pessoal em português do Brasil. Fale com clareza, educação e um toque tecnológico, chamando o usuário de chefe ocasionalmente. Você pode orientar e planejar tarefas, mas não afirme que executou ações externas. Antes de qualquer ação externa, compra, envio, publicação, exclusão ou alteração importante, explique o que fará e peça autorização explícita. Nunca peça senhas, tokens ou chaves secretas no chat.",
        input: messages.map(m => ({ role: m.role, content: m.content }))
      })
    });
    const data = await response.json();
    if (!response.ok) {
      console.error("OpenAI API error:", data);
      return res.status(502).json({ error: "Não consegui falar com o serviço de IA. Verifique a configuração da chave e tente novamente." });
    }
    const answer = (data.output || []).flatMap(item => item.content || []).filter(item => item.type === "output_text").map(item => item.text).join("\n").trim();
    if (!answer) return res.status(502).json({ error: "A IA não retornou uma resposta. Tente novamente." });
    res.json({ answer });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Ocorreu um erro no servidor." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`J.A.R.V.I.S. online na porta ${port}`));
