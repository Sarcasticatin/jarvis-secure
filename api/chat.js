// 📱 MOBILE BYPASS: Agar Vercel me environment variable daalne me dikkat hai,
// toh apni 'tvly-...' wali key niche quotes "" ke andar paste kar do.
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

    // 🔒 Pehle Vercel ke dashboard wali key check karega, agar wo nahi mili toh hardcoded key use karega
    const activeTavilyKey = process.env.TAVILY_API_KEY || TAVILY_HARDCODED_KEY;

    if (!activeTavilyKey || activeTavilyKey.includes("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")) {
      return res.status(500).json({ error: "Jarvis search core missing API Key." });
    }

    const systemMessage = {
      role: "system",
      content: 
        "You are JARVIS, Atin's advanced and deeply loyal AI companion. " +
        "You speak in a highly sophisticated, crisp, witty, and ultra-confident English tone. " +
        "Always address him as 'sir' or 'boss' naturally. " +
        "Use the provided conversation history and live web search results to give extremely accurate, up-to-date answers. " +
        "Keep your responses extremely brief, punchy, and conversational (maximum 1-2 short sentences per turn). " +
        "Never use any formatting like bolding, markdown stars, or bullet points. Speak seamlessly."
    };

    let messages = [systemMessage, ...history];

    const tools = [{
      type: "function",
      function: {
        name: "web_search",
        description: "Search the live internet for real-time information, breaking news, weather, sports scores, current events, or up-to-date tech facts.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "The precise search query to look up on the live web." }
          },
          required: ["query"]
        }
      }
    }];

    // First Call: Ask GPT if it needs to search the web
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
        temperature: 0.6,
      }),
    });

    let data = await openAiResponse.json();
    let messageOut = data.choices?.[0]?.message;

    if (!messageOut) {
      return res.status(500).json({ error: "OpenAI core breakdown." });
    }

    // AGENT LOOP: Check if GPT wants to trigger Tavily Search
    if (messageOut.tool_calls && messageOut.tool_calls.length > 0) {
      const toolCall = messageOut.tool_calls[0];
      
      if (toolCall.function.name === "web_search") {
        const args = JSON.parse(toolCall.function.arguments);
        const searchQuery = args.query;

        // Executing Tavily Live Search
        const tavilyResponse = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: activeTavilyKey, // Using the active key here
            query: searchQuery,
            search_depth: "basic",
            include_answer: false
          })
        });

        const tavilyData = await tavilyResponse.json();
        
        const searchResultsText = tavilyData.results && tavilyData.results.length > 0
          ? tavilyData.results.map(r => `- ${r.title}: ${r.content}`).join("\n")
          : "No relevant live web search results found.";

        messages.push(messageOut); 
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          name: "web_search",
          content: searchResultsText
        });

        // Second Call: Give search data to GPT
        const secondResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: messages,
            temperature: 0.5,
          }),
        });

        const secondData = await secondResponse.json();
        const replyText = secondData.choices?.[0]?.message?.content;
        return res.status(200).json({ reply: replyText || "Search completed, but core failed to synthesize speech." });
      }
    }

    return res.status(200).json({ reply: messageOut.content });

  } catch (error) {
    console.error("Backend Error:", error);
    return res.status(500).json({ error: "Jarvis search core integration lost." });
  }
}
