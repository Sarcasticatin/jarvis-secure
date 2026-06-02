// 📱 APNI TAVILY KEY IDHAR DHYAN SE RE-PASTE KAR DENA BHAI
const TAVILY_HARDCODED_KEY = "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";

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { history } = req.body; 
    if (!history || !Array.isArray(history)) {
      return res.status(400).json({ error: "Invalid history payload." });
    }

    const activeTavilyKey = process.env.TAVILY_API_KEY || TAVILY_HARDCODED_KEY;

    if (!activeTavilyKey || activeTavilyKey.includes("YOUR_TAVILY_API_KEY_HERE")) {
      return res.status(200).json({ reply: "System Error: Key missing." });
    }

    // ⏱️ LIVE CLOCK ENGINE: Har request par accurate India (IST) time calculate hoga
    const currentISTDateTime = new Date().toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "full",
      timeStyle: "short"
    });

    // System prompt me time inject kar diya taaki Jarvis ko hamesha current time pata ho
    const systemMessage = {
      role: "system",
      content: `You are JARVIS, Atin's advanced AI companion. Speak in a crisp, witty, ultra-confident British English tone. ` +
               `Always address him as 'sir' or 'boss'. ` +
               `CRITICAL INFO: The current date and time in Atin's location (India) is EXACTLY: ${currentISTDateTime}. ` +
               `If he asks for the time, date, or day, reply instantly using this info without triggering a web search. ` +
               `For other real-time info, use web search. Keep responses to 1-2 short sentences max. No markdown.`
    };

    let messages = [systemMessage, ...history];

    const tools = [{
      type: "function",
      function: {
        name: "web_search",
        description: "Search the live internet for real-time information, breaking news, weather, or current events. Do NOT use for basic current time/date queries.",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "Search query" } },
          required: ["query"]
        }
      }
    }];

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

    if (!messageOut) {
      return res.status(200).json({ reply: "Core Error: OpenAI failed." });
    }

    if (messageOut.tool_calls && messageOut.tool_calls.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      
      if (toolCall.function.name === "web_search") {
        const args = JSON.parse(toolCall.function.arguments);
        
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: activeTavilyKey,
            query: args.query,
            search_depth: "basic"
          })
        });

        const tavilyData = await tavilyResponse.json();
        
        if (tavilyData.detail) {
          return res.status(200).json({ reply: "Tavily key authentication failed, sir." });
        }

        const searchResultsText = tavilyData.results && tavilyData.results.length > 0
          ? tavilyData.results.map(r => r.content).join("\n")
          : "No live web results found.";

        messages.push(messageOut); 
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          name: "web_search",
          content: searchResultsText
        });

        const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: messages,
            temperature: 0.4,
          }),
        });

        const secondData = await secondResponse.json();
        return res.status(200).json({ reply: secondData.choices?.[0]?.message?.content || "Core failed to respond." });
      }
    }

    return res.status(200).json({ reply: messageOut.content });

  } catch (error) {
    return res.status(200).json({ reply: "System error occurred, boss." });
  }
}
