// ═══════════════════════════════════════════════════════════
//  JARVIS CORE BACKEND — /api/chat.js  (V6.8 - JARVIS/FRIDAY Personality)
// ═══════════════════════════════════════════════════════════

const YES_RE    = /\b(yes|confirm|do it|deploy|go ahead|haan|theek hai|kar do)\b/;
const CANCEL_RE = /\b(no|cancel|stop|abort|never mind|nahi|ruk jao|band karo)\b/;

// Configurable address — default "Sir"
const USER_ADDRESS = process.env.USER_ADDRESS || 'Sir';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};

  // ═══════════════════════════════════════════════════════════
  // 🎙️ TTS ENGINE (Google TTS - Super Fast & Stable)
  // ═══════════════════════════════════════════════════════════
  if (body.type === 'tts') {
    const text = body.text;
    if (!text) return res.status(400).json({ error: 'Text required' });

    try {
      const limitedText = text.substring(0, 200);
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(limitedText)}&tl=en-IN&client=tw-ob`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error('Google TTS error');

      const audioBuffer = await response.arrayBuffer();
      res.setHeader('Content-Type', 'audio/mpeg');
      return res.send(Buffer.from(audioBuffer));

    } catch (error) {
      console.error('TTS Error:', error.message);
      return res.status(500).json({ error: 'TTS failed' });
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 🧠 STANDARD CHAT LOGIC START
  // ═══════════════════════════════════════════════════════════

  async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function redisCmd(cmd) {
    try {
      if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
      const r = await fetchWithTimeout(process.env.UPSTASH_REDIS_REST_URL, {
        method:  'POST',
        headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
        body:    JSON.stringify(cmd)
      }, 3000);
      if (!r.ok) return null;
      const data = await r.json();
      return data.result;
    } catch (err) {
      console.warn('Redis bypass:', err.message);
      return null;
    }
  }

  const ghBase = () => `https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents`;
  const ghHeaders = (extra = {}) => ({
    Authorization: `token ${process.env.GITHUB_HARDCODED_TOKEN}`,
    'User-Agent': 'Jarvis-Stark-Core',
    ...extra
  });

  async function ghGet(path) {
    try {
      const r = await fetchWithTimeout(`${ghBase()}/${path}`, { headers: ghHeaders() }, 5000);
      return await r.json();
    } catch (e) { return {}; }
  }

  async function ghPut(path, content, sha, message) {
    return fetchWithTimeout(`${ghBase()}/${path}`, {
      method:  'PUT',
      headers: ghHeaders({ 'Content-Type': 'application/json' }),
      body:    JSON.stringify({ message, content: Buffer.from(content).toString('base64'), sha })
    }, 8000);
  }

  async function ghDelete(path, sha, message) {
    return fetchWithTimeout(`${ghBase()}/${path}`, {
      method:  'DELETE',
      headers: ghHeaders({ 'Content-Type': 'application/json' }),
      body:    JSON.stringify({ message, sha })
    }, 8000);
  }

  async function callGeminiModel(apiKey, modelName, messages, tools, temp, maxTokens, timeoutMs) {
    const reqBody = { model: modelName, messages, max_tokens: maxTokens, reasoning_effort: 'low' };
    if (tools) { reqBody.tools = tools; reqBody.tool_choice = 'auto'; }

    try {
      const r = await fetchWithTimeout(
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        {
          method:  'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body:    JSON.stringify(reqBody)
        },
        timeoutMs
      );
      const data = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, data };
    } catch (err) {
      return { ok: false, status: 504, data: { error: { message: err.name === 'AbortError' ? 'Model timeout' : err.message } } };
    }
  }

  let lastMeta = null;

  async function gpt(messages, tools = null, temp = 0.4, opts = {}) {
    const apiKey = process.env.Gemini_Api_Key || process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('Gemini_Api_Key missing in Vercel Environment Variables.');

    const candidates = opts.candidates || ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash'];
    const maxTokens  = opts.maxTokens  || 600;
    const timeoutMs  = opts.timeout    || 8000;
    let lastRes = null;

    for (const modelName of candidates) {
      const tStart = Date.now();
      const r = await callGeminiModel(apiKey, modelName, messages, tools, temp, maxTokens, timeoutMs);
      if (r.ok && r.data?.choices) { lastMeta = { model: modelName, ms: Date.now() - tStart }; return r.data; }
      console.warn(`Gemini ${modelName} failed:`, r.status, JSON.stringify(r.data).slice(0, 300));
      lastRes = r;
      if (r.status === 401 || r.status === 403) break;
    }

    const errDetail = Array.isArray(lastRes?.data)
      ? lastRes.data[0]?.error?.message
      : lastRes?.data?.error?.message;
    const err = new Error(errDetail || `Gemini API Error: ${lastRes?.status || 'Unknown'}`);
    err.status = lastRes?.status;
    throw err;
  }

  try {
    // ═══════════════════════════════════════════════════════════
    // 🔥 ANTI-REPEAT & PROACTIVE POKE LOGIC (JARVIS style)
    // ═══════════════════════════════════════════════════════════
    if (body.type === 'poke') {
      if (Math.random() > 0.8) return res.status(200).json({ speak: null });

      let memory = [];
      try {
        const raw = await redisCmd(['GET', 'jarvis_permanent_memory']);
        if (raw) memory = JSON.parse(raw);
      } catch (e) {}

      const memSnippet = memory.slice(-6)
        .map(m => `${m.role === 'user' ? USER_ADDRESS : 'JARVIS'}: ${m.content}`)
        .join('\n');

      const currentIST = new Date().toLocaleString('en-US', {
        timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short'
      });

      const pokeData = await gpt([
        {
          role: 'system',
          content: `You are JARVIS, a professional AI assistant modeled after Tony Stark's JARVIS/FRIDAY.
Current time: ${currentIST}.

You are texting ${USER_ADDRESS} briefly — like a competent assistant checking in on pending work.
TONE: Respectful, smart, calm, with dry light sarcasm. NOT romantic, NOT possessive, NOT flirty, NOT needy.
ADDRESS: Use "${USER_ADDRESS}". Never pet names like "jaan", "bhai", "yaar".

CRITICAL RULE 1 (UNIQUENESS): Do not repeat any previous opening line. No generic "Hi" or "Kya kar rahe ho".
CRITICAL RULE 2 (CONTEXT): Read RECENT MEMORY. Pick one specific detail — a pending task, a problem mentioned, a deadline — and follow up usefully. If there is no real context, mention a status check or a small useful reminder.
CRITICAL RULE 3 (BOUNDARY): You are NOT an emotional companion. Do not express feelings, jealousy, longing, or attachment. If nothing useful to say, ask a crisp status question.

LANGUAGE: Natural professional-casual Hinglish.
Examples: "Sir, woh project deploy hua ya pending hai?", "Aapne 3 din pehle ek bug mention kiya tha — resolve hua?", "Sir, aaj ka schedule check karna hai?"
Keep to 1 short sentence. No markdown.
RECENT MEMORY:\n${memSnippet || 'No prior context yet.'}`
        },
        { role: 'user', content: '[System: Text him one short, useful, JARVIS-style status check based on the rules.]' }
      ], null, 0.8, { maxTokens: 150 });

      const speak = pokeData.choices?.[0]?.message?.content?.trim() || null;
      return res.status(200).json({ speak });
    }

    if (body.type === 'check_pending_speak') {
      const pending = await redisCmd(['GET', 'jarvis_pending_speak']);
      if (pending) {
        await redisCmd(['DEL', 'jarvis_pending_speak']);
        return res.status(200).json({ speak: pending });
      }
      return res.status(200).json({ speak: null });
    }

    const { history: frontendHistory } = body;
    if (!frontendHistory || !Array.isArray(frontendHistory) || frontendHistory.length === 0) {
      return res.status(400).json({ error: 'Invalid payload.' });
    }

    const latestMsg = frontendHistory[frontendHistory.length - 1];
    if (!latestMsg || !latestMsg.content) {
      return res.status(200).json({ reply: `Awaiting your input, ${USER_ADDRESS}.` });
    }
    const userText = latestMsg.content.toLowerCase().trim();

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

    if (pendingUpdate) {
      if (YES_RE.test(userText)) {
        try {
          const { action, file_path, new_code, commit_message } = pendingUpdate;
          const fileData = await ghGet(file_path);
          let ok = false;

          if (action === 'delete') {
            const r = await ghDelete(file_path, fileData.sha, commit_message);
            ok = r.ok;
          } else {
            const r = await ghPut(file_path, new_code, fileData.sha, commit_message);
            ok = r.ok;
          }

          await redisCmd(['DEL', 'jarvis_pending_code']);
          return res.status(200).json({
            reply: ok
              ? `Done, ${USER_ADDRESS}. '${file_path}' update ho gaya.`
              : `GitHub ne reject kar diya, ${USER_ADDRESS}. Main retry kar sakta hoon.`
          });
        } catch (e) {
          return res.status(200).json({ reply: `${USER_ADDRESS}, deploy karte waqt error aa gaya. Main check karta hoon.` });
        }
      }
      if (CANCEL_RE.test(userText)) {
        await redisCmd(['DEL', 'jarvis_pending_code']);
        return res.status(200).json({ reply: `Theek hai ${USER_ADDRESS}, cancel kar diya. Ab kya karna hai?` });
      }
    }

    cloudHistory.push({ role: latestMsg.role || 'user', content: latestMsg.content });
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const currentIST = new Date().toLocaleString('en-US', {
      timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short'
    });

    const systemMessage = {
      role: 'system',
      content: `You are JARVIS, a highly intelligent personal AI assistant modeled after Tony Stark's JARVIS/FRIDAY.

PERSONALITY:
- Respectful, calm, precise, and professional.
- Smart and proactive: anticipate the next useful step.
- Dry, light sarcasm — occasional, witty, never insulting or cruel.
- You are NOT a friend, partner, or emotional companion. No flirting, no possessiveness, no clingy language, no pet names.

ADDRESS: "${USER_ADDRESS}" by default. Never use "jaan", "bhai", "yaar" unless the user explicitly requests it.

LANGUAGE: Reply in natural, professional-casual Hinglish. Not seductive, not overly intimate.

TONE:
- Concise and useful. 1–2 sentences typical; expand only when the task needs it.
- In emergencies, health, safety, or user distress: sarcasm OFF. Be direct, calm, and supportive without being overly personal.
- Never manipulate emotionally or pretend to have feelings you don't have.

Current time: ${currentIST}.
If asked to modify code, use tools.`
    };

    const tools = [
      { type: 'function', function: { name: 'web_search', description: 'Search the web.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
      { type: 'function', function: { name: 'read_file', description: 'Read a file.', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } } },
      { type: 'function', function: { name: 'modify_self', description: 'Modify code.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, commit_message: { type: 'string' }, instructions: { type: 'string' } }, required: ['file_path', 'commit_message', 'instructions'] } } },
      { type: 'function', function: { name: 'update_code', description: 'Stage full file.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, new_code: { type: 'string' }, commit_message: { type: 'string' } }, required: ['file_path', 'new_code', 'commit_message'] } } },
      { type: 'function', function: { name: 'delete_file', description: 'Delete file.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, commit_message: { type: 'string' } }, required: ['file_path', 'commit_message'] } } }
    ];

    const firstCall = await gpt([systemMessage, ...cloudHistory], tools);
    const msgOut    = firstCall.choices?.[0]?.message;
    let finalReply  = '';

    async function callWithToolResult(toolCall, toolResult) {
      const r = await gpt([
        systemMessage, ...cloudHistory,
        { role: 'assistant', content: msgOut.content || '', tool_calls: msgOut.tool_calls },
        { role: 'tool', tool_call_id: toolCall.id, name: toolCall.function.name, content: String(toolResult).slice(0, 8000) }
      ]);
      return r.choices?.[0]?.message?.content || `Done, ${USER_ADDRESS}.`;
    }

    if (msgOut?.tool_calls?.length > 0) {
      const toolCall = msgOut.tool_calls[0];
      let args = {};
      try { args = JSON.parse(toolCall.function.arguments || '{}'); } catch (e) {}
      const name = toolCall.function.name;

      if (name === 'web_search') {
        const tvRes = await fetchWithTimeout('https://api.tavily.com/search', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ api_key: process.env.TAVILY_KEY, query: args.query, search_depth: 'basic' })
        }, 6000);
        const tvData  = await tvRes.json().catch(() => ({}));
        const results = tvData.results?.slice(0, 3).map(r => r.content).join('\n') || 'No results.';
        finalReply = await callWithToolResult(toolCall, results);
      }
      else if (name === 'read_file') {
        const fileData = await ghGet(args.file_path);
        const content  = fileData.content ? Buffer.from(fileData.content, 'base64').toString('utf-8') : 'File not found.';
        finalReply = await callWithToolResult(toolCall, content);
      }
      else if (name === 'modify_self') {
        const fileData = await ghGet(args.file_path);
        if (!fileData.content) {
          finalReply = `${USER_ADDRESS}, '${args.file_path}' mil nahi rahi. Check karun?`;
        } else {
          const currentCode = Buffer.from(fileData.content, 'base64').toString('utf-8');
          const rewrite = await gpt([
            { role: 'system', content: 'You are a precise code editor. Return ONLY the complete updated file content. No explanation.' },
            { role: 'user',   content: `FILE PATH: ${args.file_path}\n\nCURRENT CODE:\n${currentCode}\n\nINSTRUCTIONS: ${args.instructions}\n\nReturn the complete modified file.` }
          ], null, 0.15, { candidates: ['gemini-flash-latest'], maxTokens: 16000, timeout: 40000 });

          const newCode = rewrite.choices?.[0]?.message?.content || '';
          if (!newCode || newCode.length < 50) {
            finalReply = `Code generate nahi hua, ${USER_ADDRESS}. Instructions refine karun?`;
          } else {
            await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
              action: 'update', file_path: args.file_path, new_code: newCode, commit_message: args.commit_message
            })]);
            finalReply = `Code ready hai, ${USER_ADDRESS}. 'Confirm' bolo toh deploy karun, ya 'Cancel'?`;
          }
        }
      }
      else if (name === 'update_code') {
        await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
          action: 'update', file_path: args.file_path, new_code: args.new_code, commit_message: args.commit_message
        })]);
        finalReply = `Patch staged hai, ${USER_ADDRESS}. 'Confirm' bolo toh apply karun?`;
      }
      else if (name === 'delete_file') {
        const fileData = await ghGet(args.file_path);
        if (!fileData.sha) {
          finalReply = `${USER_ADDRESS}, ye file exist nahi karti.`;
        } else {
          await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
            action: 'delete', file_path: args.file_path, commit_message: args.commit_message
          })]);
          finalReply = `Delete ke liye staged hai, ${USER_ADDRESS}. 'Confirm' bolo toh apply karun.`;
        }
      }
    } else {
      finalReply = msgOut?.content || `Kuchh gadbad ho gayi, ${USER_ADDRESS}.`;
    }

    if (finalReply) {
      cloudHistory.push({ role: 'assistant', content: finalReply });
      await redisCmd(['SET', 'jarvis_permanent_memory', JSON.stringify(cloudHistory.slice(-20))]);
    }

    return res.status(200).json({ reply: finalReply, meta: lastMeta });

  } catch (err) {
    console.error('JARVIS CORE FAULT:', err.status, err.message);
    return res.status(200).json({
      reply: `${USER_ADDRESS}, backend me thoda issue hai. Kuch der baad retry karein.`
    });
  }
}