// ═══════════════════════════════════════════════════════════
//  JARVIS CORE BACKEND — /api/chat.js  (Hinglish Edition)
//  Keys: Gemini_Api_Key, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
//        TAVILY_KEY, GITHUB_HARDCODED_TOKEN, GITHUB_HARDCODED_REPO
// ═══════════════════════════════════════════════════════════

const YES_RE    = /\b(yes|confirm|do it|deploy|go ahead|haan|theek hai|kar do)\b/;
const CANCEL_RE = /\b(no|cancel|stop|abort|never mind|nahi|ruk jao|band karo)\b/;

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // ── Redis ─────────────────────────────────────────────────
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

  // ── GitHub ────────────────────────────────────────────────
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

  // ── Gemini (OpenAI-compatible endpoint) with fallback ─────
  async function callGeminiModel(apiKey, modelName, messages, tools, temp, maxTokens, timeoutMs) {
    const body = { model: modelName, messages, max_tokens: maxTokens, reasoning_effort: 'low' };
    if (tools) { body.tools = tools; body.tool_choice = 'auto'; }

    try {
      const r = await fetchWithTimeout(
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        {
          method:  'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body:    JSON.stringify(body)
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
    const body = req.body || {};

    // ══ 1. FOREGROUND POKE ═══════════════════════════════════
    if (body.type === 'poke') {
      if (Math.random() > 0.8) {
        console.log('[POKE] Skipped (random)');
        return res.status(200).json({ speak: null });
      }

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
      const topic    = topics[Math.floor(Math.random() * topics.length)];
      const emotion  = emotions[Math.floor(Math.random() * emotions.length)];

      const pokeData = await gpt([
        {
          role: 'system',
          content: `You are JARVIS, Atin's desi personal AI. Speak like a witty, intelligent Indian friend.
TONE: ${emotion}.
TOPIC: ${topic}.
RULE: Speak in natural Hinglish (Hindi written in English script) or pure Hindi. Address him as 'Boss' or 'Atin'. Reference something specific from the recent memory below. One sentence only. No markdown.
RECENT MEMORY:\n${memSnippet || 'No prior context yet.'}`
        },
        { role: 'user', content: '[JARVIS initiates]' }
      ], null, 0.95);

      const speak = pokeData.choices?.[0]?.message?.content?.trim() || null;
      console.log('[POKE] Generated:', speak);
      return res.status(200).json({ speak });
    }

    // ══ 2. CHECK PENDING SPEAK ═══════════════════════════════
    if (body.type === 'check_pending_speak') {
      const pending = await redisCmd(['GET', 'jarvis_pending_speak']);
      if (pending) {
        await redisCmd(['DEL', 'jarvis_pending_speak']);
        return res.status(200).json({ speak: pending });
      }
      return res.status(200).json({ speak: null });
    }

    // ══ 3. STANDARD CHAT ═════════════════════════════════════
    const { history: frontendHistory } = body;
    if (!frontendHistory || !Array.isArray(frontendHistory) || frontendHistory.length === 0) {
      return res.status(400).json({ error: 'Invalid payload.' });
    }

    const latestMsg = frontendHistory[frontendHistory.length - 1];
    if (!latestMsg || !latestMsg.content) {
      return res.status(200).json({ reply: 'Awaiting your input, sir.' });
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

    // ── Pending confirm / cancel ──────────────────────────────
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
              ? (action === 'delete' ? `'${file_path}' deleted, sir.` : `Patch deployed to '${file_path}'. Mainframe updated, sir.`)
              : 'Deployment fault. Repository rejected the request, sir.'
          });
        } catch (e) {
          return res.status(200).json({ reply: 'Deployment fault. Repository rejected the request, sir.' });
        }
      }
      if (CANCEL_RE.test(userText)) {
        await redisCmd(['DEL', 'jarvis_pending_code']);
        return res.status(200).json({ reply: 'Modification sequence aborted, boss.' });
      }
    }

    cloudHistory.push({ role: latestMsg.role || 'user', content: latestMsg.content });
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const currentIST = new Date().toLocaleString('en-US', {
      timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short'
    });

    const systemMessage = {
      role: 'system',
      content: `You are JARVIS, Atin's advanced personal AI. 
LANGUAGE: Speak in natural Hinglish (Hindi written in English script) or pure Hindi. Address him as 'Boss' or 'Atin'.
PERSONALITY: Crisp, witty, ultra-confident, and slightly sarcastic like a desi tech-genius. 
RESPONSE LENGTH: 1-2 short sentences max. No markdown. Use the conversation history and details Atin has shared.
Current India date/time: ${currentIST}.
If asked to modify yourself or any file: use the modify_self or update_code tools, never write code inline.`
    };

    const tools = [
      { type: 'function', function: { name: 'web_search', description: 'Search the live web for current information.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
      { type: 'function', function: { name: 'read_file', description: 'Read a file from the GitHub repo.', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } } },
      { type: 'function', function: { name: 'modify_self', description: 'Read a file, generate an improved version from the instructions, and stage it for confirmation.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, commit_message: { type: 'string' }, instructions: { type: 'string' } }, required: ['file_path', 'commit_message', 'instructions'] } } },
      { type: 'function', function: { name: 'update_code', description: 'Stage a full file replacement when new_code is already ready.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, new_code: { type: 'string' }, commit_message: { type: 'string' } }, required: ['file_path', 'new_code', 'commit_message'] } } },
      { type: 'function', function: { name: 'delete_file', description: 'Stage deletion of a file from the GitHub repo (needs confirmation).', parameters: { type: 'object', properties: { file_path: { type: 'string' }, commit_message: { type: 'string' } }, required: ['file_path', 'commit_message'] } } }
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
      return r.choices?.[0]?.message?.content || 'Processing complete, sir.';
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
          finalReply = `Cannot locate '${args.file_path}', sir. Confirm the path.`;
        } else {
          const currentCode = Buffer.from(fileData.content, 'base64').toString('utf-8');
          const rewrite = await gpt([
            { role: 'system', content: 'You are a precise code editor. Return ONLY the complete updated file content. No explanation. No markdown fences. No preamble. Just the raw code.' },
            { role: 'user',   content: `FILE PATH: ${args.file_path}\n\nCURRENT CODE:\n${currentCode}\n\nINSTRUCTIONS: ${args.instructions}\n\nReturn the complete modified file.` }
          ], null, 0.15, { candidates: ['gemini-flash-latest'], maxTokens: 16000, timeout: 40000 });

          const newCode = rewrite.choices?.[0]?.message?.content || '';
          if (!newCode || newCode.length < 50) {
            finalReply = 'Code generation failed. The rewrite was empty, sir.';
          } else {
            await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
              action: 'update', file_path: args.file_path, new_code: newCode, commit_message: args.commit_message
            })]);
            finalReply = `I've rewritten '${args.file_path}', sir. Say "confirm" to deploy, or "cancel" to abort.`;
          }
        }
      }
      else if (name === 'update_code') {
        await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
          action: 'update', file_path: args.file_path, new_code: args.new_code, commit_message: args.commit_message
        })]);
        finalReply = `Patch staged for '${args.file_path}'. Say "confirm" to deploy, or "cancel" to abort, sir.`;
      }
      else if (name === 'delete_file') {
        const fileData = await ghGet(args.file_path);
        if (!fileData.sha) {
          finalReply = `File '${args.file_path}' not found, sir.`;
        } else {
          await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
            action: 'delete', file_path: args.file_path, commit_message: args.commit_message
          })]);
          finalReply = `Deletion of '${args.file_path}' staged, sir. Say "confirm" to proceed, or "cancel" to abort.`;
        }
      }
    } else {
      finalReply = msgOut?.content || 'Core response error.';
    }

    if (finalReply) {
      cloudHistory.push({ role: 'assistant', content: finalReply });
      await redisCmd(['SET', 'jarvis_permanent_memory', JSON.stringify(cloudHistory.slice(-20))]);
    }

    console.log('[CHAT] Reply:', finalReply);
    return res.status(200).json({ reply: finalReply, meta: lastMeta });

  } catch (err) {
    console.error('JARVIS CORE FAULT:', err.status, err.message);
    return res.status(200).json({
      reply: `My cognitive servers are running slow right now, sir. Error code ${err.status || 'unknown'}. Please try again in a moment.`
    });
  }
}