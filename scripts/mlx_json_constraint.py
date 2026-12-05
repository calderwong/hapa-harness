"""Schema-constrained greedy decoding for the MLX game host (docs/GAME_PARTICIPANT_MODELS.md).

Kept separate from the host so it can be tested without a model: scripts/test-mlx-json-constraint.py.
"""
try:
    import mlx.core as mx
except ImportError:  # the offline test needs only the character automaton
    mx = None

WS = ' \t\n\r'
ESC = {'"': '"', '\\': '\\', '/': '/', 'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t'}


class Unsupported(Exception):
    pass


class JsonConstraint:
    """Schema-constrained greedy decoding (a logits processor for mlx_lm).

    At each step the most likely next token is kept only if the reply stays a valid prefix of a JSON
    value that satisfies the schema: object keys in schema order (a required key is never skipped, no
    others), arrays within minItems/maxItems, strings within minLength/maxLength and enums, and the
    reply may end only once it is complete. This shapes generation; it never edits a finished reply.
    Supported: object, array and string schemas with enum/minLength/maxLength/minItems/maxItems,
    which is every Harness game schema. Anything else raises Unsupported (the request then runs
    unconstrained, as before)."""

    def __init__(self, schema, prompt_len, tokenizer, end_ids, soft_end_ids=()):
        self.tok = tokenizer
        self.schemas = []
        self.root = self._compile(schema)
        self.prompt_len, self.fed = prompt_len, 0
        self.stack, self.done, self.ended = (('V', self.root),), False, False
        self.end_ids, self.soft_end_ids = set(end_ids), set(soft_end_ids)
        self.special = set(getattr(tokenizer, 'all_special_ids', None) or getattr(getattr(tokenizer, '_tokenizer', None), 'all_special_ids', []) or [])
        self.piece = {}

    def _compile(self, sc):
        t = sc.get('type')
        if t == 'object':
            if sc.get('additionalProperties', False) is not False:
                raise Unsupported('open object')
            props = list((sc.get('properties') or {}).items())
            req = set(sc.get('required') or [])
            node = ('object', [(k, self._compile(v), k in req) for k, v in props])
        elif t == 'array':
            node = ('array', self._compile(sc.get('items') or {}), int(sc.get('minItems', 0)), sc.get('maxItems'))
        elif t == 'string':
            node = ('string', tuple(sc['enum']) if 'enum' in sc else None, int(sc.get('minLength', 0)), sc.get('maxLength'))
        else:
            raise Unsupported(f'type {t}')
        self.schemas.append(node)
        return len(self.schemas) - 1

    # --- one character -------------------------------------------------------------------------
    def _allowed_keys(self, sid, i):
        props = self.schemas[sid][1]
        out = []
        for k, _c, required in props[i:]:
            out.append(k)
            if required:
                break
        return out

    def _required_left(self, sid, i):
        return any(r for _k, _c, r in self.schemas[sid][1][i:])

    def _step(self, stack, ch):
        if not stack:
            return stack if ch in WS else None
        f = stack[-1]
        kind = f[0]
        if kind == 'V':
            if ch in WS:
                return stack
            node = self.schemas[f[1]]
            if node[0] == 'string' and ch == '"':
                return stack[:-1] + (('S', f[1], '', 0, 0),)
            if node[0] == 'object' and ch == '{':
                return stack[:-1] + (('O', f[1], 0, 'k', ''),)
            if node[0] == 'array' and ch == '[':
                return stack[:-1] + (('A', f[1], 0, 'o'),)
            return None
        if kind == 'S':
            _, sid, buf, n, esc = f
            _, enum, mn, mx_ = self.schemas[sid]
            if esc == 1:
                if ch == 'u':
                    return stack[:-1] + (('S', sid, buf, n, 2),)
                if ch not in ESC:
                    return None
                return self._str_char(stack, sid, buf, n, ESC[ch])
            if esc >= 2:
                if ch not in '0123456789abcdefABCDEF':
                    return None
                if esc < 5:
                    return stack[:-1] + (('S', sid, buf, n, esc + 1),)
                return self._str_char(stack, sid, buf, n, '?')
            if ch == '"':
                if (enum is not None and buf not in enum) or n < mn:
                    return None
                return stack[:-1]
            if ch == '\\':
                if enum is not None or (mx_ is not None and n >= mx_):
                    return None
                return stack[:-1] + (('S', sid, buf, n, 1),)
            if ord(ch) < 0x20:
                return None
            return self._str_char(stack, sid, buf, n, ch)
        if kind == 'O':
            _, sid, i, ph, kbuf = f
            if ph == 'k':
                if ch in WS:
                    return stack
                if ch == '}' and not self._required_left(sid, i):
                    return stack[:-1]
                if ch == '"' and self._allowed_keys(sid, i):
                    return stack[:-1] + (('O', sid, i, 'kc', ''),)
                return None
            if ph == 'kc':
                allowed = self._allowed_keys(sid, i)
                if ch == '"':
                    if kbuf not in allowed:
                        return None
                    m = [k for k, _c, _r in self.schemas[sid][1]].index(kbuf, i)
                    return stack[:-1] + (('O', sid, m + 1, 'c', kbuf),)
                nb = kbuf + ch
                return stack[:-1] + (('O', sid, i, 'kc', nb),) if any(k.startswith(nb) for k in allowed) else None
            if ph == 'c':
                if ch in WS:
                    return stack
                if ch != ':':
                    return None
                child = [c for k, c, _r in self.schemas[sid][1] if k == kbuf][0]
                return stack[:-1] + (('O', sid, i, 'a', ''), ('V', child))
            if ph == 'a':
                if ch in WS:
                    return stack
                if ch == ',' and self._allowed_keys(sid, i):
                    return stack[:-1] + (('O', sid, i, 'k2', ''),)
                if ch == '}' and not self._required_left(sid, i):
                    return stack[:-1]
                return None
            if ph == 'k2':  # after a comma a key must follow
                if ch in WS:
                    return stack
                if ch == '"':
                    return stack[:-1] + (('O', sid, i, 'kc', ''),)
                return None
        if kind == 'A':
            _, sid, n, ph = f
            _, items, mn, mx_ = self.schemas[sid]
            if ch in WS:
                return stack
            if ph == 'o':
                if ch == ']':
                    return stack[:-1] if n >= mn else None
                if mx_ is not None and n >= mx_:
                    return None
                return self._step(stack[:-1] + (('A', sid, n + 1, 'a'), ('V', items)), ch)
            if ph == 'a':
                if ch == ']':
                    return stack[:-1] if n >= mn else None
                if ch == ',' and (mx_ is None or n < mx_):
                    return stack[:-1] + (('A', sid, n + 1, 'a'), ('V', items))
                return None
        return None

    def _str_char(self, stack, sid, buf, n, c):
        _, enum, _mn, mx_ = self.schemas[sid]
        if enum is not None:
            nb = buf + c
            return stack[:-1] + (('S', sid, nb, n + 1, 0),) if any(e.startswith(nb) for e in enum) else None
        if mx_ is not None and n >= mx_:
            return None
        return stack[:-1] + (('S', sid, '', n + 1, 0),)

    # --- tokens ------------------------------------------------------------------------------------
    def _text(self, t):
        if t not in self.piece:
            self.piece[t] = self.tok.decode([t], skip_special_tokens=False)
        return self.piece[t]

    def _advance(self, stack, t):
        for ch in self._text(t):
            stack = self._step(stack, ch)
            if stack is None:
                return None
        return stack

    def _ok(self, t):
        if self.done:
            return t in self.end_ids or (t in self.soft_end_ids and not self.ended)
        if t in self.special or t in self.end_ids or t in self.soft_end_ids:
            return False
        st = self._advance(self.stack, t)
        return st is not None

    def _feed(self, t):
        if self.done:
            self.ended = True
            return
        self.stack = self._advance(self.stack, t)
        self.done = self.stack is not None and len(self.stack) == 0

    def __call__(self, tokens, logits):
        gen = tokens[self.prompt_len + self.fed:].tolist() if tokens.shape[0] > self.prompt_len + self.fed else []
        for t in gen:
            self._feed(int(t))
        self.fed += len(gen)
        row = logits[0]
        k = 48
        top = mx.argpartition(-row, kth=k - 1)[:k]
        vals = row[top]
        order = [int(x) for x in mx.array(top)[mx.argsort(-vals)].tolist()]
        pick = next((t for t in order if self._ok(t)), None)
        if pick is None:
            pick = next((t for t in mx.argsort(-row).tolist() if self._ok(int(t))), None)
        if pick is None:
            return logits
        return mx.where(mx.arange(row.shape[0]) == pick, logits, -float('inf'))
