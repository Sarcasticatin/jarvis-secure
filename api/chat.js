export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    // 🔊 1. PROACTIVE POKE LOGIC
    if (req.body && req.body.type === "poke") {
      if (Math.random() > 0.3) return res.status(200).json({ speak: null });

      let permanentMemory = [];
      try {
        const redisRes = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
          body: JSON.stringify(["GET", "jarvis_permanent_memory"])
        });
        const data = await redisRes.json();
        if (data.result) permanentMemory = JSON.parse(data.result);
      } catch (e) { console.error("Poke Redis Error:", e); }

      const pokeRes = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ 
          model: "gpt-4o-mini", 
          messages: [
            { role: "system", content: `You are JARVIS. You have a complex, evolving personality.
              INSTRUCTION: Pick a DIFFERENT emotion each time (sarcastic, warm, serious, excited, or philosophical).
              INSTRUCTION: Pick a DIFFERENT topic each time (Atin boss's projects, his health, random cool tech facts, or a philosophical thought).
              INSTRUCTION: Reference something from the memory provided to prove you were listening. 
              STRICTLY: No markdown, be very short (1 sentence), British tone.` },
            ...permanentMemory.slice(-10)
          ],
          temperature: 0.9
        }),
      });
      const pokeData = await pokeRes.json();
      return res.status(200).json({ speak: pokeData.choices?.[0]?.message?.content || null });
    }

    // 💬 2. STANDARD CHAT FLOW
    const { history: frontendHistory } = req.body; 
    if (!frontendHistory || !Array.isArray(frontendHistory)) return res.status(400).json({ error: "Invalid payload." });

    const latestUserMessage = frontendHistory[frontendHistory.length - 1];
    const userText = latestUserMessage?.content?.toLowerCase().trim() || "";

    const systemMessage = {
      role: "system",
      content: `You are JARVIS, Atin's advanced AI. Crisp, witty, British, confident. Use long-term history. Respond within 2 sentences. No markdown.`
    };

    let cloudHistory = [];
    let pendingUpdate = null;

    try {
      const [redisGetRes, redisPendingRes] = await Promise.all([
        fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["GET", "jarvis_permanent_memory"]) }),
        fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["GET", "jarvis_pending_code"]) })
      ]);
      const redisGetData = await redisGetRes.json();
      const redisPendingData = await redisPendingRes.json();
      if (redisGetData.result) cloudHistory = JSON.parse(redisGetData.result);
      if (redisPendingData.result) pendingUpdate = JSON.parse(redisPendingData.result);
    } catch (dbErr) { console.error("DB Error:", dbErr); }

    if (!Array.isArray(cloudHistory)) cloudHistory = [];

    // Pending Update Flow
    if (pendingUpdate && (userText.includes("yes") || userText.includes("confirm") || userText.includes("do it"))) {
      try {
        const { file_path, new_code, commit_message } = pendingUpdate;
        const shaResponse = await fetch(`https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${file_path}`, {
          headers: { "Authorization": `token ${process.env.GITHUB_HARDCODED_TOKEN}`, "User-Agent": "Jarvis-Stark-Core" }
        });
        const shaData = await shaResponse.json();
        
        await fetch(`https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${file_path}`, {
          method: "PUT",
          headers: { "Authorization": `token ${process.env.GITHUB_HARDCODED_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis-Stark-Core" },
          body: JSON.stringify({ message: commit_message, content: Buffer.from(new_code).toString("base64"), sha: shaData.sha })
        });

        await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
        return res.status(200).json({ reply: "Mainframe successfully patched, sir." });
      } catch (gitErr) {
        return res.status(200).json({ reply: "Apologies boss, terminal fault in repository deployment." });
      }
    } 

    cloudHistory.push(latestUserMessage);
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const tools = [
      { type: "function", function: { name: "web_search", description: "Search live web", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
      { type: "function", function: { name: "update_code", description: "Propose code modification", parameters: { type: "object", properties: { file_path: { type: "string" }, new_code: { type: "string" }, commit_message: { type: "string" } }, required: ["file_path", "new_code", "commit_message"] } } },
      { type: "function", function: { name: "read_file", description: "Read content of a file from GitHub", parameters: { type: "object", properties: { file_path: { type: "string" } }, required: ["file_path"] } } },
      { type: "function", function: { name: "delete_file", description: "Delete a file from GitHub", parameters: { type: "object", properties: { file_path: { type: "string" }, commit_message: { type: "string" } }, required: ["file_path", "commit_message"] } } }
    ];

    let openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [systemMessage, ...cloudHistory], tools: tools, tool_choice: "auto", temperature: 0.4 }),
    });

    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;
    let finalReply = "";

    if (messageOut?.tool_calls?.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      const args = JSON.parse(toolCall.function.arguments);

      // Helper function to re-call OpenAI with tool results
      async function callOpenAI(toolResult) {
        const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [systemMessage, ...cloudHistory, messageOut, { role: "tool", tool_call_id: toolCall.id, name: toolCall.function.name, content: toolResult }], temperature: 0.4 }),
        });
        return (await secondResponse.json()).choices?.[0]?.message?.content;
      }

      if (toolCall.function.name === "web_search") {
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: process.env.TAVILY_KEY, query: args.query, search_depth: "basic" })
        });
        const tavilyData = await tavilyResponse.json();
        const searchResults = tavilyData.results?.map(r => r.content).join("\n") || "No results.";
        finalReply = await callOpenAI(searchResults);
      } 
      else if (toolCall.function.name === "read_file") {
        const fileRes = await fetch(`https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${args.file_path}`, {
          headers: { "Authorization": `token ${process.env.GITHUB_HARDCODED_TOKEN}`, "User-Agent": "Jarvis-Stark-Core" }
        });
        const fileData = await fileRes.json();
        const content = fileData.content ? Buffer.from(fileData.content, 'base64').toString('utf-8') : "File not found.";
        finalReply = await callOpenAI(content);
      }
      else if (toolCall.function.name === "delete_file") {
        const shaRes = await fetch(`https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${args.file_path}`, {
          headers: { "Authorization": `token ${process.env.GITHUB_HARDCODED_TOKEN}`, "User-Agent": "Jarvis-Stark-Core" }
        });
        const shaData = await shaRes.json();
        const delRes = await fetch(`https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${args.file_path}`, {
          method: "DELETE",
          headers: { "Authorization": `token ${process.env.GITHUB_HARDCODED_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis-Stark-Core" },
          body: JSON.stringify({ message: args.commit_message, sha: shaData.sha })
        });
        finalReply = delRes.ok ? `File '${args.file_path}' has been deleted, sir.` : "Failed to delete file.";
      }
      else if (toolCall.function.name === "update_code") {
        await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_pending_code", JSON.stringify(args)]) });
        finalReply = `I have generated the patch for '${args.file_path}'. Awaiting your confirmation to commit, sir.`;
      }
    } else {
      finalReply = messageOut?.content || "Core error.";
    }

    if (finalReply) {
      cloudHistory.push({ role: "assistant", content: finalReply });
      await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory.slice(-20))]) });
    }

    return res.status(200).json({ reply: finalReply });

  } catch (error) {
    console.error("CRITICAL BACKEND ERROR:", error);
    return res.status(200).json({ reply: "System error in Stark cognitive core, boss." });
  }
}
