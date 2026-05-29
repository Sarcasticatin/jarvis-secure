export default async function handler(req, res) {

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {

    const response = await fetch(
      "https://api.openai.com/v1/audio/speech",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: "sage",
          input: req.body.text,
          response_format: "mp3"
        })
      }
    );

    if (!response.ok) {

      const error = await response.text();

      return res.status(response.status).json({
        error
      });
    }

    const audioBuffer =
      Buffer.from(
        await response.arrayBuffer()
      );

    res.setHeader(
      "Content-Type",
      "audio/mpeg"
    );

    res.send(audioBuffer);

  } catch (err) {

    return res.status(500).json({
      error: err.message
    });

  }
}