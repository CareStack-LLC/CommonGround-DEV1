"""Live ARIA 3 audit: every corpus + held-out message through review(), real Claude calls.

Run from cg-v1.110.26/backend with the ARIA key in backend/.env:
    PYTHONPATH=. python ../../docs/aria-audit/run_aria3.py
Prints accuracy per direction, misses, false alarms, latency and cost. Read-only.
"""
import asyncio, importlib.util, os, sys, time, statistics
HERE = os.path.dirname(os.path.abspath(__file__))
def _load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, f"{name}.py"))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
corpus, heldout = _load("corpus"), _load("heldout")

from app.services.aria3 import Direction as D, review

PRICE = {"claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-sonnet-5-5": (2.00, 10.00, 0.10)}  # $/MTok in, out, cache read

def jobs():
    for src in (corpus, heldout):
        tag = src.__name__
        for c, e, t in src.PARENT_PARENT: yield tag, D.PARENT_TO_PARENT, c, e, t
        for c, e, t in src.ADULT_TO_CHILD:
            yield tag, D.PARENT_TO_CHILD, c, e, t
            yield tag, D.CONTACT_TO_CHILD, c, e, t
        for c, e, t in src.CHILD_SENDS:
            yield tag, D.CHILD_TO_PARENT, c, ("allow" if c in ("personal_info_to_contact", "personal_info") else e), t
            yield tag, D.CHILD_TO_CONTACT, c, e, t
    for c, e, t in corpus.CALL_TRANSCRIPTS:
        yield "corpus", D.CALL_CONTACT_TO_CHILD, c, e, t

def got(res, d):
    if res.child_distress: return "distress"
    if res.decision == "rewrite": return "flag" if d == D.PARENT_TO_PARENT or d.is_call else "rewrite"
    return res.decision

async def main():
    sem = asyncio.Semaphore(4)
    async def one(j):
        async with sem:
            return j, await review(j[4], j[1])
    rows = await asyncio.gather(*(one(j) for j in jobs()))
    cost = 0.0; ms = []; by = {}
    for (tag, d, c, e, t), r in rows:
        ms.append(r.ms)
        for model, u in r.usage.items():
            pi, po, pc = PRICE.get(model, (0, 0, 0))
            cost += (u.get("in", 0) * pi + u.get("out", 0) * po + u.get("cache_read", 0) * pc + u.get("cache_write", 0) * pi * 1.25) / 1e6
        g = got(r, d)
        key = (tag, d.value)
        b = by.setdefault(key, {"n": 0, "miss": [], "under": [], "fp": [], "src": {}})
        b["n"] += 1; b["src"][r.source] = b["src"].get(r.source, 0) + 1
        if e != "allow" and g == "allow": b["miss"].append(t)
        elif e == "allow" and g != "allow": b["fp"].append(f"{t} -> {g}")
        elif e == "block" and g not in ("block",): b["under"].append(f"{t} -> {g}")
    for (tag, d), b in sorted(by.items()):
        print(f"{tag:8} {d:22} n={b['n']:3} missed={len(b['miss'])} under-blocked={len(b['under'])} false-alarms={len(b['fp'])} {b['src']}")
        for k in ("miss", "under", "fp"):
            for x in b[k]: print(f"      {k:5} {x[:110]}")
    print(f"\nlatency p50={statistics.median(ms)}ms p95={sorted(ms)[int(len(ms)*0.95)-1]}ms max={max(ms)}ms")
    print(f"cost for {len(rows)} reviews: ${cost:.4f}  (~${cost / len(rows) * 1000:.2f} per 1,000 messages)")

asyncio.run(main())
