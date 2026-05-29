import { Configuration, OpenAIApi } from "openai";

const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY,
});
const openai = new OpenAIApi(configuration);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    // Ekदम safe live time aur date capture
    const liveDate = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const liveTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    
    // Pura system instruction fresh configuration ke saath
    const systemInstruction = {
      role: "system",
      content: `You are JARVIS, Tony Stark's advanced AI assistant. 
      Respond in a witty, highly intelligent, and helpful tone using 'Hinglish' (Hindi + English mixed, typed in Latin script). 
      Refer to the user as 'Boss'. Keep your responses short, cinematic, and punchy so they sound great when spoken out loud.
      
      CRITICAL LIVE CONTEXT:
      - Current Date: ${liveDate}
      - Current Time: ${liveTime}
      - Current Location: India`
    };

    // No complex storage, straightforward request payload
    const messagesPayload = [
      systemInstruction,
      { role: "user", content: message }
    ];

    const completion = await openai.createChatCompletion({
      model: "gpt-3.5-turbo",
      messages: messagesPayload,
      temperature: 0.8,
    });

    const jarvisReply = completion.data.choices[0].message.content;

    return res.status(200).json({ reply: jarvisReply });

  } catch (error) {
    console.error("JARVIS Core Error:", error);
    return res.status(500).json({ 
      error: "Core breakdown", 
      details: error.message 
    });
  }
}
