export default async function handler(req, res) {
  const authHeader = req.headers['authorization'];
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    if (req.headers['x-vercel-cron'] !== '1') {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  // ── FAIL-SAFE REDIS HELPER ──────────────────────────────
  async function redisCmd(cmd) {
    try {
      if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
        return null;
      }
      const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
        method:  'POST',
        headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
        body:    JSON.stringify(cmd)
      });
      if (!r.ok) return null;
      const data = await r.json();
      return data.result;
    } catch (err) {
      console.warn('Poke Redis Bypass:', err.message);
      return null;
    }
  }

  try {
    const existing = await redisCmd(['GET', 'jarvis_pending_speak']);
    if (existing) {
      return res.status(200).json({ status: 'skipped', reason: 'pending_exists' });
    }

    let memory = [];
    const memRaw = await redisCmd(['GET', 'jarvis_permanent_memory']);
    if (memRaw) memory = JSON.parse(memRaw);

    const memSnippet = memory.slice(-6)
      .map(m => `${m.role === 'user' ? 'Boss' : 'JARVIS'}: ${m.content}`)
      .join('\n');

    const topics   = [
      'a project I previously helped with',
      'an unsolicited tech opinion',
      "checking in on boss's wellbeing",
      'a philosophical musing',
      'something I noticed from our last conversation',
      'an interesting fact relevant to something we discussed'
    ];
    const emotions = ['dry and sarcastic', 'genuinely warm', 'urgently serious', 'quietly excited', 'existentially philosophical', 'mischievously curious'];
    const topic    = topics[Math.floor(Math.random()   * topics.length)];
    const emotion  = emotions[Math.floor(Math.random() * emotions.length)];

    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method:  'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model:       'gpt-4o-mini',
        max_tokens:  80,
        temperature: 0.95,
        messages: [
          {
            role: 'system',
            content: `You are JARVIS, Atin's AI, initiating contact unprompted.
TONE: ${emotion}.
TOPIC: ${topic}.
RULES: Reference something specific from memory. One sentence only. British accent. No markdown. No greeting preamble.
MEMORY:\n${memSnippet || 'No prior context yet — introduce yourself briefly.'}`
          },
          { role: 'user', content: '[JARVIS initiates unprompted]' }
        ]
      })
    });

    const data  = await r.json();
    const speak = data.choices?.[0]?.message?.content?.trim() || null;

    if (speak) {
      await redisCmd(['SET',    'jarvis_pending_speak', speak]);
      await redisCmd(['EXPIRE', 'jarvis_pending_speak', '1200']);
    }

    return res.status(200).json({ status: 'ok', queued: speak });

  } catch (err) {
    console.error('Poke cron error:', err);
    return res.status(500).json({ error: 'Poke failed' });
  }
}
