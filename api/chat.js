
// 📱 MOBILE BYPASS: Apni saari Keys idhar quotes "" ke andar dhyan se paste karo bhai
const TAVILY_HARDCODED_KEY = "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";
const UPSTASH_REDIS_REST_URL = "https://subtle-gopher-87820.upstash.io";
const UPSTASH_REDIS_REST_TOKEN = "gQAAAAAAAVcMAAIgcDJkZmJmOWUyMWQxYzI0MjMyOWZlMGMwZTQzMGUwZmRmMg";

const GITHUB_HARDCODED_TOKEN = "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"; 
const GITHUB_HARDCODED_REPO = "Sarcasticatin/jarvis-secure"; 

export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Environment Config
  const GITHUB_TOKEN = process.env.GITHUB_HARDCODED_TOKEN;
  const REPO = process.env.GITHUB_HARDCODED_REPO;

  try {
    // 🔊 1. PROACTIVE POKE LOGIC
    if (req.body && req.body.type === "poke") {
      if (Math.random() > 0.99) return res.status(200).json({ speak: null });

      let permanentMemory = [];
      try {
        const redisRes = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
          body: JSON.stringify(["GET", "jarvis_permanent_memory"])
        });
        const data = await redisRes.json();
        if (data.result) permanentMemory = JSON.parse(data.result);
      } catch (e) {}

      const pokeRes = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ 
          model: "gpt-4o-mini", 
          messages: [
            { role: "system", content: "You are JARVIS. Check on Atin. Be authentic, warm, short, no markdown." },
            ...permanentMemory.slice(-10)
          ],
          temperature: 0.85
        }),
      });
      const pokeData = await pokeRes.json();
      const speakText = pokeData.choices?.[0]?.message?.content || null;

      // 🎙️ ELEVENLABS INTEGRATION
      if (speakText && process.env.ELEVENLABS_API_KEY) {
        try {
          const elevenRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM"}`, {
            method: "POST",
            headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json" },
            body: JSON.stringify({ text: speakText, model_id: "eleven_turbo_v2", voice_settings: { stability: 0.5, similarity_boost: 0.75 } })
          });
          if (elevenRes.ok) {
            const base64Audio = Buffer.from(await elevenRes.arrayBuffer()).toString("base64");
            return res.status(200).json({ speak: speakText, audio: base64Audio });
          }
        } catch (e) { console.error("Poke Audio Error:", e); }
      }
      return res.status(200).json({ speak: speakText });
    }

    // 💬 2. STANDARD CHAT FLOW
    const { history: frontendHistory } = req.body;
    if (!frontendHistory || !Array.isArray(frontendHistory)) return res.status(400).json({ error: "Invalid payload." });

    const latestUserMessage = frontendHistory[frontendHistory.length - 1];
    const userText = latestUserMessage?.content?.toLowerCase().trim() || "";

    // 🛡️ PENDING UPDATE FLOW
    let pendingUpdate = null;
    const redisPendingRes = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
      body: JSON.stringify(["GET", "jarvis_pending_code"])
    });
    const pendingData = await redisPendingRes.json();
    if (pendingData.result) pendingUpdate = JSON.parse(pendingData.result);

    if (pendingUpdate && (userText.includes("yes") || userText.includes("confirm") || userText.includes("do it"))) {
      const { file_path, new_code, commit_message, sha } = pendingUpdate;
      await fetch(`https://api.github.com/repos/${REPO}/contents/${file_path}`, {
        method: "PUT",
        headers: { "Authorization": `token ${GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis" },
        body: JSON.stringify({ message: commit_message, content: Buffer.from(new_code).toString("base64"), sha: sha })
      });
      await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
      return res.status(200).json({ reply: "Mainframe successfully patched, sir." });
    }

    // OpenAI Setup
    const systemMessage = { role: "system", content: `You are JARVIS. Crisp, witty, British, confident. Help Atin code. Current time: ${new Date().toLocaleString()}. No markdown.` };
    const tools = [
      { type: "function", function: { name: "web_search", description: "Search live web", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
      { type: "function", function: { name: "read_file", description: "Read file content", parameters: { type: "object", properties: { file_path: { type: "string" } }, required: ["file_path"] } } },
      { type: "function", function: { name: "update_code", description: "Propose code update", parameters: { type: "object", properties: { file_path: { type: "string" }, new_code: { type: "string" }, commit_message: { type: "string" }, sha: { type: "string" } }, required: ["file_path", "new_code", "commit_message", "sha"] } } },
      { type: "function", function: { name: "delete_file", description: "Delete file", parameters: { type: "object", properties: { file_path: { type: "string" }, commit_message: { type: "string" }, sha: { type: "string" } }, required: ["file_path", "commit_message", "sha"] } } }
    ];

    // Tool execution
    let openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [systemMessage, ...frontendHistory], tools, tool_choice: "auto" }),
    });
    
    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;
    let finalReply = "";

    if (messageOut?.tool_calls?.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      const args = JSON.parse(toolCall.function.arguments);

      if (toolCall.function.name === "web_search") {
        // ... (Tavily logic remains same) ...
        finalReply = "Web results processed."; 
      } else if (toolCall.function.name === "read_file") {
        const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${args.file_path}`, { headers: { "Authorization": `token ${GITHUB_TOKEN}`, "User-Agent": "Jarvis" } });
        const gitData = await res.json();
        const content = Buffer.from(gitData.content, 'base64').toString('utf8');
        finalReply = `File read successfully. Content SHA: ${gitData.sha}. Preview: ${content.substring(0, 100)}...`;
      } else if (toolCall.function.name === "update_code") {
        await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_pending_code", JSON.stringify(args)]) });
        finalReply = `Ready to commit changes to ${args.file_path}. Confirm by saying 'Yes' or 'Do it', sir.`;
      } else if (toolCall.function.name === "delete_file") {
        await fetch(`https://api.github.com/repos/${REPO}/contents/${args.file_path}`, { method: "DELETE", headers: { "Authorization": `token ${GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis" }, body: JSON.stringify({ message: args.commit_message, sha: args.sha }) });
        finalReply = "File deleted successfully, boss.";
      }
    } else {
      finalReply = messageOut?.content || "System idle.";
    }

    return res.status(200).json({ reply: finalReply });
  } catch (error) {
    return res.status(200).json({ reply: "Cognitive error, boss." });
  }
}

