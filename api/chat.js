// ═══════════════════════════════════════════════════════════
//  JARVIS CORE BACKEND — chat.js (Vercel Serverless)
//  Handles: chat, poke, check_pending_speak, self-modify
// ═══════════════════════════════════════════════════════════

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  // ── Redis helper ──────────────────────────────────────────
  async function redisCmd(cmd) {
    const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
      method:  'POST',
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
      body:    JSON.stringify(cmd)
    });
    return (await r.json()).result;
  }

  // ── GitHub helper ─────────────────────────────────────────
  async function ghGet(path) {
    const r = await fetch(
      `https://api.github.com/repos/${process.env.GITHUB_HARDCODED_REPO}/contents/${path}`,
      { headers: { Authorization: `token ${process.env.GITHUB_HARDCODED_TOKEN}`, 'User-Agent': 'Jarvis-Stark-Core' } }
    );
    return r.json();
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

  // ── OpenAI helper ─────────────────────────────────────────
  async function gpt(messages, tools = null, temp = 0.4) {
    const body = { model: 'gpt-4o-mini', messages, temperature: temp, max_tokens: 1000 };
    if (tools) { body.tools = tools; body.tool_choice = 'auto'; }
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method:  'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body:    JSON.stringify(body)
    });
    return (await r.json());
  }

  try {
    const body = req.body || {};

    // ══════════════════════════════════════════════════════════
    //  1. POKE — JARVIS initiates proactively
    // ══════════════════════════════════════════════════════════
    if (body.type === 'poke') {
      if (Math.random() > 0.55) return res.status(200).json({ speak: null }); // 45% fire rate

      let memory = [];
      try {
        const raw = await redisCmd(['GET', 'jarvis_permanent_memory']);
        if (raw) memory = JSON.parse(raw);
      } catch (e) {}

      // Build a readable memory snippet for context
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
          content: `You are JARVIS, Atin's personal AI. You are initiating contact unprompted.
TONE: ${emotion}.
TOPIC: ${topic}.
RULE: Reference something specific from the recent memory below. One sentence only. British. No markdown.
RECENT MEMORY:\n${memSnippet || 'No prior context yet.'}`
        },
        { role: 'user', content: '[JARVIS initiates]' }
      ], null, 0.95);

      const speak = pokeData.choices?.[0]?.message?.content || null;

      // Save the poke as a pending speak so visibility handler can pick it up
      if (speak) {
        await redisCmd(['SET', 'jarvis_pending_speak', speak]);
        await redisCmd(['EXPIRE', 'jarvis_pending_speak', '900']); // expires in 15 min
      }

      return res.status(200).json({ speak });
    }

    // ══════════════════════════════════════════════════════════
    //  2. CHECK PENDING SPEAK — called on app foreground restore
    // ══════════════════════════════════════════════════════════
    if (body.type === 'check_pending_speak') {
      const pending = await redisCmd(['GET', 'jarvis_pending_speak']);
      if (pending) {
        await redisCmd(['DEL', 'jarvis_pending_speak']);
        return res.status(200).json({ speak: pending });
      }
      return res.status(200).json({ speak: null });
    }

    // ══════════════════════════════════════════════════════════
    //  3. STANDARD CHAT FLOW
    // ══════════════════════════════════════════════════════════
    const { history: frontendHistory } = body;
    if (!frontendHistory || !Array.isArray(frontendHistory)) {
      return res.status(400).json({ error: 'Invalid payload.' });
    }

    const latestMsg  = frontendHistory[frontendHistory.length - 1];
    const userText   = latestMsg?.content?.toLowerCase().trim() || '';

    // Load cloud memory + pending update in parallel
    let cloudHistory   = [];
    let pendingUpdate  = null;
    try {
      const [memRaw, pendingRaw] = await Promise.all([
        redisCmd(['GET', 'jarvis_permanent_memory']),
        redisCmd(['GET', 'jarvis_pending_code'])
      ]);
      if (memRaw)     cloudHistory  = JSON.parse(memRaw);
      if (pendingRaw) pendingUpdate = JSON.parse(pendingRaw);
    } catch (e) {}

    if (!Array.isArray(cloudHistory)) cloudHistory = [];

    // ── Pending code confirm flow ──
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

    // Push latest user message to cloud history
    cloudHistory.push(latestMsg);
    if (cloudHistory.length > 20) cloudHistory = cloudHistory.slice(-20);

    const systemMessage = {
      role: 'system',
      content: `You are JARVIS, Atin's advanced personal AI. Crisp, witty, confident, British.
Respond in 1-2 sentences max. No markdown. Use long-term memory context provided.
If asked to modify yourself or any file: always use modify_self or update_code tools, never attempt to write code inline.`
    };

    // ── Tool definitions ──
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
          // ★ THE BIG FIX: atomic read → rewrite in one tool call
          name: 'modify_self',
          description: 'Read a file, generate an improved version based on the user request, and stage it for confirmation. Use this for ANY request to update, fix, or improve code files.',
          parameters: {
            type: 'object',
            properties: {
              file_path:      { type: 'string', description: 'Path of the file to modify, e.g. pages/api/chat.js' },
              commit_message: { type: 'string', description: 'Git commit message describing the change' },
              instructions:   { type: 'string', description: 'Precise description of what changes to make to the file' }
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
              new_code:       { type: 'string', description: 'Complete new file content' },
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

    // ── First GPT call ──
    let firstCall = await gpt([systemMessage, ...cloudHistory], tools);
    let msgOut    = firstCall.choices?.[0]?.message;
    let finalReply = '';

    // Re-call GPT with tool result
    async function callWithToolResult(toolCall, toolResult) {
      const r = await gpt([
        systemMessage, ...cloudHistory,
        msgOut,
        { role: 'tool', tool_call_id: toolCall.id, name: toolCall.function.name, content: String(toolResult) }
      ]);
      return r.choices?.[0]?.message?.content || 'Processing complete, sir.';
    }

    if (msgOut?.tool_calls?.length > 0) {
      const toolCall = msgOut.tool_calls[0];
      const args     = JSON.parse(toolCall.function.arguments);

      // ── web_search ──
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

      // ── read_file ──
      else if (toolCall.function.name === 'read_file') {
        const fileData = await ghGet(args.file_path);
        const content  = fileData.content
          ? Buffer.from(fileData.content, 'base64').toString('utf-8')
          : 'File not found.';
        finalReply = await callWithToolResult(toolCall, content);
      }

      // ── modify_self (THE BIG FIX) ──
      else if (toolCall.function.name === 'modify_self') {
        // Step 1: Read current file
        const fileData = await ghGet(args.file_path);
        if (!fileData.content) {
          finalReply = `Cannot locate '${args.file_path}', sir. Confirm the path.`;
        } else {
          const currentCode = Buffer.from(fileData.content, 'base64').toString('utf-8');

          // Step 2: GPT rewrites the file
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
            // Step 3: Stage as pending (user still confirms)
            await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
              file_path:      args.file_path,
              new_code:       newCode,
              commit_message: args.commit_message
            })]);
            finalReply = `I've read and rewritten '${args.file_path}' per your instructions, sir. Say "confirm" to deploy the patch.`;
          }
        }
      }

      // ── update_code (direct, when GPT already has new_code) ──
      else if (toolCall.function.name === 'update_code') {
        await redisCmd(['SET', 'jarvis_pending_code', JSON.stringify({
          file_path:      args.file_path,
          new_code:       args.new_code,
          commit_message: args.commit_message
        })]);
        finalReply = `Patch staged for '${args.file_path}'. Awaiting your confirmation, sir.`;
      }

      // ── delete_file ──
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

    // ── Save memory ──
    if (finalReply) {
      cloudHistory.push({ role: 'assistant', content: finalReply });
      await redisCmd(['SET', 'jarvis_permanent_memory', JSON.stringify(cloudHistory.slice(-20))]);
    }

    return res.status(200).json({ reply: finalReply });

  } catch (err) {
    console.error('JARVIS CORE FAULT:', err);
    return res.status(200).json({ reply: 'Critical fault in Stark cognitive core, boss.' });
  }
}
