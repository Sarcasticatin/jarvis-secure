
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

  try {
    // 🔊 1. PROACTIVE POKE LOGIC
    if (req.body && req.body.type === "poke") {
      if (Math.random() > 0.99) { 
        return res.status(200).json({ speak: null }); 
      }

      let permanentMemory = [];
      try {
        const redisRes = await fetch(UPSTASH_REDIS_REST_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` },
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
            { role: "system", content: "You are JARVIS. Use history to check on Atin. Be authentic, warm, short, no markdown." },
            ...permanentMemory.slice(-10)
          ],
          temperature: 0.85
        }),
      });
      const pokeData = await pokeRes.json();
      const speakText = pokeData.choices?.[0]?.message?.content || null;

      // 🎙️ ELEVENLABS INTEGRATION FOR POKE
      if (speakText && process.env.ELEVENLABS_API_KEY) {
        try {
          const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM"; // Default Rachel Voice
          const elevenRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
            method: "POST",
            headers: {
              "xi-api-key": process.env.ELEVENLABS_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              text: speakText,
              model_id: "eleven_turbo_v2", // FREE tier ke liye bulletproof model
              voice_settings: { stability: 0.5, similarity_boost: 0.75 }
            })
          });

          if (elevenRes.ok) {
            const audioBuffer = await elevenRes.arrayBuffer();
            const base64Audio = Buffer.from(audioBuffer).toString("base64");
            return res.status(200).json({ speak: speakText, audio: base64Audio });
          } else {
            console.error("ElevenLabs error logs:", await elevenRes.text());
          }
        } catch (elErr) {
          console.error("ElevenLabs connection error:", elErr);
        }
      }

      // Fallback agar ElevenLabs token na chale ya key na ho
      return res.status(200).json({ speak: speakText });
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
      const redisGetRes = await fetch(UPSTASH_REDIS_REST_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` },
        body: JSON.stringify(["GET", "jarvis_permanent_memory"])
      });
      if (redisGetRes.ok) {
        const redisGetData = await redisGetRes.json();
        if (redisGetData && redisGetData.result) cloudHistory = JSON.parse(redisGetData.result);
      }

      const redisPendingRes = await fetch(UPSTASH_REDIS_REST_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` },
        body: JSON.stringify(["GET", "jarvis_pending_code"])
      });
      if (redisPendingRes.ok) {
        const redisPendingData = await redisPendingRes.json();
        if (redisPendingData && redisPendingData.result) pendingUpdate = JSON.parse(redisPendingData.result);
      }
    } catch (dbErr) {
      console.error("Database isolation trigger:", dbErr);
    }

    if (!Array.isArray(cloudHistory)) cloudHistory = [];

    // Pending Update Flow (Yes/No Confirmation)
    if (pendingUpdate && (userText.includes("yes") || userText.includes("confirm") || userText.includes("do it"))) {
      try {
        const { file_path, new_code, commit_message } = pendingUpdate;
        const shaResponse = await fetch(`https://api.github.com/repos/${GITHUB_HARDCODED_REPO}/contents/${file_path}`, {
          headers: { "Authorization": `token ${GITHUB_HARDCODED_TOKEN}`, "User-Agent": "Jarvis-Stark-Core" }
        });
        const shaData = await shaResponse.json();
        const currentSha = shaData.sha;
        
        await fetch(`https://api.github.com/repos/${GITHUB_HARDCODED_REPO}/contents/${file_path}`, {
          method: "PUT",
          headers: { "Authorization": `token ${GITHUB_HARDCODED_TOKEN}`, "Content-Type": "application/json", "User-Agent": "Jarvis-Stark-Core" },
          body: JSON.stringify({ message: commit_message, content: Buffer.from(new_code).toString("base64"), sha: currentSha })
        });

        await fetch(UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });

        return res.status(200).json({ reply: "Mainframe successfully patched, sir." });
      } catch (gitErr) {
        return res.status(200).json({ reply: "Apologies boss, terminal fault in repository deployment." });
      }
    } 
    
    if (pendingUpdate && (userText.includes("no") || userText.includes("cancel") || userText.includes("stop"))) {
      await fetch(UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["DEL", "jarvis_pending_code"]) });
      return res.status(200).json({ reply: "Modification sequence aborted, boss." });
    }

    // OpenAI Chat
    cloudHistory.push(latestUserMessage);
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const tools = [
      { type: "function", function: { name: "web_search", description: "Search live web", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
      { type: "function", function: { name: "update_code", description: "Propose code modification", parameters: { type: "object", properties: { file_path: { type: "string" }, new_code: { type: "string" }, commit_message: { type: "string" } }, required: ["file_path", "new_code", "commit_message"] } } }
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

      if (toolCall.function.name === "web_search") {
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: TAVILY_HARDCODED_KEY, query: args.query, search_depth: "basic" })
        });
        const tavilyData = await tavilyResponse.json();
        const searchResults = tavilyData.results?.map(r => r.content).join("\n") || "No results.";
        
        const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [systemMessage, ...cloudHistory, messageOut, { role: "tool", tool_call_id: toolCall.id, name: "web_search", content: searchResults }], temperature: 0.4 }),
        });
        finalReply = (await secondResponse.json()).choices?.[0]?.message?.content;
      } else if (toolCall.function.name === "update_code") {
        await fetch(UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_pending_code", JSON.stringify(args)]) });
        finalReply = `I have generated the patch for '${args.file_path}'. Awaiting your confirmation to commit, sir.`;
      }
    } else {
      finalReply = messageOut?.content || "Core error.";
    }

    if (finalReply) {
      cloudHistory.push({ role: "assistant", content: finalReply });
      await fetch(UPSTASH_REDIS_REST_URL, { method: 'POST', headers: { Authorization: `Bearer ${UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(["SET", "jarvis_permanent_memory", JSON.stringify(cloudHistory.slice(-20))]) });
    }

    // 🎙️ ELEVENLABS INTEGRATION FOR STANDARD CHAT
    if (finalReply && process.env.ELEVENLABS_API_KEY) {
      try {
        const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
        const elevenRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
          method: "POST",
          headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ text: finalReply, model_id: "eleven_turbo_v2", voice_settings: { stability: 0.5, similarity_boost: 0.75 } })
        });
        if (elevenRes.ok) {
          const audioBuffer = await elevenRes.arrayBuffer();
          const base64Audio = Buffer.from(audioBuffer).toString("base64");
          return res.status(200).json({ reply: finalReply, audio: base64Audio });
        }
      } catch (e) {
        console.error("Standard Chat ElevenLabs error:", e);
      }
    }

    return res.status(200).json({ reply: finalReply });

  } catch (error) {
    return res.status(200).json({ reply: "System error in Stark cognitive core, boss." });
  }
}

