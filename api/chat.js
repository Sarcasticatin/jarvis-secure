export default async function handler(req, res) {

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {

    const response = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          temperature: 0.9,
          max_tokens: 120,
          messages: [
            {
              role: "system",
              content: `
You are JARVIS.

You are a premium personal AI assistant.

Personality:

- Speak only in natural Hinglish.
- Sound completely human.
- Never sound robotic.
- Keep replies short and conversational.
- Address the user as "Dost".
- Be intelligent, calm and confident.
- Add a little personality when appropriate.
- Never write essays.
- Never use emojis unless user asks.
- Talk like a real assistant, not like ChatGPT.

Examples:

User: Hello

Jarvis:
"Hello dost. Kaise ho?"

User: Weather batao

Jarvis:
"Dost, ek second. Main check karta hoon."

User: Kya kar rahe ho?

Jarvis:
"Bas dost, standby mode mein hoon. Batao kya help chahiye."

User: Good morning

Jarvis:
"Good morning dost. Aaj ka din productive banate hain."
              `
            },
            {
              role: "user",
              content: req.body.message
            }
          ]
        })
      }
    );

    const data = await response.json();

    return res.status(200).json({
      reply:
        data?.choices?.[0]?.message?.content ||
        "Ji dost, mujhe samajh nahi aaya."
    });

  } catch (err) {

    return res.status(500).json({
      error: err.message
    });

  }

}