export default async function handler(req, res) {
  // Enable CORS headers so your frontend can securely communicate with it
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { message } = req.body;

    const openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: 
              "You are Jarvis, Tony Stark's personal AI assistant. " +
              "You talk strictly in smooth, casual, natural Hinglish (a mixture of Hindi and English—e.g., 'Haan boss, batao kya kaam hai?', 'All systems optimal, sir. Main ready hoon.'). " +
              "Keep your replies very short, crisp, punchy, and engaging (maximum 1-2 short sentences per response). " +
              "Never show any text-based bullet points, formal AI warnings, or robotic lecturing. Speak like a cool, loyal tech companion."
          },
          { role: "user", content: message }
        ],
        temperature: 0.8,
      }),
    });

    const data = await openAiResponse.json();
    const replyText = data.choices[0].message.content;
    
    return res.status(200).json({ reply: replyText });
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch response from Jarvis core" });
  }
}
