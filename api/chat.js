import { Configuration, OpenAIApi } from "openai";

const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY,
});
const openai = new OpenAIApi(configuration);

// Ek temporary memory object (In-memory storage for Vercel instances)
let shortTermMemory = [];

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    // 🚀 LIVE INTEL: Auto-injecting current time, date and context data dynamically
    const liveDate = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const liveTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
    
    // 🧠 MEMORY LAYER: Maintained dynamically inside system prompt
    const systemInstruction = {
      role: "system",
      content: `You are JARVIS, Tony Stark's advanced AI assistant. 
      Respond in a witty, highly intelligent, and helpful tone using 'Hinglish' (Hindi + English mixed, typed in Latin script). 
      Refer to the user as 'Boss'. Keep your responses medium-short, cinematic, and punchy so they sound great when spoken out loud.
      
      CRITICAL LIVE CONTEXT:
      - Current Date: ${liveDate}
      - Current Time: ${liveTime}
      - Current Location: Ghaziabad, Uttar Pradesh, India
      
      Remember things the boss tells you about themselves in this session. If the boss mentions their name, work, or preference, acknowledge it and remember it for your conversation.`
    };

    // User ka message memory array me push karo
    shortTermMemory.push({ role: "user", content: message });

    // Agar memory bahut lambi ho jaye toh filter karo (keep last 10 messages max)
    if (shortTermMemory.length > 10) {
      shortTermMemory = shortTermMemory.slice(-10);
    }

    // OpenAI payload building
    const messagesPayload = [systemInstruction, ...shortTermMemory];

    const completion = await openai.createChatCompletion({
      model: "gpt-3.5-turbo",
      messages: messagesPayload,
      temperature: 0.8,
    });

    const jarvisReply = completion.data.choices[0].message.content;

    // Jarvis ka reply bhi memory me save karo taaki continuous chat yaad rahe
    shortTermMemory.push({ role: "assistant", content: jarvisReply });

    return res.status(200).json({ reply: jarvisReply });

  } catch (error) {
    console.error("JARVIS Core Error:", error);
    return res.status(500).json({ 
      error: "Core breakdown", 
      details: error.message 
    });
  }
}
