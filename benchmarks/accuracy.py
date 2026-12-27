"""Offline A/C comparison. Run only in an isolated benchmark environment; see docs/estimation.md."""

import ast
import hashlib
import json
import random
import re
import subprocess
import sys
from importlib import import_module
from pathlib import Path

try:
    pl = import_module('polars')
    tiktoken = import_module('tiktoken')
except ModuleNotFoundError as exc:
    raise SystemExit('Run in the isolated benchmark environment described in docs/estimation.md') from exc

ROOT = Path(__file__).resolve().parents[1]
SDK = ROOT / 'node_modules/@earendil-works/pi-coding-agent'
SEED = 42
N = 20


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def corpus(folder):
    def parts(source, i, size):
        assert len(source) >= N * size
        start = i * len(source) // N
        return source[start:start + size]

    def source(name):
        return (folder / name).read_text(encoding='utf-8')

    # Matched public translations, never a user's conversations or credentials.
    blocks = [b for f in ('zh.po', 'more.po') for b in source(f).split('\n\n')
              if '\nmsgstr ' in b and '\nmsgid ' in b]

    def prose(field):
        paragraphs = [ast.literal_eval('(' + b.split('\n' + field + ' ')[1].split('\nmsgstr')[0] + ')')
                      for b in blocks]
        return '\n'.join(p for p in paragraphs if len(p) >= 40)

    zh, en = prose('msgstr'), prose('msgid')
    md = (SDK / 'docs/extensions.md').read_text()
    ts = '\n'.join(f.read_text() for f in sorted((SDK / 'examples/extensions').glob('*.ts')))
    py, rust, sh = [source(f + '.txt') for f in ('py', 'rust', 'sh')]
    rust = re.sub(r'(?m)^\s*//.*$', '', rust)
    for i in range(N):
        cn = parts(zh, i, 950)
        src = parts(ts, i, 2400)
        yield 'zh', 'text', cn[:270]
        yield 'en', 'text', parts(en, i, 650)
        yield 'mixed', 'text', cn[270:440] + '\n```ts\n' + src[:250] + '\n```'
        yield 'markdown', 'text', parts(md, i, 700)
        for label, content in [('ts', src[250:900]), ('py', parts(py, i, 650)), ('rs', parts(rust, i, 650))]:
            yield label, 'tool', compact({'path': f'src/job{i}.{label}', 'content': content})
        yield 'shell', 'tool', compact({'command': parts(sh, i, 420)})
        yield 'edit', 'tool', compact({'path': f'src/job{i}.ts', 'edits': [
            {'oldText': src[900:1150], 'newText': src[1150:1450]}]})
        # Custom tool: API input is JS; Pi emits escaped fragments of a JSON property.
        script = ('const s = ' + compact(cn[440:740]) + ';\nreturn s.replace(/\\s/g, "").length')
        yield 'codemode', 'tool', script


def reference(enc, name, kind, text):
    tokens = enc.encode_ordinary(text)
    # Split once-tokenized bytes only at complete Unicode boundaries. Do not re-tokenize chunks.
    data = bytearray()
    pieces, rates = [], []
    start = 0
    for end, token in enumerate(tokens, 1):
        data.extend(enc.decode_single_token_bytes(token))
        if end - start < (24 if pieces else 4):
            continue
        try:
            part = data.decode()
        except UnicodeDecodeError:
            continue
        if pieces:
            rate = (end - start) * 2
            rates.append(0.65 * rates[-1] + 0.35 * rate if rates else rate)
        pieces.append(part)
        start = end
        data.clear()
    assert ''.join(pieces) + data.decode() == text and rates
    full = text
    if name == 'codemode':
        full = compact({'input': text})
        pieces = [compact(p)[1:-1] for p in pieces]
        pieces[0] = '{"input":"' + pieces[0]
        if not data:
            pieces[-1] += '"}'
    return {'full': full, 'chunks': pieces, 'tokens': len(tokens)}, (name, kind, rates)


def measure(items, encoding):
    enc = tiktoken.get_encoding(encoding)
    payload, labels = zip(*(reference(enc, *item) for item in items))
    node = subprocess.run(['node', 'benchmarks/estimator.ts'], cwd=ROOT, input=compact(payload),
                          stdout=subprocess.PIPE, text=True, check=True)
    try:
        result = json.loads(node.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError('Invalid estimator report') from exc
    print(encoding, 'documents:', len(items), 'tokens:', sum(p['tokens'] for p in payload),
          'windows:', sum(len(x[2]) for x in labels), 'CPU chunks:', result['count'],
          'A/C μs:', [round(v, 3) for v in result['us']])
    docs = []
    for sample, label, estimate in zip(payload, labels, result['estimates'], strict=True):
        name, kind, rates = label
        relative = [v / r for v, r in zip(estimate['live'], rates, strict=True)]
        docs.append((name, kind, sample['tokens'] / estimate['units'], relative))
    return docs


def compare(docs):
    # The primary session interleaves text and tools. Sensitivity cases change only order,
    # receipt availability or label quality. All coefficients are frozen during a response.
    for schedule in ('mixed', 'short', 'grouped', 'sparse', 'biased'):
        for seed in range(SEED, SEED + 10):
            order = random.Random(seed).sample(docs, len(docs))
            if schedule == 'grouped':
                order.sort(key=lambda d: d[0])
            factors = {'all': 1., 'text': 1., 'tool': 1.}
            for i, (name, kind, target, windows) in enumerate(order):
                if schedule == 'short' and i % 8 == 0:
                    factors = dict.fromkeys(factors, 1.)
                for method, scale in [('A', 1.), ('C', factors['all']), ('C_split', factors[kind])]:
                    error = 100 * (scale / target - 1)
                    yield schedule, name, method, error, [100 * abs(w * scale - 1) for w in windows]
                if schedule == 'sparse' and i % 4 != 0:
                    continue
                if schedule == 'biased':
                    target *= 1.5  # Hypothetical unobserved tokens, not a measured reasoning ratio.
                for key in ('all', kind):
                    factors[key] += 0.1 * (target - factors[key])


def report(docs):
    frame = pl.DataFrame(compare(docs), schema=['order', 'group', 'method', 'err', 'windows'], orient='row').lazy()
    cases = frame.with_columns(group=pl.lit('all'))
    detail = frame.filter(pl.col('order') == 'mixed')
    error = pl.col('err').abs()
    live = pl.col('windows').explode()
    stats = (pl.concat([cases, detail]).group_by('order', 'group', 'method').agg(
        bias=pl.col('err').mean(), mape=error.mean(), median=error.median(), p95=error.quantile(.95),
        live=live.mean(), live50=live.median(), live95=live.quantile(.95))
        .sort('order', 'group', 'method').collect())
    print(stats.write_csv(float_precision=2))


if __name__ == '__main__':
    items = list(corpus(Path(sys.argv[1])))
    digest = hashlib.sha256(compact(items).encode()).hexdigest()
    print('corpus sha256:', digest)
    if digest != '31338f6c97bd30d16baa4c38b052cb2db63a7258b4741707f64ad96d24d5d308':
        raise ValueError('Corpus drift: check pinned public inputs and Pi SDK version')
    for encoding in ('o200k_base', 'cl100k_base'):
        report(measure(items, encoding))
