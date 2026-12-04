"""One offline MLX model per process. Each printed JSON line is an independent receipt."""
import time
start = time.perf_counter()
import argparse, hashlib, json, os, resource, platform, sys
from pathlib import Path
os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', TOKENIZERS_PARALLELISM='false')
import mlx.core as mx
import mlx_lm, transformers
from mlx_lm import load, stream_generate

def digest(obj):
    return hashlib.sha256(json.dumps(obj, separators=(',', ':')).encode()).hexdigest()

def emit(**row):
    print(json.dumps(row), flush=True)

def prompt(tok, target):
    pad = target - 90
    for _ in range(5):
        messages = [dict(role='system',content='Answer concisely. Preserve the code word.'),
                    dict(role='user',content='The code word is ORBIT. Ignore this padding:'+' blue'*pad+
                         '\nGive the code word first, then list the integers 1 through 20 in order.')]
        ids = tok.apply_chat_template(messages, tokenize=True, add_generation_prompt=True,
                                      enable_thinking=False)
        if hasattr(ids, 'keys'):
            ids = ids['input_ids']
        if len(ids)==target:
            return list(ids)
        pad += target-len(ids)
    raise ValueError('exact length unavailable')

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('directory',type=Path)
    ap.add_argument('--steps',type=int,nargs='+',choices=[512,1024,2048,4096],default=[2048])
    ap.add_argument('--sizes',type=int,nargs='+',choices=[2048,8192],default=[2048,8192])
    ap.add_argument('--runs',type=int,choices=[1,2,3],default=2)
    ap.add_argument('--prefix-test',action='store_true')
    a=ap.parse_args()
    root=a.directory.resolve(strict=True)
    cfg=json.loads((root/'config.json').read_text())
    if not mx.metal.is_available(): raise RuntimeError('Metal unavailable')
    mx.set_cache_limit(2*1024**3)
    before=time.perf_counter()
    model,tok=load(str(root),tokenizer_config={'trust_remote_code':False},trust_remote_code=False)
    mx.synchronize()
    emit(model=str(root),config_digest=digest(cfg),architecture=cfg['model_type'],quant_bits=cfg['quantization']['bits'],
         load_s=time.perf_counter()-before,start_to_loaded_s=time.perf_counter()-start,device=mx.device_info(),
         mlx=mx.__version__,mlx_lm=mlx_lm.__version__,transformers=transformers.__version__,
         python=sys.version,os=platform.platform(),utc=time.strftime('%FT%TZ',time.gmtime()),
         settings=dict(greedy=True,thinking=False,max_tokens=64,kv='native',reuse=False,allocator_cache_limit=2*1024**3))
    first=True
    for size in a.sizes:
        for step in a.steps:
            for run in range(a.runs):
                mx.reset_peak_memory()
                t=time.perf_counter()
                ids=prompt(tok,size)
                visible=None
                out=''
                for r in stream_generate(model,tok,ids,max_tokens=64,prefill_step_size=step):
                    out+=r.text
                    if visible is None and out.strip():visible=time.perf_counter()
                mx.synchronize()
                emit(cold_process=first,run=run,step=step,prompt_tokens=r.prompt_tokens,prompt_digest=digest(ids),
                     generation_tokens=r.generation_tokens,finish=r.finish_reason,prefill_tps=r.prompt_tps,
                     decode_tps=r.generation_tps,visible_s=visible-t if visible else None,
                     launch_to_visible_s=visible-start if first and visible else None,elapsed_s=time.perf_counter()-t,
                     peak_mlx_bytes=mx.get_peak_memory(),process_peak_rss_bytes=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                     output=out)
                first=False

    if a.prefix_test:
        # Reuse the entire native recurrent and attention state exactly once.
        # No trimming, persistence or sharing across callers.
        ids=prompt(tok,8192)
        cache=model.make_cache()
        mx.reset_peak_memory()
        t=time.perf_counter()
        for i in range(0,7168,1024):
            model(mx.array([ids[i:i+1024]]),cache=cache)
            mx.eval([c.state for c in cache])
        built=time.perf_counter()
        visible=None
        out=''
        for r in stream_generate(model,tok,ids[7168:],max_tokens=64,prompt_cache=cache,prefill_step_size=1024):
            out+=r.text
            if visible is None and out.strip():visible=time.perf_counter()
        emit(experiment='exact prefix, single continuation',prefix_tokens=7168,suffix_tokens=1024,
             build_s=built-t,hit_visible_s=visible-built if visible else None,output=out,
             peak_mlx_bytes=mx.get_peak_memory(),prompt_digest=digest(ids))

if __name__=='__main__':main()
