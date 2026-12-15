/* Reading a Messages API reply that should hold one JSON object, shared by
 * analyze-space and scan-space so the two cannot drift on what a refusal or a
 * cut-off answer means. Pure: no Deno, no fetch, tested under Node.
 *
 * Order matters. A refusal is an HTTP 200 whose text may hold no JSON, and a
 * cut-off answer may hold a `}` from an inner object, so both are named from
 * stop_reason before the text is searched. Reading either as "no JSON" or
 * "unparseable JSON" hid the real cause in the logs and, for a cut-off plan,
 * sent the retry a correction that did not match what went wrong.
 */

/**
 * @typedef {{ ok: true, text: string, json: unknown }
 *   | { ok: false, error: 'refused'|'truncated'|'no_json_in_response'|'unparseable_json', text: string, detail: string }} ModelReply
 */

/**
 * @param {{ content?: { type: string, text?: string }[], stop_reason?: string } | null | undefined} data
 * @returns {ModelReply}
 */
export function readModelReply(data) {
  const text = ((data && data.content) || [])
    .filter((b) => b && b.type === 'text')
    .map((b) => b.text || '').join('').trim();
  const stop = data && data.stop_reason;
  if (stop === 'refusal') return { ok: false, error: 'refused', text, detail: 'model declined the request' };
  if (stop === 'max_tokens') return { ok: false, error: 'truncated', text, detail: `answer cut off after ${text.length} characters` };
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) return { ok: false, error: 'no_json_in_response', text, detail: text.slice(0, 200) };
  try {
    return { ok: true, text, json: JSON.parse(text.slice(a, b + 1)) };
  } catch {
    return { ok: false, error: 'unparseable_json', text, detail: text.slice(-200) };
  }
}

/* The follow-up turns for a retry after an unreadable answer. The assistant
   turn is what the model actually said (so it can see its own mistake), and
   the user turn names the actual problem: a cut-off answer needs a shorter
   one, not a lecture about JSON syntax it did not get wrong. */
/**
 * @param {'truncated'|'no_json_in_response'|'unparseable_json'|string} error
 * @param {string} text the model's own reply
 * @returns {{ role: 'assistant'|'user', content: string }[]}
 */
export function retryTurns(error, text) {
  const said = (text || '').trim() || '(empty response)';
  if (error === 'truncated') {
    return [
      { role: 'assistant', content: said },
      {
        role: 'user',
        content: 'Your answer was cut off before the JSON object ended. Return the whole JSON object again from the start, shorter: keep every required field, use fewer words in why, steps and notes, and list each item once. Return ONLY the JSON object, with no markdown fences and no other text.',
      },
    ];
  }
  return [
    { role: 'assistant', content: said },
    { role: 'user', content: 'That was not a single valid JSON object. Return ONLY the JSON object described above, with no markdown fences and no other text.' },
  ];
}
