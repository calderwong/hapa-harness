#!/usr/bin/env python3
"""Offline test of the schema constraint (scripts/mlx_json_constraint.py); no model, no MLX needed.

    python3 scripts/test-mlx-json-constraint.py

The four rejected replies below are real Ornith 1.5 outputs (Dec 5, Versus decision packets) that the
Harness rejected as `not the schema object`; the constraint must refuse each at the character where it
went wrong, and must accept valid replies in any JSON layout.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mlx_json_constraint import JsonConstraint, Unsupported


class CharTokenizer:  # one token per character
    all_special_ids = []

    def decode(self, ids, skip_special_tokens=False):
        return ''.join(map(chr, ids))


def explained(decision_ids, option_keys):  # as Harness explainedSchema builds it
    s = lambda n: {'type': 'string', 'maxLength': n}
    item = {'type': 'object', 'additionalProperties': False, 'required': ['decision', 'option', 'why', 'expect', 'risk'],
            'properties': {'decision': {'type': 'string', 'enum': decision_ids}, 'option': {'type': 'string', 'enum': option_keys},
                           'why': s(160), 'expect': s(120), 'risk': s(120)}}
    return {'type': 'object', 'additionalProperties': False, 'required': ['summary', 'choices', 'alternative'],
            'properties': {'summary': s(200), 'choices': {'type': 'array', 'minItems': 0, 'maxItems': len(decision_ids), 'items': item}, 'alternative': s(200)}}


def run(schema, text):
    c = JsonConstraint(schema, 0, CharTokenizer(), [0])
    st = c.stack
    for i, ch in enumerate(text):
        st = c._step(st, ch)
        if st is None:
            return i
    return 'complete' if st == () else 'incomplete'


ONE = explained(['d1'], ['hold', 'o1', 'o2', 'o3', 'o4'])
TWO = explained(['d1', 'd2'], ['hold', 'o1', 'o2', 'o3'])
REJECTED = [  # (schema, reply, index of the first refused character)
    (ONE, "{\"decision\":\"d1\",\"option\":\"o1\",\"why\":\"R1C6 sits adjacent to enemy Commander at R1C5, enabling capture of the winning party center.\",\"expect\":\"Next Tick I can move Bishop center into R1C5 to win immediately.\",\"risk\":\"R1C6 exposes Bishop near enemy Castle at R3C8; low member count risks loss.\"}"),
    (ONE, "{\"decision\":\"d1\",\"option\":\"o2\",\"why\":\"Enemy Commander at R1C5 needs a party to reach it; R4C1 is the lowest-cost advance (2) toward that goal.\",\"expect\":\"Progress toward capital capture while preserving supply, setting up a future run to R1C5.\",\"risk\":\"Slow approach; enemy Queen at R6C5 could interfere, but it's not adjacent to attack.\"}"),
    (TWO, "{\"summary\":\"Queen R7C1 attacks R3C1 Knight (9 members) for 4 cost, removing a key defender; Knight holds to avoid overextending.\",,\"alternative\":\"Knight to R7C7 (o3) to pressure R6C8 Bishop, but lower-value target made it secondary.\"}"),
    (TWO, "{\"summary\":\"Knight attacks Bishop at R6C8 (o1) to chip a defender; Queen holds to preserve supply and avoid overextending. Plan: trade safely, hunt enemy pieces.\",\"choices\":[{\"decision\":\"d1\",\"option\":\"o1\",\"why\":\"R6C8 Bishop (8 members) is a high-value target within route cost 3.\",\"expect\":\"Weaken enemy defense and gain tempo by removing a piece.\",\"risk\":\"Route cost 3 may leave Knight exposed or out of position next tick.\",\"decision\":\"d2\",\"option\":\"hold\",\"why\":\"Queen at R7C1 has no strong immediate target; holding preserves its 1.1 supply.\",\"expect\":\"Keep Queen available for a later decisive move without wasting supply.\",\"risk\":\"Enemy pieces survive to attack; may cede initiative.\",\"alternative\":\"Queen to R4C1 (o1) to attack the 9-member Castle, but lower value and higher exposure than holding.\"]},\"alternative\":\"Queen to R4C1 to attack the 9-member Castle, but lower value and higher exposure than holding.\"}"),
]
failures = 0


def expect(name, got, want):
    global failures
    ok = got == want if want != 'refused' else isinstance(got, int)
    print(('ok  ' if ok else 'FAIL'), name, got)
    failures += not ok


for n, (schema, reply) in enumerate(REJECTED, 1):
    expect(f'rejected Ornith reply {n} is refused', run(schema, reply), 'refused')
expect('flattened choice refused at its first key', run(ONE, REJECTED[0][1]), 2)
valid = '{"summary":"Advance.","choices":[{"decision":"d1","option":"o1","why":"w \\"q\\" \\u00e9","expect":"e","risk":"r"},{"decision":"d2","option":"hold","why":"w","expect":"e","risk":"r"}],"alternative":""}'
expect('valid two-choice reply with escapes', run(TWO, valid), 'complete')
expect('pretty-printed reply', run(ONE, '{\n  "summary": "s",\n  "choices": [ { "decision": "d1", "option": "o1", "why": "w", "expect": "e", "risk": "r" } ],\n  "alternative": "a"\n}'), 'complete')
expect('empty choices', run(ONE, '{"summary":"s","choices":[],"alternative":"a"}'), 'complete')
expect('more choices than decisions', run(ONE, '{"summary":"s","choices":[{"decision":"d1","option":"o1","why":"w","expect":"e","risk":"r"},'), 'refused')
expect('option outside the enum', run(ONE, '{"summary":"s","choices":[{"decision":"d1","option":"o9'), 'refused')
expect('string over maxLength', run(ONE, '{"summary":"' + 'x' * 201), 'refused')
expect('keys out of order', run(ONE, '{"choices"'), 'refused')
expect('extra key', run(ONE, '{"summary":"s","comment"'), 'refused')
expect('unfinished reply is not complete', run(ONE, '{"summary":"s"'), 'incomplete')
try:
    JsonConstraint({'type': 'integer'}, 0, CharTokenizer(), [0]); expect('unsupported schema raises', 'no', 'yes')
except Unsupported:
    expect('unsupported schema raises', 'yes', 'yes')
print(f'{failures} failure(s)')
sys.exit(1 if failures else 0)
