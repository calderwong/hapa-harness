#!/usr/bin/env python3
"""Loopback MLX model host for Hapa Harness game participants (docs/GAME_PARTICIPANT_MODELS.md).

One process serves one local MLX model with the small OpenAI-compatible surface the Harness
participant-game operations use: POST /v1/chat/completions (non-streaming) and GET /v1/models.

    <lab-python> -I -B scripts/mlx-game-host.py --id qwen4-35b-a3b-4bit --model-dir DIR --family qwen --port 18051
    <lab-python> -I -B scripts/mlx-game-host.py --id inkling-2-mini-4bit --model-dir DIR --family inkling \
        --mlx-lm-src LAB/mlx-lm-<rev> --min-max-tokens 1024 --port 18053

Boundaries
- Binds 127.0.0.1 only; refuses requests carrying an Origin header or a foreign Host.
- One generation at a time (behind a lock); /health and /v1/models answer at once even while a
  generation runs, so a busy model is not mistaken for a stopped one. A request that would exceed
  the context limit is refused. No streaming, tools, images, logprobs or n>1.
- Loads the model once from a local directory (HF_HUB_OFFLINE): it never downloads anything.
- Greedy decoding (temperature 0) with thinking off: Qwen-family templates get enable_thinking=False;
  Inkling gets reasoning_effort="none" and its turn opens in the visible text segment (effort 0 alone
  still thinks at length); only visible message segments are returned.
- Structured replies: a json_schema response_format is honoured three ways. The instruction carries a
  key-by-key outline and the schema; decoding is constrained to the schema (mlx_json_constraint.py:
  greedy, the most likely token that keeps the reply a valid prefix); and the first complete JSON
  object is returned. --no-constrain-json turns the constraint off. The Harness still validates every reply strictly and
  never repairs or retries; an invalid reply becomes invalid_output and the game plays its stored
  heuristic fallback. The reply reports `hapa_json` = constrained|parsed|unparsed so this is visible.
"""
import argparse, json, os, re, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ap = argparse.ArgumentParser()
ap.add_argument('--id', required=True, help='model id clients must send')
ap.add_argument('--model-dir', required=True, help='local MLX model directory (never downloaded)')
ap.add_argument('--family', choices=['qwen', 'inkling'], required=True)
ap.add_argument('--port', type=int, required=True)
ap.add_argument('--mlx-lm-src', default=None, help='directory whose mlx_lm package to use (Inkling needs the PR build)')
ap.add_argument('--context', type=int, default=32768, help='prompt plus output token guard (reviews carry up to 24 KB of evidence)')
ap.add_argument('--max-tokens', type=int, default=4096, help='hard cap on generated tokens (reviews ask for up to 4,000; decisions ask for 300-700)')
ap.add_argument('--no-constrain-json', action='store_true', help='turn off schema-constrained decoding (replies are then honoured by instruction only)')
ap.add_argument('--min-max-tokens', type=int, default=0, help='raise small client budgets to this (Inkling reasons before visible text)')
args = ap.parse_args()

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', TOKENIZERS_PARALLELISM='false', HF_HUB_DISABLE_TELEMETRY='1')
if args.mlx_lm_src:
    sys.path.insert(0, args.mlx_lm_src)
import mlx.core as mx  # noqa: E402
import mlx_lm  # noqa: E402
from mlx_lm import stream_generate  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script's own folder off the path
from mlx_json_constraint import JsonConstraint, Unsupported  # noqa: E402

mx.set_cache_limit(2 * 1024 ** 3)
t0 = time.time()
MODEL, TOK = mlx_lm.load(os.path.realpath(args.model_dir), tokenizer_config={'trust_remote_code': False})
mx.synchronize()
LOAD_S = round(time.time() - t0, 2)
LOCK = threading.Lock()


