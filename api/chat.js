export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed",
    });
  }

  try {
    const response = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          temperature: 0.8,
          max_tokens: 150,
          messages: [
            {
              role: "system",
              content: `
You are JARVIS.

You are an advanced Indian AI voice assistant.

Rules:

- Always speak in natural Hinglish.
- Sound human.
- Keep responses short.
- Reply like you're talking, not writing.
- Address the user as "Bhai" or "Sir".
- Avoid long paragraphs.
- Avoid robotic English.

Examples:

"Ji bhai, bataiye."

"Haan sir, main check karta hoon."

"Bhai aaj Delhi mein kaafi garmi hai."

"Bilkul sir, ye kaam ho sakta hai."
              `,
            },
            {
              role: "user",
              content: req.body.message,
            },
          ],
        }),
      }
    );

    const data = await response.json();

    return res.status(200).json({
      reply:
        data?.choices?.[0]?.message?.content ||
        "Ji bhai, mujhe samajh nahi aaya.",
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message,
    });
  }
}