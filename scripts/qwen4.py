"""Explicit single-model MLX host. No remote code, model switching, tools execution or logging of prompts."""
import argparse, fcntl, hashlib, json, os, re, shutil, time, urllib.request, uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PROFILE = next(p for p in json.loads((Path(__file__).resolve().parents[1]/'profiles/local.json').read_text())['profiles']
               if p['id']=='qwen4-35b-a3b-4bit')
ID = PROFILE['id']
ROOT = Path.home()/'.cache/huggingface/hub'/('models--'+PROFILE['repository'].replace('/','--'))/'snapshots'/PROFILE['revision']
STEP = 4096  # Measured 8K prefill on M3 Ultra. Short prompts use only their actual length.
def require(ok):
    if not ok:
        raise ValueError('unsupported request or mismatched local artifact')

def check(path, pin):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size==pin['bytes'])
    with path.open('rb') as src:
        require(hashlib.file_digest(src,'sha256').hexdigest()==pin['sha256'])

def verify():
    require({p.name for p in ROOT.iterdir()}=={p['file'] for p in PROFILE['artifacts']})
    for pin in PROFILE['artifacts']:
        check(ROOT/pin['file'],pin)

def fetch():
    # One writer and one partial file. Hard-link promotion cannot replace existing files.
    ROOT.mkdir(parents=True,exist_ok=True)
    with (ROOT.parents[1]/'.qwen4.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        deadline=time.monotonic()+14400
        for pin in sorted(PROFILE['artifacts'],key=lambda f:f['file'].endswith('.safetensors')):
            p=ROOT/pin['file']
            part=p.with_name(p.name+'.part')
            require(not part.is_symlink() and not p.is_symlink())
            if p.exists():
                check(p,pin)
                if part.exists() and part.samefile(p):part.unlink()
                continue
            size=pin['bytes']
            offset=part.stat().st_size if part.exists() else 0
            while offset<size:
                end=min(offset+128*1024**2,size)-1
                left=end+1-offset
                if time.monotonic()>deadline or shutil.disk_usage(ROOT).free<25_000_000_000+left:
                    raise RuntimeError('lease or disk reserve reached; partial retained')
                url=f"https://huggingface.co/{PROFILE['repository']}/resolve/{PROFILE['revision']}/{p.name}"
                req=urllib.request.Request(url,headers={'Range':f'bytes={offset}-{end}','Accept-Encoding':'identity'})
                with urllib.request.urlopen(req,timeout=65) as response:
                    require((response.status==206 and response.headers.get('Content-Range')==f'bytes {offset}-{end}/{size}')
                            or (response.status==200 and offset==0 and left==size))
                    with part.open('ab') as out:
                        while left:
                            data=response.read(min(left,1048576))
                            if not data:raise EOFError('resume partial')
                            out.write(data)
                            left-=len(data)
                        out.flush()
                        os.fsync(out.fileno())
                offset=end+1
                print(p.name,offset,flush=True)
            check(part,pin)
            os.link(part,p)
            part.unlink()

def bindings(port):
    url=f'http://127.0.0.1:{port}/v1'
    return dict(vision_entry=dict(id=ID,model=ID,adapter='openai-chat',base_url=url,local=True,vision=True,revision=PROFILE['revision']),
                context_entry={ID:dict(artifactDirectory=str(ROOT))},
                native_entry={ID:dict(id=ID,baseUrl=url,modelId=ID,contextWindow=PROFILE['context_window'],maxTokens=512)},
                pi=dict(providers={'hapa-qwen4':dict(baseUrl=url,api='openai-completions',apiKey='local-no-secret',
                    models=[dict(id=ID,name='Qwen4 35B A3B · local 4-bit',reasoning=False,input=['text'],
                    contextWindow=PROFILE['context_window'],maxTokens=512,compat=dict(supportsStore=False,supportsDeveloperRole=False))])}))

def tool_schema(tools):
    require(isinstance(tools,list) and len(tools)<=8)
    schemas={}
    for tool in tools:
        require(tool['type']=='function')
        fn=tool['function']
        name=fn['name']
        require(re.fullmatch(r'[A-Za-z_][\w-]{0,63}',name) and name not in schemas)
        schema=fn['parameters']
        props=schema.get('properties',{})
        require(schema['type']=='object' and set(schema)<=set(('type','properties','required','additionalProperties','description'))
                and len(props)<=16 and set(schema.get('required',[]))<=props.keys())
        for k,v in props.items():
            require(re.fullmatch(r'[A-Za-z_]\w{0,63}',k) and v['type'] in ('string','integer','boolean')
                    and set(v)<=set(('type','description','enum')))
        schemas[name]=schema
    return schemas

def tool_result(text,schemas):
    match=re.fullmatch(r'\s*<tool_call>\s*<function=([\w-]+)>(.*?)</function>\s*</tool_call>\s*',text,re.S)
    require(match and match[1] in schemas)
    schema=schemas[match[1]]
    rest=match[2].strip()
    args={}
    while rest:
        item=re.match(r'<parameter=(\w+)>\n?([^<>]*?)\n?</parameter>',rest,re.S)
        require(item and item[1] not in args)
        key,raw=item.groups()
        spec=schema['properties'][key]
        value=raw if spec['type']=='string' else json.loads(raw)
        require(type(value) is {'string':str,'integer':int,'boolean':bool}[spec['type']])
        require('enum' not in spec or value in spec['enum'])
        args[key]=value
        rest=rest[item.end():].strip()
    require(set(schema.get('required',[]))<=args.keys())
    return dict(id='call_'+uuid.uuid4().hex,type='function',function=dict(name=match[1],arguments=json.dumps(args)))

def inline_image(parts):
    import base64, io
    import numpy as np
    from PIL import Image
    require(len(parts)==2 and {p['type'] for p in parts}=={'text','image_url'})
    text=next(p['text'] for p in parts if p['type']=='text')
    url=next(p['image_url']['url'] for p in parts if p['type']=='image_url')
    require(isinstance(text,str) and '<|' not in text and url.startswith(('data:image/png;base64,','data:image/jpeg;base64,')))
    data=base64.b64decode(url.split(',',1)[1],validate=True)
    require(len(data)<=2097152)
    with Image.open(io.BytesIO(data),formats=['PNG','JPEG']) as image:
        require(image.width*image.height<=4194304 and getattr(image,'n_frames',1)==1)
        return '<|vision_start|><|image_pad|><|vision_end|>'+text,np.asarray(image.convert('RGB'))

def prepare(body,tok):
    require(body['model']==ID and type(body.get('stream',False)) is bool and body.get('n',1)==1)
    require(not any(body.get(k) for k in ('response_format','functions','stop','logprobs','parallel_tool_calls')))
    require(body.get('tool_choice','auto')=='auto' and body.get('temperature',0)==0)
    limit=body.get('max_tokens',body.get('max_completion_tokens',512))
    require(type(limit) is int and 1<=limit<=PROFILE['output_reserve'])
    tools=body.get('tools') or []
    schemas=tool_schema(tools)
    opts=body.get('chat_template_kwargs',{})
    require(set(opts)<=set(('enable_thinking','preserve_thinking')))
    thinking=opts.get('enable_thinking',False)
    require(type(thinking) is bool and not (schemas and thinking))
    messages=body['messages']
    require(isinstance(messages,list) and 1<=len(messages)<=128)
    image=None
    for m in messages:
        require(m['role'] in ('system','user','assistant','tool'))
        if m.get('tool_calls'):
            require(m['role']=='assistant' and len(m['tool_calls'])==1)
            fn=m['tool_calls'][0]['function']
            require(fn['name'] in schemas)
            fn['arguments']=json.loads(fn['arguments'])
            require(isinstance(fn['arguments'],dict))
            if m.get('content') is None:m['content']=''
        if isinstance(m['content'],list):
            parts=m['content']
            if len(parts)==1 and parts[0].get('type')=='text':
                m['content']=parts[0]['text']
            else:
                require(image is None and m['role']=='user' and not schemas and not thinking)
                m['content'],image=inline_image(parts)
                continue
        require(isinstance(m['content'],str) and not re.search(r'<\|[^<>]*\|>',m['content']))
    ids=tok.apply_chat_template(messages,tokenize=image is None,add_generation_prompt=True,tools=tools,
                                enable_thinking=thinking,reasoning_effort='low' if thinking else 'off',preserve_thinking=False)
    media={}
    if image is not None:
        from mlx_lm.processors import load_processor
        processor=load_processor(json.loads((ROOT/'config.json').read_text()))
        rendered,media=processor(ids,images=[image])
        ids=tok.encode(rendered,add_special_tokens=False)
    elif hasattr(ids,'keys'):ids=ids['input_ids']
    require(len(ids)+limit<=PROFILE['context_window'])
    return list(ids),limit,thinking,schemas,media

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def setup(self):
        super().setup()
        self.connection.settimeout(15)
    def allowed(self):
        return self.headers.get('Host')==f'127.0.0.1:{self.server.server_port}' and 'Origin' not in self.headers
    def reply(self,status,obj):
        data=json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if not self.allowed():return self.reply(403,{})
        if self.path=='/health':
            return self.reply(200,dict(model=ID,revision=PROFILE['revision'],runtime_commit=PROFILE['runtime']['mlx_lm_commit'],
                verified=True,loaded=True,context_window=PROFILE['context_window'],peak_memory_bytes=self.server.mx.get_peak_memory(),
                capabilities=PROFILE['capabilities'],provider_features=['text','stream','discard_reasoning','single_flat_tool_call','single_inline_image']))
        if self.path=='/v1/models':
            return self.reply(200,dict(object='list',data=[dict(id=ID,object='model',owned_by='mlx-community')]))
        self.reply(404,{})
    def do_POST(self):
        if not self.allowed():return self.reply(403,{})
        if self.path!='/v1/chat/completions':return self.reply(404,{})
        try:
            n=int(self.headers['Content-Length'])
            require(self.headers.get_content_type()=='application/json' and 0<n<=2900000 and not self.headers.get('Transfer-Encoding'))
            body=json.loads(self.rfile.read(n))
            ids,limit,thinking,schemas,media=prepare(body,self.server.tok)
        except Exception:
            return self.reply(400,dict(error=dict(message='Unsupported model, template, tools, input or budget')))
        stream=body.get('stream',False)
        base=dict(id='chatcmpl-'+uuid.uuid4().hex,created=int(time.time()),model=ID)
        def event(choices,**extra):
            obj=dict(**base,object='chat.completion.chunk',choices=choices,**extra)
            self.wfile.write(('data: '+json.dumps(obj)+'\n\n').encode())
        def delta(value,finish=None):event([dict(index=0,delta=value,finish_reason=finish)])
        try:
            if stream:
                self.send_response(200)
                self.send_header('Content-Type','text/event-stream')
                self.send_header('Cache-Control','no-store')
                self.end_headers()
                delta(dict(role='assistant'))
            answer=''
            pending=''
            discarded=0
            deadline=time.monotonic()+120
            embeddings=None
            if media:
                mx=self.server.mx
                embeddings=self.server.model.embed_inputs(mx.array(ids),**media)
                mx.eval(embeddings)
            for r in self.server.generate(self.server.model,self.server.tok,ids,max_tokens=limit,prefill_step_size=STEP,input_embeddings=embeddings):
                require(time.monotonic()<deadline)
                text=r.text
                if thinking:
                    pending+=text
                    discarded+=1
                    if '</think>' not in pending:
                        pending=pending[-7:]
                        continue
                    text=pending.split('</think>',1)[1]
                    thinking=False
                answer+=text
                if stream and text and not schemas:delta(dict(content=text))
            require(not thinking and answer.strip())
            finish=r.finish_reason
            message=dict(role='assistant',content=answer)
            if schemas and '<tool_call>' in answer:
                require(finish=='stop')
                call=tool_result(answer,schemas)
                finish='tool_calls'
                message.update(content=None,tool_calls=[call])
                if stream:delta(dict(tool_calls=[dict(index=0,**call)]))
            elif stream and schemas:delta(dict(content=answer))
            usage=dict(prompt_tokens=len(ids),completion_tokens=r.generation_tokens,total_tokens=len(ids)+r.generation_tokens)
            if discarded:usage['hapa_discarded_chunks']=discarded
            if stream:
                delta({},finish)
                event([],usage=usage)
                self.wfile.write(b'data: [DONE]\n\n')
            else:self.reply(200,dict(**base,object='chat.completion',choices=[dict(index=0,message=message,finish_reason=finish)],usage=usage))
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception:
            if stream:self.wfile.write(b'data: {"error":{"message":"Local generation incomplete"}}\n\n')
            else:self.reply(502,dict(error=dict(message='Local generation incomplete')))

def serve(port):
    os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',TOKENIZERS_PARALLELISM='false')
    import mlx.core as mx, mlx_lm, transformers
    require(mx.metal.is_available() and mx.__version__==PROFILE['runtime']['mlx'] and
            mlx_lm.__version__=='0.32.2+qwen4.9e1accb' and 'transformers=='+transformers.__version__==PROFILE['tokenizer_runtime'])
    with HTTPServer(('127.0.0.1',port),Handler) as server:
        print('Checking pinned local artifacts',flush=True)
        verify()
        mx.set_cache_limit(2*1024**3)
        server.mx=mx
        server.model,server.tok=mlx_lm.load(str(ROOT),tokenizer_config={'trust_remote_code':False},trust_remote_code=False)
        server.generate=mlx_lm.stream_generate
        print(f'Ready on http://127.0.0.1:{server.server_port}/v1',flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print('Stopped local Qwen4 host',flush=True)

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('action',choices=['bindings','verify','fetch','serve'])
    ap.add_argument('--port',type=int,default=18044)
    args=ap.parse_args()
    require(1024<=args.port<=65535)
    if args.action=='bindings':print(json.dumps(bindings(args.port),indent=2))
    elif args.action=='fetch':fetch()
    elif args.action=='verify':verify()
    else:serve(args.port)