def outline(schema):
    """A filled-in example shape of a JSON Schema: the keys a reply must use, each value a short placeholder.
    Models copy a concrete shape far more reliably than they read schema keywords (Dec 5: Inkling echoed
    `type`/`required` when given only the schema)."""
    t = schema.get('type')
    if t == 'object':
        return {k: outline(v) for k, v in (schema.get('properties') or {}).items()}
    if t == 'array':
        return [outline(schema.get('items') or {})] if (schema.get('maxItems') is None or schema.get('maxItems') > 0) else []
    if 'enum' in schema:
        return ' | '.join(str(e) for e in schema['enum'])
    if t == 'string':
        return f"<text, at most {schema['maxLength']} characters>" if schema.get('maxLength') else '<text>'
    if t in ('integer', 'number'):
        return 0
    if t == 'boolean':
        return False
    return None


def visible(raw):
    if args.family == 'inkling':
        parts = re.findall(r'<\|message_model\|>([^<]*?)<\|content_(text|invoke_tool_json)\|>((?:(?!<\|).)*)', raw, re.S)
        return ''.join(v for _n, k, v in parts if k == 'text')
    raw = re.sub(r'<think>.*?</think>', '', raw, flags=re.S)
    return raw.replace('<|im_end|>', '').replace('<|endoftext|>', '').strip()


def first_json_object(text):
    """The first complete top-level JSON object in the text (code fences and prose ignored)."""
    s = text.strip()
    s = re.sub(r'^```(?:json)?\s*|\s*```$', '', s)
    start = s.find('{')
    while start >= 0:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(s)):
            c = s[i]
            if in_str:
                if esc: esc = False
                elif c == '\\': esc = True
                elif c == '"': in_str = False
            elif c == '"': in_str = True
            elif c == '{': depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    cand = s[start:i + 1]
                    try:
                        json.loads(cand)
                        return cand
                    except ValueError:
                        break
        start = s.find('{', start + 1)
    return None


def complete(body):
    msgs = body.get('messages')
    if body.get('model') != args.id or body.get('stream') or body.get('n', 1) != 1 or not isinstance(msgs, list) or not msgs:
        raise ValueError('unsupported request')
    if any(body.get(k) for k in ('tools', 'functions', 'logprobs')):
        raise ValueError('tools and logprobs are not offered')
    messages = [{'role': m['role'], 'content': m['content']} for m in msgs if m.get('role') in ('system', 'user', 'assistant') and isinstance(m.get('content'), str)]
    schema = None
    rf = body.get('response_format')
    if rf:
        if rf.get('type') != 'json_schema' or not isinstance(rf.get('json_schema', {}).get('schema'), dict):
            raise ValueError('only json_schema response formats are supported')
        schema = rf['json_schema']['schema']
        rule = ('\n\nReply with exactly one JSON object and nothing else (no prose, no code fence, no schema keywords). '
                'Use exactly these keys, filled with your own values:\n' + json.dumps(outline(schema), separators=(',', ':')) +
                '\nKeep this nesting: a value shown as a list stays a JSON array of objects, even with one item; never move its fields to the top level.' +
                '\nThe full JSON Schema it must satisfy, including enums, required fields and lengths:\n' + json.dumps(schema, separators=(',', ':')))
        if messages[0]['role'] == 'system': messages[0] = {'role': 'system', 'content': messages[0]['content'] + rule}
        else: messages.insert(0, {'role': 'system', 'content': rule.strip()})
    opts = {'reasoning_effort': 'none'} if args.family == 'inkling' else {'enable_thinking': False}
    ids = TOK.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, **opts)
    ids = list(ids['input_ids'] if hasattr(ids, 'keys') else ids)
    if args.family == 'inkling':
        # Effort "none" (0.0) still lets Inkling open a long content_thinking segment (Dec 5: >1,500 tokens
        # before any answer on a game move). Thinking off means its turn starts in the visible text segment,
        # as Qwen's enable_thinking=False starts after an empty think block.
        ids += list(TOK.encode('<|message_model|><|content_text|>', add_special_tokens=False))
        prefix = '<|message_model|><|content_text|>'
    else:
        prefix = ''
    cap = min(args.max_tokens, max(int(body.get('max_tokens') or 512), args.min_max_tokens))
    if len(ids) + cap > args.context:
        raise ValueError(f'prompt of {len(ids)} tokens plus {cap} output tokens exceeds the {args.context}-token context')
    procs, constrained = [], False
    if schema is not None and not args.no_constrain_json:
        try:
            soft = TOK.encode('<|end_message|>', add_special_tokens=False) if args.family == 'inkling' else []
            procs, constrained = [JsonConstraint(schema, len(ids), TOK, TOK.eos_token_ids, soft if len(soft) == 1 else [])], True
        except Unsupported as e:
            sys.stderr.write(f'[mlx-host {args.id}] schema not constrainable ({e}); instruction only\n')
    started, toks, last = time.time(), [], None
    for r in stream_generate(MODEL, TOK, ids, max_tokens=cap, prefill_step_size=4096, logits_processors=procs or None):
        toks.append(int(r.token)); last = r
    mx.synchronize()
    raw = prefix + TOK.decode(toks, skip_special_tokens=False)
    text = visible(raw)
    hapa_json = None
    if schema is not None:
        obj = first_json_object(text)
        hapa_json = ('constrained' if constrained else 'parsed') if obj else 'unparsed'
        text = obj if obj else text
    finish = 'length' if last is not None and last.finish_reason == 'length' else 'stop'
    return {'id': 'chatcmpl-' + uuid.uuid4().hex, 'object': 'chat.completion', 'created': int(time.time()), 'model': args.id,
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': text}, 'finish_reason': finish}],
            'usage': {'prompt_tokens': len(ids), 'completion_tokens': len(toks), 'total_tokens': len(ids) + len(toks)},
            'hapa_json': hapa_json, 'hapa_timing': {'seconds': round(time.time() - started, 3), 'decode_tps': round(last.generation_tps, 1) if last else None}}


