import importlib.util, unittest, json
from pathlib import Path
spec=importlib.util.spec_from_file_location('host',Path(__file__).resolve().parents[1]/'scripts/qwen4.py')
q=importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)
class Safety(unittest.TestCase):
    def test_no_alias_or_remote_image(self):
        for body in [dict(model='default'),dict(model=q.ID,messages=[dict(role='user',content=[
            dict(type='text',text='describe'),dict(type='image_url',image_url=dict(url='https://example.org/x'))])])]:
            with self.assertRaises(ValueError):q.prepare(body,None)
    def test_tool(self):
        schema={'lookup':dict(properties={'n':dict(type='integer')},required=['n'])}
        call='<tool_call><function=lookup><parameter=n>7</parameter></function></tool_call>'
        self.assertEqual(json.loads(q.tool_result(call,schema)['function']['arguments']),dict(n=7))
        for bad in [call+call,call.replace('lookup','other'),call.replace('7','true'),call[:-1]]:
            with self.assertRaises(ValueError):q.tool_result(bad,schema)
    def test_limits(self):
        class Tok:
            def apply_chat_template(self,*args,**kwargs):return [1]*12288
        with self.assertRaises(ValueError):q.prepare(dict(model=q.ID,messages=[dict(role='user',content='hi')]),Tok())
    def test_pins(self):
        weights=[p for p in q.PROFILE['artifacts'] if p['file'].endswith('.safetensors')]
        self.assertEqual(len(weights),7)
        self.assertEqual(sum(p['bytes'] for p in weights),32154957785)
        self.assertTrue(all(len(p['sha256'])==64 for p in q.PROFILE['artifacts']))
if __name__=='__main__':unittest.main()
