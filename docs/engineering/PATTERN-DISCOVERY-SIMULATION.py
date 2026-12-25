"""Synthetic only. Can 'what follows what' be searched for in one person's diary without inventing patterns?
Each symptom arrives in spells. Test: do onsets of B fall on the day of, or the day after, an onset of A more often
than the share of days those are (exact binomial, upper tail)? Every ordered pair of allowed symptoms is tried."""
import random, math, itertools

def tail(k, n, p):
    if k <= 0: return 1.0
    return sum(math.comb(n, i) * p**i * (1-p)**(n-i) for i in range(k, n+1))

def diary(days, symptoms, rate, rng):
    out = []
    for _ in range(symptoms):
        on = [False]*days; d = 0
        while d < days:
            if rng.random() < rate:
                for e in range(rng.choice((1,1,2,3))):
                    if d+e < days: on[d+e] = True
                d += 4
            else: d += 1
        out.append(on)
    return out

def onsets(on): return [i for i, v in enumerate(on) if v and (i == 0 or not on[i-1])]

def test(a, b, lo, hi, logged, minev=3):
    window = {d+o for d in a if lo <= d < hi for o in (0, 1) if d+o < hi}
    days = [d for d in range(lo, hi) if d in logged]
    events = [d for d in b if lo <= d < hi and d in logged]
    if not days or len(events) < minev: return 1.0, 0.0, 0.0
    share = sum(1 for d in days if d in window)/len(days)
    hit = sum(1 for d in events if d in window)
    return tail(hit, len(events), share), hit/len(events), share

def run(on, days, pairs, method, logged):
    ev = [onsets(x) for x in on]
    res = []
    for i, j in pairs:
        p, got, share = test(ev[i], ev[j], 0, days, logged)
        res.append((p, i, j))
    if method == 'loose':
        return {(i, j) for p, i, j in res if p < 0.05}
    res.sort(); passed = set()
    for rank, (p, i, j) in enumerate(res):          # Holm
        if p >= 0.05/(len(res)-rank): break
        passed.add((i, j))
    if method == 'strict+halves':
        h = days//2
        def leans(i, j, lo, hi):
            _, got, share = test(ev[i], ev[j], lo, hi, logged, minev=1)
            return got > share
        passed = {(i, j) for i, j in passed if leans(i, j, 0, h) and leans(i, j, h, days)}
    return passed

def trial(rng, days, k, pairs, lift, logging):
    on = diary(days, k, 0.05, rng)
    if lift:                                        # plant: B starts the day after an A onset with this chance
        for d in onsets(on[0]):
            if d+1 < days and rng.random() < lift: on[1][d+1] = True
    logged = set(range(days))
    all_days = set(logged)
    if logging:                                     # she mostly opens the app on bad days
        logged = {d for d in range(days) if rng.random() < (0.9 if any(x[d] for x in on) else 0.2)}
        on = [[v and d in logged for d, v in enumerate(x)] for x in on]
    return on, logged, all_days

def table(title, k, pairs, lift, logging=False, denom='logged', trials=300):
    print(title)
    for months in (3, 6, 12, 24):
        days = months*30
        line = []
        for method in ('loose', 'strict', 'strict+halves'):
            rng = random.Random(1000+months)
            false = anyfalse = found = 0
            for _ in range(trials):
                on, logged, all_days = trial(rng, days, k, pairs, lift, logging)
                got = run(on, days, pairs, method, logged if denom == 'logged' else all_days)
                wrong = got - ({(0, 1)} if lift else set())
                if lift: wrong -= {(1, 0)}
                false += len(wrong); anyfalse += bool(wrong); found += (0, 1) in got
            text = f"{method}: {false/trials:5.2f} false, {100*anyfalse/trials:3.0f}% of women shown one"
            if lift: text += f", true one found {100*found/trials:3.0f}%"
            line.append(text)
        print(f"  {months:2d} months | " + " | ".join(line))

every = list(itertools.permutations(range(12), 2))  # 132
listed = [(0, 1)] + [(i, i+1) for i in range(1, 11)] + [(i, i+2) for i in range(0, 9)]  # 20
table("A. nothing real, 132 pairs, she logs every day", 12, every, 0)
table("B. nothing real, 132 pairs, she logs mostly on bad days, days counted = all days", 12, every, 0, True, 'all')
table("C. same, days counted = days she logged", 12, every, 0, True, 'logged')
table("D. one real link (B follows A half the time), 132 pairs", 12, every, 0.5)
table("E. the same link, 20 listed pairs", 12, listed, 0.5)
table("F. a weaker link (3 times in 10), 20 listed pairs", 12, listed, 0.3)


# ---- the same search run again every month ----
for name, pairs in (('132 pairs', list(itertools.permutations(range(12), 2))), ('20 listed pairs', [(0,1)]+[(i,i+1) for i in range(1,11)]+[(i,i+2) for i in range(0,9)])):
    for method in ('loose', 'strict+halves'):
        rng = random.Random(7); once = ever = 0; n = 200
        for _ in range(n):
            days = 720
            on = diary(days, 12, 0.05, rng)
            seen = False
            for upto in range(90, days+1, 30):
                got = run([x[:upto] for x in on], upto, pairs, method, set(range(upto)))
                seen |= bool(got)
            ever += seen; once += bool(got)
        print(f"{name:16s} {method:14s} run once at 24 months: {100*once/n:3.0f}%   run monthly from month 3: {100*ever/n:3.0f}%")
