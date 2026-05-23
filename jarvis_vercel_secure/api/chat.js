
export default async function handler(req, res) {

    if (req.method !== 'POST') {
        return res.status(405).json({
            error: 'Method not allowed'
        });
    }

    try {

        const response = await fetch(
            'https://api.openai.com/v1/chat/completions',
            {
                method: 'POST',

                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
                },

                body: JSON.stringify({
                    model: 'gpt-4.1-mini',

                    messages: [
                        {
                            role: 'system',
                            content: 'You are JARVIS, an intelligent Hinglish AI assistant.'
                        },
                        {
                            role: 'user',
                            content: req.body.message
                        }
                    ]
                })
            }
        );

        const data = await response.json();

        return res.status(200).json(data);

    } catch (err) {

        return res.status(500).json({
            error: err.message
        });

    }

}