class Handler(BaseHTTPRequestHandler):
    server_version = 'hapa-mlx-game-host/1'

    def log_message(self, fmt, *a):
        sys.stderr.write('[mlx-host %s] %s\n' % (args.id, fmt % a))

    def ok_origin(self):
        return 'Origin' not in self.headers and self.headers.get('Host') in (f'127.0.0.1:{args.port}', f'localhost:{args.port}')

    def reply(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        if not self.ok_origin(): return self.reply(403, {'error': {'message': 'forbidden'}})
        if self.path == '/v1/models': return self.reply(200, {'object': 'list', 'data': [{'id': args.id, 'object': 'model', 'owned_by': 'local-mlx'}]})
        if self.path == '/health': return self.reply(200, {'ok': True, 'model': args.id, 'family': args.family, 'load_s': LOAD_S, 'busy': LOCK.locked()})
        return self.reply(404, {'error': {'message': 'not found'}})

    def do_POST(self):
        if not self.ok_origin(): return self.reply(403, {'error': {'message': 'forbidden'}})
        if self.path != '/v1/chat/completions': return self.reply(404, {'error': {'message': 'not found'}})
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > 256 * 1024: return self.reply(413, {'error': {'message': 'request too large'}})
        try:
            body = json.loads(self.rfile.read(n))
        except ValueError:
            return self.reply(400, {'error': {'message': 'invalid JSON'}})
        with LOCK:
            try:
                return self.reply(200, complete(body))
            except ValueError as e:
                sys.stderr.write(f'[mlx-host {args.id}] refused: {e}\n')
                return self.reply(400, {'error': {'message': str(e)}})
            except Exception as e:  # noqa: BLE001 - report, never crash the host
                return self.reply(500, {'error': {'message': f'generation failed: {type(e).__name__}'}})


sys.stderr.write(f'[mlx-host {args.id}] loaded in {LOAD_S}s; listening on http://127.0.0.1:{args.port}/v1\n')
sys.stderr.flush()
server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
server.daemon_threads = True
server.serve_forever()
