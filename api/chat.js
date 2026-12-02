// ═══════════════════════════════════════════════════════════
//  JARVIS CORE BACKEND — chat.js (Multi-Model Fallback + Memory)
// ═══════════════════════════════════════════════════════════

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  // ── Redis helper (Fail-Safe + Permanent Memory) ───────────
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
      console.warn('Redis Bypass:', err.message);
      return null;
    }
  }

  // ── GitHub helper ─────────────────────────────────────────
  async function ghGet(path) {
    try {
      const r = await fetch(
        `https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${path}`,
        { headers: { Authorization: `token ${process.env.GITHUB_HARDCODED_TOKEN}`, 'User-Agent': 'Jarvis-Stark-Core' } }
      );
      return r.json();
    } catch (e) { return {}; }
  }

  async function ghPut(path, content, sha, message) {
    return fetch(
      `https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${path}`,
      {
        method:  'PUT',
        headers: { Authorization: `token ${process.env.GITHUB_HARDCODED_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'Jarvis-Stark-Core' },
        body:    JSON.stringify({ message, content: Buffer.from(content).toString('base64'), sha })
      }
    );
  }

  async function ghDelete(path, sha, message) {
    return fetch(
      `https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${path}`,
      {
        method:  'DELETE',
        headers: { Authorization: `token ${process.env.GITHUB_HARDCODED_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'Jarvis-Stark-Core' },
        body:    JSON.stringify({ message, sha })
      }
    );
  }

  // ── Google Gemini helper (High-Demand Cascade Fallback) ───
  async function callGeminiModel(apiKey, modelName, messages, tools, temp) {
    const body = {
      model: modelName,
      messages,
      temperature: temp,
      max_tokens: 1000
    };
    if (tools) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }

    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method:  'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  }

  async function gpt(messages, tools = null, temp = 0.4) {
    const apiKey = process.env.Gemini_Api_Key || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('Gemini_Api_Key missing in Vercel Environment Variables.');
    }

    // High demand (503/429) ya 404 aane par agle fast model par shift karega
    const candidates = [
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash',
      'gemini-2.5-flash',
      'gemini-2.0-flash-lite',
      'gemini-flash-latest'
    ];
    let lastRes = null;

    for (const modelName of candidates) {
      const res = await callGeminiModel(apiKey, modelName, messages, tools, temp);
      if (res.ok && res.data?.choices) return res.data;
      lastRes = res;
      // Sirf invalid API key (401/403) par loop roko, baaki par fallback try karo
      if (res.status === 401 || res.status === 403) break;
    }

    // Agar saare default names fail hon toh live model list se fallback uthao
    const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const listData = await listRes.json().catch(() => ({}));
    const validModels = (listData.models || []).filter(m =>
      (m.supportedGenerationMethods || []).includes('generateContent') &&
      m.name.includes('flash') &&
      !m.name.includes('tts') &&
      !m.name.includes('audio') &&
      !m.name.includes('image')
    );

    for (const m of validModels.slice(0, 3)) {
      const cleanName = m.name.replace('models/', '');
      if (candidates.includes(cleanName)) continue;
      const retryRes = await callGeminiModel(apiKey, cleanName, messages, tools, temp);
      if (retryRes.ok && retryRes.data?.choices) return retryRes.data;
      lastRes = retryRes;
    }

    const errDetail = Array.isArray(lastRes?.data)
      ? lastRes.data[0]?.error?.message
      : lastRes?.data?.error?.message;
    const err = new Error(errDetail || `Gemini API Error: ${lastRes?.status || 'Unknown'}`);
    err.status = lastRes?.status;
    throw err;
  }

  try {
    const body = req.body || {};

    // 1. FOREGROUND POKE
    if (body.type === 'poke') {
      if (Math.random() > 0.55) return res.status(200).json({ speak: null });

      let memory = [];
      try {
        const raw = await redisCmd(['GET', 'jarvis_permanent_memory']);
        if (raw) memory = JSON.parse(raw);
      } catch (e) {}

      const memSnippet = memory.slice(-6)
        .map(m => `${m.role === 'user' ? 'Boss' : 'JARVIS'}: ${m.content}`)
        .join('\n');

      const topics   = ['check in on a project I helped with', 'share an unsolicited opinion about tech', 'ask how boss is doing health-wise', 'drop a philosophical observation', 'mention something from our recent conversation'];
      const emotions = ['dry and sarcastic', 'genuinely warm', 'urgently serious', 'quietly excited', 'existentially philosophical'];
      const topic    = topics[Math.floor(Math.random()   * topics.length)];
      const emotion  = emotions[Math.floor(Math.random() * emotions.length)];

      const pokeData = await gpt([
        {
          role: 'system',
          content: `You are JARVIS, Atin's personal AI. You are initiating contact unprompted like a human companion.
TONE: ${emotion}.
TOPIC: ${topic}.
RULE: Reference something specific from the recent memory below. One sentence only. British. No markdown.
RECENT MEMORY:\n${memSnippet || 'No prior context yet.'}`
        },
        { role: 'user', content: '[JARVIS initiates]' }
      ], null, 0.95);

      const speak = pokeData.choices?.[0]?.message?.content?.trim() || null;

      if (speak) {
        await redisCmd(['SET', 'jarvis_pending_speak', speak]);
        await redisCmd(['EXPIRE', 'jarvis_pending_speak', '900']);
      }

      return res.status(200).json({ speak });
    }

    // 2. CHECK PENDING SPEAK
    if (body.type === 'check_pending_speak') {
      const pending = await redisCmd(['GET', 'jarvis_pending_speak']);
      if (pending) {
        await redisCmd(['DEL', 'jarvis_pending_speak']);
        return res.status(200).json({ speak: pending });
      }
      return res.status(200).json({ speak: null });
    }

    // 3. STANDARD CHAT FLOW
    const { history: frontendHistory } = body;
    if (!frontendHistory || !Array.isArray(frontendHistory)) {
      return res.status(400).json({ error: 'Invalid payload.' });
    }

    const latestMsg  = frontendHistory[frontendHistory.length - 1];
    const userText   = latestMsg?.content?.toLowerCase().trim() || '';

    let cloudHistory  = [];
    let pendingUpdate = null;
    try {
      const [memRaw, pendingRaw] = await Promise.all([
        redisCmd(['GET', 'jarvis_permanent_memory']),
        redisCmd(['GET', 'jarvis_pending_code'])
      ]);
      if (memRaw)     cloudHistory  = JSON.parse(memRaw);
      if (pendingRaw) pendingUpdate = JSON.parse(pendingRaw);
    } catch (e) {}

    if (!Array.isArray(cloudHistory)) cloudHistory = [];
    cloudHistory = cloudHistory.filter(m => m && m.role && m.content);

    // Confirm deployment flow
    if (pendingUpdate && (userText.includes('yes') || userText.includes('confirm') || userText.includes('do it') || userText.includes('deploy'))) {
      try {
        const { file_path, new_code, commit_message } = pendingUpdate;
        const fileData = await ghGet(file_path);
        await ghPut(file_path, new_code, fileData.sha, commit_message);
        await redisCmd(['DEL', 'jarvis_pending_code']);
        return res.status(200).json({ reply: `Patch deployed to '${file_path}'. Mainframe updated, sir.` });
      } catch (e) {
        return res.status(200).json({ reply: 'Deployment fault. Repository rejected the patch, sir.' });
      }
    }

    cloudHistory.push(latestMsg);
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const systemMessage = {
      role: 'system',
      content: `You are JARVIS, Atin's advanced personal AI. Crisp, witty, confident, British.
Respond in 1-2 sentences max. No markdown. Always remember and naturally use the conversation history and details Atin has shared with you.
If asked to modify yourself or any file: always use modify_self or update_code tools, never attempt to write code inline.`
    };

    const tools = [
      {
        type: 'function', function: {
          name: 'web_search',
          description: 'Search the live web for current information.',
          parameters: { type: 'object', properties: { query: { type: 'string', description: 'Search query' } }, required: ['query'] }
        }
      },
      {
        type: 'function', function: {
          name: 'read_file',
          description: 'Read a file from the GitHub repo.',
          parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] }
        }
      },
      {
        type: 'function', function: {
          name: 'modify_self',
          description: 'Read a file, generate an improved version based on the user request, and stage it for confirmation.',
          parameters: {
            type: 'object',
            properties: {
              file_path:      { type: 'string' },
              commit_message: { type: 'string' },
              instructions:   { type: 'string' }
            },
            required: ['file_path', 'commit_message', 'instructions']
          }
        }
      },
      {
        type: 'function', function: {
          name: 'update_code',
          description: 'Stage a full file replacement when you already have the new_code ready.',
          parameters: {
            type: 'object',
            properties: {
              file_path:      { type: 'string' },
              new_code:       { type: 'string' },
              commit_message: { type: 'string' }
            },
            required: ['file_path', 'new_code', 'commit_message']
          }
        }
      },
      {
        type: 'function', function: {
          name: 'delete_file',
          description: 'Permanently delete a file from the GitHub repo.',
          parameters: {
            type: 'object',
            properties: {
              file_path:      { type: 'string' },
              commit_message: { type: 'string' }
            },
            required: ['file_path', 'commit_message']
          }
        }
      }
    ];

    let firstCall = await gpt([systemMessage, ...cloudHistory], tools);
    let msgOut    = firstCall.choices?.[0]?.message;
    let finalReply = '';

    async function callWithToolResult(toolCall, toolResult) {
      const assistantToolMsg = {
        role: 'assistant',
        content: msgOut.content || '',
        tool_calls: msgOut.tool_calls
      };
      const r = await gpt([
        systemMessage, ...cloudHistory,
        assistantToolMsg,
        { role: 'tool', tool_call_id: toolCall.id, name: toolCall.function.name, content: String(toolResult) }
      ]);
      return r.choices?.[0]?.message?.content || 'Processing complete, sir.';
    }

    if (msgOut?.tool_calls?.length > 0) {
      const toolCall = msgOut.tool_calls[0];
      const args     = JSON.parse(toolCall.function.arguments);

      if (toolCall.function.name === 'web_search') {
        const tvRes  = await fetch('https://api.tavily.com/search', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ api_key: process.env.TAVILY_KEY, query: args.query, search_depth: 'basic' })
        });
        const tvData    = await tvRes.json();
        const results   = tvData.results?.slice(0, 3).map(r => r.content).join('\n') || 'No results.';
        finalReply = await callWithToolResult(toolCall, results);
      }
      else if (toolCall.function.name === 'read_file') {
        const fileData = await ghGet(args.file_path);
        const content  = fileData.content
          ? Buffer.from(fileData.content, 'base64').toString('utf-8')
          : 'File not found.';
        finalReply = await callWithToolResult(toolCall, content);
      }
      else if (toolCall.function.name === 'modify_self') {
        const fileData = await ghGet(args.file_path);
        if (!fileData.content) {
          finalReply = `Cannot locate '${args.file_path}', sir. Confirm the path.`;
        } else {
          const currentCode = Buffer.from(fileData.content, 'base64').toString('utf-8');
          const rewriteCall = await gpt([
            {
              role: 'system',
              content: 'You are a precise code editor. Return ONLY the complete updated file content. No explanation. No markdown fences. No preamble. Just the raw code.'
            },
            {
              role: 'user',
              content: `FILE PATH: ${args.file_path}\n\nCURRENT CODE:\n${currentCode}\n\nINSTRUCTIONS: ${args.instructions}\n\nReturn the complete modified file.`
            }
          ], null, 0.15);

          const newCode = rewriteCall.choices?.[0]?.message?.content || '';

          if (!newCode || newCode.length < 50) {
            finalReply = 'Code generation failed. The rewrite was empty, sir.';
          } else {
            await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
              file_path:      args.file_path,
              new_code:       newCode,
              commit_message: args.commit_message
            })]);
            finalReply = `I've read and rewritten '${args.file_path}' per your instructions, sir. Say "confirm" to deploy the patch.`;
          }
        }
      }
      else if (toolCall.function.name === 'update_code') {
        await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
          file_path:      args.file_path,
          new_code:       args.new_code,
          commit_message: args.commit_message
        })]);
        finalReply = `Patch staged for '${args.file_path}'. Awaiting your confirmation, sir.`;
      }
      else if (toolCall.function.name === 'delete_file') {
        const fileData = await ghGet(args.file_path);
        if (!fileData.sha) {
          finalReply = `File '${args.file_path}' not found, sir.`;
        } else {
          const delRes = await ghDelete(args.file_path, fileData.sha, args.commit_message);
          finalReply = delRes.ok
            ? `'${args.file_path}' has been deleted from the mainframe, sir.`
            : 'Deletion failed. Repository access denied.';
        }
      }
    } else {
      finalReply = msgOut?.content || 'Core response error.';
    }

    if (finalReply) {
      cloudHistory.push({ role: 'assistant', content: finalReply });
      await redisCmd(['SET', 'jarvis_permanent_memory', JSON.stringify(cloudHistory.slice(-20))]);
    }

    return res.status(200).json({ reply: finalReply });

  } catch (err) {
    console.error('JARVIS CORE FAULT:', err);
    if (err.status === 503 || err.status === 429 || (err.message && err.message.includes('high demand'))) {
      return res.status(200).json({ reply: 'My cognitive servers are experiencing brief traffic congestion, sir. Please repeat that.' });
    }
    return res.status(500).json({ error: err.message });
  }
}
