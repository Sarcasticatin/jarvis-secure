export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const text = req.body?.text;
  if (!text) {
    return res.status(400).json({ error: "Text is required" });
  }

  // 1. Pehle ElevenLabs try karega
  if (process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID) {
    try {
      const elRes = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}`,
        {
          method: "POST",
          headers: {
            "xi-api-key": process.env.ELEVENLABS_API_KEY,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg"
          },
          body: JSON.stringify({
            text,
            model_id: "eleven_multilingual_v2",
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.75
            }
          })
        }
      );

      if (elRes.ok) {
        const audioBuffer = Buffer.from(await elRes.arrayBuffer());
        res.setHeader("Content-Type", "audio/mpeg");
        return res.send(audioBuffer);
      }
    } catch (err) {
      console.warn("ElevenLabs skipped:", err.message);
    }
  }

  // 2. Fallback: OpenAI TTS try karega
  if (process.env.OPENAI_API_KEY) {
    try {
      const oaRes = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: "sage",
          input: text,
          response_format: "mp3"
        })
      });

      if (oaRes.ok) {
        const audioBuffer = Buffer.from(await oaRes.arrayBuffer());
        res.setHeader("Content-Type", "audio/mpeg");
        return res.send(audioBuffer);
      }
    } catch (err) {
      console.warn("OpenAI TTS skipped:", err.message);
    }
  }

  // 3. Dono fail hone par device/browser ki built-in voice chalegi
  return res.status(503).json({ error: "Cloud TTS unavailable, falling back to device voice." });
}
