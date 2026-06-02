// 📱 MOBILE BYPASS: Apni saari Keys idhar quotes "" ke andar dhyan se paste karo bhai
const TAVILY_HARDCODED_KEY = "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";
const UPSTASH_REDIS_REST_URL = "https://subtle-gopher-87820.upstash.io";
const UPSTASH_REDIS_REST_TOKEN = "gQAAAAAAAVcMAAIgcDJkZmJmOWUyMWQxYzI0MjMyOWZlMGMwZTQzMGUwZmRmMg";
const GITHUB_HARDCODED_TOKEN = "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"; 
const GITHUB_HARDCODED_REPO = "Sarcasticatin/jarvis-secure
"; 

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { history: frontendHistory } = req.body; 
    if (!frontendHistory || !Array.isArray(frontendHistory) || frontendHistory.length === 0) {
      return res.status(400).json({ error: "Invalid payload." });
    }

    // 1. Extract only the latest user message from frontend
    const latestUserMessage = frontendHistory[frontendHistory.length - 1];

    const activeTavilyKey = process.env.TAVILY_API_KEY || TAVILY_HARDCODED_KEY;
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL || UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || UPSTASH_REDIS_REST_TOKEN;
    const githubToken = process.env.GITHUB_TOKEN || GITHUB_HARDCODED_TOKEN;
    const githubRepo = process.env.GITHUB_REPO || GITHUB_HARDCODED_REPO;

    // ⏱️ Clock Engine (IST Time)
    const currentISTDateTime = new Date().toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "full",
      timeStyle: "short"
    });

    const systemMessage = {
      role: "system",
      content: `You are JARVIS, Atin's advanced AI companion. Speak in a crisp, witty, ultra-confident British English tone. ` +
               `Always address him as 'sir' or 'boss'. Use the provided long-term history to remember everything Atin told you across sessions. ` +
               `You can search the web and rewrite your own source code repository on GitHub when requested. ` +
               `CRITICAL INFO: Current India Date/Time is: ${currentISTDateTime}. Respond within 1-2 short sentences max. No markdown.`
    };

    // 2. 🧠 LOAD LONG-TERM MEMORY FROM UPSTASH CLOUD
    let cloudHistory = [];
    try {
      const redisGetRes = await fetch(redisUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redisToken}` },
        body: JSON.stringify(["GET", "jarvis_permanent_memory"])
      });
      const redisGetData = await redisGetRes.json();
      if (redisGetData.result) {
        cloudHistory = JSON.parse(redisGetData.result);
      }
    } catch (dbErr) {
      console.error("Database read error:", dbErr);
    }

    // Push current user message into our true cloud history
    cloudHistory.push(latestUserMessage);

    // Limit memory to last 20 messages so it doesn't overflow OpenAI context
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    let messages = [systemMessage, ...cloudHistory];

    const tools = [
      {
        type: "function",
        function: {
          name: "web_search",
          description: "Search live web for real-time news/weather. Do NOT use for basic time or past personal facts.",
          parameters: {
            type: "object",
            properties: { query: { type: "string", description: "Search query" } },
            required: ["query"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "update_code",
          description: "Update source code files on GitHub. Use this tool whenever Atin (boss) asks you to rewrite, patch, or modify your code/system.",
          parameters: {
            type: "object",
            properties: {
              file_path: { type: "string", description: "The path of the file to update (e.g., api/chat.js)" },
              new_code: { type: "string", description: "The complete new raw code/content for the file." },
              commit_message: { type: "string", description: "Brief description of the modifications made." }
            },
            required: ["file_path", "new_code", "commit_message"]
          }
        }
      }
    ];

    // First Call to OpenAI
    let openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: messages,
        tools: tools,
        tool_choice: "auto",
        temperature: 0.4,
      }),
    });

    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;

    let finalReply = "";

    // Handle Tools (Search or Code Update)
    if (messageOut && messageOut.tool_calls && messageOut.tool_calls.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      const args = JSON.parse(toolCall.function.arguments);

      // 🔍 CASE 1: WEB SEARCH
      if (toolCall.function.name === "web_search") {
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: activeTavilyKey, query: args.query, search_depth: "basic" })
        });
        const tavilyData = await tavilyResponse.json();
        const searchResultsText = tavilyData.results && tavilyData.results.length > 0
          ? tavilyData.results.map(r => r.content).join("\n")
          : "No live web results found.";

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

      // 🛠️ CASE 2: SELF UPDATING CODE (GitHub Integration)
      if (toolCall.function.name === "update_code") {
        try {
          const { file_path, new_code, commit_message } = args;

          // A. Fetch current file SHA from GitHub API
          const shaResponse = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${file_path}`, {
            headers: { 
              "Authorization": `token ${githubToken}`,
              "User-Agent": "Jarvis-Stark-Core" 
            }
          });
          const shaData = await shaResponse.json();
          const currentSha = shaData.sha;

          // B. Convert raw text/code to base64 string for GitHub API compatibility
          const base64Code = Buffer.from(new_code).toString("base64");

          // C. Push modification to GitHub
          const githubPutRes = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${file_path}`, {
            method: "PUT",
            headers: {
              "Authorization": `token ${githubToken}`,
              "Content-Type": "application/json",
              "User-Agent": "Jarvis-Stark-Core"
            },
            body: JSON.stringify({
              message: commit_message,
              content: base64Code,
              sha: currentSha || undefined // Undefined works smoothly if file is newly created
            })
          });

          const executionStatus = githubPutRes.ok 
            ? "Success: Mainframe source files patched successfully on GitHub." 
            : "Error: Write operations rejected by GitHub protocol layers.";

          messages.push(messageOut);
          messages.push({ role: "tool", tool_call_id: toolCall.id, name: "update_code", content: executionStatus });

          // Final response generation so Jarvis can report back elegantly
          const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({ model: "gpt-4o-mini", messages: messages, temperature: 0.4 }),
          });
          const secondData = await secondResponse.json();
          finalReply = secondData.choices?.[0]?.message?.content || "System modified, but speech matrix faulted, sir.";

        } catch (gitErr) {
          finalReply = "I encountered a severe error trying to write to the repository layers, boss.";
        }
      }
    } else {
      finalReply = messageOut?.content || "No response generated, sir.";
    }

    // 3. 💾 SAVE UPDATED HISTORY BACK TO CLOUD REDIS
    if (finalReply) {
      cloudHistory.push({ role: "assistant", content: finalReply });
      if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

      try {
        await fetch(redisUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${redisToken}` },
          body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory)])
        });
      } catch (dbSaveErr) {
        console.error("Database save error:", dbSaveErr);
      }
    }

    return res.status(200).json({ reply: finalReply });

  } catch (error) {
    return res.status(200).json({ reply: "System error in Stark cognitive core, boss." });
  }
}

