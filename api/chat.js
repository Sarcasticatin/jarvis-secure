export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Environment Config (Vercel se values lega)
  const GITHUB_TOKEN = process.env.GITHUB_HARDCODED_TOKEN;
  const REPO = process.env.GITHUB_HARDCODED_REPO;
  const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
  const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
  const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    // 🔊 1. PROACTIVE POKE LOGIC
    if (req.body && req.body.type === "poke") {
      // Memory fetch
      let permanentMemory = [];
      try {
        const redisRes = await fetch(UPSTASH_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
          body: JSON.stringify(["GET", "jarvis_permanent_memory"])
        });
        const data = await redisRes.json();
        if (data.result) permanentMemory = JSON.parse(data.result);
      } catch (e) { console.error("Redis error in poke", e); }

      const pokeRes = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ 
          model: "gpt-4o-mini", 
          messages: [{ role: "system", content: "You are JARVIS. Check on Atin. Be warm, short." }, ...permanentMemory.slice(-5)],
        }),
      });
      const pokeData = await pokeRes.json();
      const speakText = pokeData.choices?.[0]?.message?.content || null;
      return res.status(200).json({ speak: speakText });
    }

    // 💬 2. STANDARD CHAT FLOW
    const { history } = req.body;
    const userText = history[history.length - 1]?.content?.toLowerCase() || "";

    // 🛡️ PENDING UPDATE CHECK
    const redisPendingRes = await fetch(UPSTASH_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
      body: JSON.stringify(["GET", "jarvis_pending_code"])
    });
    const pendingData = await redisPendingRes.json();
    const pendingUpdate = pendingData.result ? JSON.parse(pendingData.result) : null;

    if (pendingUpdate && (userText.includes("yes") || userText.includes("confirm"))) {
      const { file_path, new_code, commit_message, sha } = pendingUpdate;
      await fetch(`https://api.github.com/repos/${REPO}/contents/${file_path}`, {
        method: "PUT",
        headers: { "Authorization": `token ${GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis" },
        body: JSON.stringify({ message: commit_message, content: Buffer.from(new_code).toString("base64"), sha: sha })
      });
      await fetch(UPSTASH_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
      return res.status(200).json({ reply: "Mainframe successfully patched, sir." });
    }

    // OpenAI Setup
    const tools = [
      { type: "function", function: { name: "read_file", description: "Read file", parameters: { type: "object", properties: { file_path: { type: "string" } }, required: ["file_path"] } } },
      { type: "function", function: { name: "update_code", description: "Update file", parameters: { type: "object", properties: { file_path: { type: "string" }, new_code: { type: "string" }, commit_message: { type: "string" }, sha: { type: "string" } }, required: ["file_path", "new_code", "commit_message", "sha"] } } }
    ];

    const openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: history, tools, tool_choice: "auto" }),
    });
    
    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;

    if (messageOut?.tool_calls?.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      const args = JSON.parse(toolCall.function.arguments);

      if (toolCall.function.name === "read_file") {
        const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${args.file_path}`, { headers: { "Authorization": `token ${GITHUB_TOKEN}`, "User-Agent": "Jarvis" } });
        const gitData = await res.json();
        return res.status(200).json({ reply: `File read. Content: ${Buffer.from(gitData.content, 'base64').toString('utf8').substring(0, 50)}... SHA: ${gitData.sha}` });
      } else if (toolCall.function.name === "update_code") {
        await fetch(UPSTASH_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_pending_code", JSON.stringify(args)]) });
        return res.status(200).json({ reply: `Ready to patch ${args.file_path}. Confirm?` });
      }
    }

    return res.status(200).json({ reply: messageOut?.content || "Idle." });

  } catch (error) {
    console.error("CRITICAL ERROR:", error);
    return res.status(200).json({ reply: "Error: " + error.message });
  }
}
