export default async function handler(req, res) {
  // Setup standard headers for browser security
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
    const { message } = req.body;

    // 1. Call OpenAI API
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
              "You are Jarvis, Atin's personal AI assistant. " +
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
    
    if (!data.choices || !data.choices[0]) {
      return res.status(500).json({ error: "OpenAI did not return a valid choices array" });
    }

    const replyText = data.choices[0].message.content;
    let base64Audio = null;

    // 2. Call ElevenLabs API (with try-catch for safety fallback)
    if (process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID) {
      try {
        const elevenLabsResponse = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}`,
          {
            method: "POST",
            headers: {
              "xi-api-key": process.env.ELEVENLABS_API_KEY,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              text: replyText,
              model_id: "eleven_multilingual_v2", // Best model for Hinglish/Hindi accent
              voice_settings: {
                stability: 0.45,
                similarity_boost: 0.8,
              },
            }),
          }
        );

        if (elevenLabsResponse.ok) {
          const audioBuffer = await elevenLabsResponse.arrayBuffer();
          base64Audio = Buffer.from(audioBuffer).toString('base64');
        } else {
          console.error("ElevenLabs API error:", elevenLabsResponse.statusText);
        }
      } catch (audioErr) {
        console.error("Failed to generate ElevenLabs audio, falling back to text-only backend response:", audioErr);
      }
    }

    // Return both text reply and base64 audio
    return res.status(200).json({ 
      reply: replyText, 
      audio: base64Audio 
    });

  } catch (error) {
    return res.status(500).json({ error: "Failed to connect to Jarvis core router" });
  }
}
