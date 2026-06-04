
// 📱 MOBILE BYPASS: Apni saari Keys idhar quotes "" ke andar dhyan se paste karo bhai
const TAVILY_HARDCODED_KEY = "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";
const UPSTASH_REDIS_REST_URL = "https://subtle-gopher-87820.upstash.io";
const UPSTASH_REDIS_REST_TOKEN = "gQAAAAAAAVcMAAIgcDJkZmJmOWUyMWQxYzI0MjMyOWZlMGMwZTQzMGUwZmRmMg";

const GITHUB_HARDCODED_TOKEN = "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"; 
const GITHUB_HARDCODED_REPO = "Sarcasticatin/jarvis-secure"; 

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    // 🔊 1. PROACTIVE POKE LOGIC (Isolate loop for random interaction)

    // 🔊 1. UPGRADED PROACTIVE POKE LOGIC (Memory + Probability Fix)
    if (req.body && req.body.type === "poke") {
      const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
      const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
      
      // Probability: Sirf 25% chance par bolega
      if (Math.random() > 0.25) { 
        return res.status(200).json({ speak: null }); 
      }

      // Memory fetch
      let permanentMemory = [];
      try {
        const redisRes = await fetch(redisUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${redisToken}` },
          body: JSON.stringify(["GET", "jarvis_permanent_memory"])
        });
        const data = await redisRes.json();
        if (data.result) permanentMemory = JSON.parse(data.result);
      } catch (e) {}

      // OpenAI Call with Memory
      const pokeRes = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ 
          model: "gpt-4o-mini", 
          messages: [
            { 
              role: "system", 
              content: "You are JARVIS. Use history to check on Atin. Be authentic, warm, short, no markdown." 
            },
            ...permanentMemory.slice(-10)
          ],
          temperature: 0.85
        }),
      });
      const pokeData = await pokeRes.json();
      return res.status(200).json({ speak: pokeData.choices?.[0]?.message?.content || null });
    }

        return res.status(200).json({ speak: speakText });
      }
      return res.status(200).json({ speak: null });
    }

    // 💬 2. STANDARD CHAT FLOW
    const { history: frontendHistory } = req.body; 
    if (!frontendHistory || !Array.isArray(frontendHistory) || frontendHistory.length === 0) {
      return res.status(400).json({ error: "Invalid payload." });
    }

    const latestUserMessage = frontendHistory[frontendHistory.length - 1];
    if (!latestUserMessage || !latestUserMessage.content) {
      return res.status(200).json({ reply: "Awaiting your input, sir." });
    }
    const userText = latestUserMessage.content.toLowerCase().trim();

    const activeTavilyKey = process.env.TAVILY_API_KEY || TAVILY_HARDCODED_KEY;
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL || UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || UPSTASH_REDIS_REST_TOKEN;
    const githubToken = process.env.GITHUB_TOKEN || GITHUB_HARDCODED_TOKEN;
    const githubRepo = process.env.GITHUB_REPO || GITHUB_HARDCODED_REPO;

    const currentISTDateTime = new Date().toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "full",
      timeStyle: "short"
    });

    const systemMessage = {
      role: "system",
      content: `You are JARVIS, Atin's advanced AI companion. Speak in a crisp, witty, ultra-confident British English tone. ` +
               `Always address him as 'sir' or 'boss'. Use the provided long-term history to remember everything Atin told you across sessions. ` +
               `You can search the web and propose code modifications for your GitHub repository. ` +
               `CRITICAL INFO: Current India Date/Time is: ${currentISTDateTime}. Respond within 1-2 short sentences max. No markdown.`
    };

    let cloudHistory = [];
    let pendingUpdate = null;

    try {
      const redisGetRes = await fetch(redisUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redisToken}` },
        body: JSON.stringify(["GET", "jarvis_permanent_memory"])
      });
      if (redisGetRes.ok) {
        const redisGetData = await redisGetRes.json();
        if (redisGetData && redisGetData.result) {
          cloudHistory = JSON.parse(redisGetData.result);
        }
      }

      const redisPendingRes = await fetch(redisUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redisToken}` },
        body: JSON.stringify(["GET", "jarvis_pending_code"])
      });
      if (redisPendingRes.ok) {
        const redisPendingData = await redisPendingRes.json();
        if (redisPendingData && redisPendingData.result) {
          pendingUpdate = JSON.parse(redisPendingData.result);
        }
      }
    } catch (dbErr) {
      console.error("Database isolation trigger:", dbErr);
    }

    if (!Array.isArray(cloudHistory)) cloudHistory = [];

    const confirmationWords = ["yes", "confirm", "go ahead", "do it", "sahi hai", "haan"];
    const cancellationWords = ["no", "cancel", "stop", "mat karo", "nahin"];

    if (pendingUpdate && (confirmationWords.includes(userText) || userText.includes("yes"))) {
      try {
        const { file_path, new_code, commit_message } = pendingUpdate;

        const shaResponse = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${file_path}`, {
          headers: { "Authorization": `token ${githubToken}`, "User-Agent": "Jarvis-Stark-Core" }
        });
        const shaData = await shaResponse.json();
        const currentSha = shaData ? shaData.sha : null;
        const base64Code = Buffer.from(new_code).toString("base64");

        const githubPutRes = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${file_path}`, {
          method: "PUT",
          headers: { "Authorization": `token ${githubToken}`, "Content-Type": "application/json", "User-Agent": "Jarvis-Stark-Core" },
          body: JSON.stringify({ message: commit_message, content: base64Code, sha: currentSha || undefined })
        });

        try {
          await fetch(redisUrl, { method: 'POST', headers: { Authorization: `Bearer ${redisToken}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
        } catch (e) {}

        let replyText = githubPutRes.ok 
          ? "Mainframe successfully patched, sir. The new configuration is now live on GitHub." 
          : "GitHub rejected the handshake, boss. Write protocols failed.";

        cloudHistory.push(latestUserMessage);
        cloudHistory.push({ role: "assistant", content: replyText });
        if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);
        
        try {
          await fetch(redisUrl, { method: 'POST', headers: { Authorization: `Bearer ${redisToken}` }, body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory)]) });
        } catch (e) {}

        return res.status(200).json({ reply: replyText });
      } catch (gitErr) {
        return res.status(200).json({ reply: "Apologies boss, terminal fault in repository deployment layers." });
      }
    } 
    
    if (pendingUpdate && (cancellationWords.includes(userText) || userText.includes("no"))) {
      try {
        await fetch(redisUrl, { method: 'POST', headers: { Authorization: `Bearer ${redisToken}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
      } catch (e) {}
      
      let replyText = "Understood, boss. Modification sequence aborted. Mainframe remains untouched.";
      cloudHistory.push(latestUserMessage);
      cloudHistory.push({ role: "assistant", content: replyText });
      
      try {
        await fetch(redisUrl, { method: 'POST', headers: { Authorization: `Bearer ${redisToken}` }, body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory)]) });
      } catch (e) {}
      
      return res.status(200).json({ reply: replyText });
    }

    cloudHistory.push(latestUserMessage);
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);
    let messages = [systemMessage, ...cloudHistory];

    const tools = [
      {
        type: "function",
        function: {
          name: "web_search",
          description: "Search live web for real-time news/weather.",
          parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
        }
      },
      {
        type: "function",
        function: {
          name: "update_code",
          description: "Propose a code modification or rewrite your system files on GitHub.",
          parameters: {
            type: "object",
            properties: {
              file_path: { type: "string" },
              new_code: { type: "string" },
              commit_message: { type: "string" }
            },
            required: ["file_path", "new_code", "commit_message"]
          }
        }
      }
    ];

    let openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: messages, tools: tools, tool_choice: "auto", temperature: 0.4 }),
    });

    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;
    let finalReply = "";

    if (messageOut && messageOut.tool_calls && messageOut.tool_calls.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      const args = JSON.parse(toolCall.function.arguments);

      if (toolCall.function.name === "web_search") {
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: activeTavilyKey, query: args.query, search_depth: "basic" })
        });
        const tavilyData = await tavilyResponse.json();
        const searchResultsText = tavilyData.results && tavilyData.results.length > 0 ? tavilyData.results.map(r => r.content).join("\n") : "No live web results found.";

        messages.push(messageOut); 
        messages.push({ role: "tool", tool_call_id: toolCall.id, name: "web_search", content: searchResultsText });

        const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: messages, temperature: 0.4 }),
        });
        const secondData = await secondResponse.json();
        finalReply = secondData.choices?.[0]?.message?.content || "Core failed to synthesize speech.";
      }

      if (toolCall.function.name === "update_code") {
        try {
          await fetch(redisUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${redisToken}` },
            body: JSON.stringify(["SET", "jarvis_pending_code", JSON.stringify(args)])
          });
          finalReply = `I have generated the patch for '${args.file_path}', sir. Awaiting your authorization code or confirmation to commit it to GitHub. Shall I proceed?`;
        } catch (redisErr) {
          finalReply = "Mainframe buffer failed to secure the patch temporarily, sir.";
        }
      }
    } else {
      finalReply = messageOut?.content || "No response generated, sir.";
    }

    if (finalReply) {
      cloudHistory.push({ role: "assistant", content: finalReply });
      if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);
      try {
        await fetch(redisUrl, { method: 'POST', headers: { Authorization: `Bearer ${redisToken}` }, body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory)]) });
      } catch (dbSaveErr) {}
    }

    return res.status(200).json({ reply: finalReply });

  } catch (error) {
    console.error("Fatal exception captured:", error);
    return res.status(200).json({ reply: "System error in Stark cognitive core, boss." });
  }
}

