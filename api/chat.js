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
    // 🧠 Yahan hum sirf single message nahi, balki poori 'history' le rahe hain
    const { history } = req.body; 

    if (!history || !Array.isArray(history)) {
      return res.status(400).json({ error: "Invalid history payload." });
    }

    // System prompt jo Jarvis ka character design karta hai
    const systemMessage = {
      role: "system",
      content: 
        "You are JARVIS, Atin's advanced and deeply loyal AI companion. " +
        "You speak in a highly sophisticated, crisp, witty, and ultra-confident English tone. " +
        "Always address him as 'sir' or 'boss' naturally. " +
        "Use the provided conversation history to maintain context and remember what Atin told you earlier. " +
        "Keep your responses extremely brief, punchy, and conversational (maximum 1-2 short sentences per turn). " +
        "Never use any formatting like bolding, markdown stars, or bullet points."
    };

    // System prompt ko history ke sabse upar jodna
    const messages = [systemMessage, ...history];

    const openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: messages,
        temperature: 0.7,
      }),
    });

    const data = await openAiResponse.json();
    
    if (data.choices && data.choices[0]) {
      const replyText = data.choices[0].message.content;
      return res.status(200).json({ reply: replyText });
    } else {
      return res.status(500).json({ error: "OpenAI core breakdown." });
    }
  } catch (error) {
    return res.status(500).json({ error: "Jarvis core connection lost." });
  }
}
