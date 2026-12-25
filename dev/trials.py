"""Builds js/cad/trials.js from the 15 Tracker exports (t in s, y in m).

    py -3 dev/trials.py "C:\\path\\to\\data_files"

Per trial: depth = -y, outliers dropped (rolling median, 3 scaled MADs), a monotonic (isotonic) fit because
the robot only sinks, depth zeroed at the start of the fit, then a 5 s moving average that keeps both ends.
The final depths are checked against the table in the lab figure before anything is written."""
import json, os, statistics as st, sys
from bisect import bisect_left, insort

FILE = {'short': 'short_fin', 'regular': 'regular_design', 'long': 'long_fin'}
LAB = {'short': [5.69, 5.27, 4.88, 4.08, 4.42], 'regular': [5.87, 4.78, 3.16, 3.25, 4.32], 'long': [2.67, 1.96, 1.93, 2.10, 2.84]}
LAB_MM = {'short': [153.4, 142.2, 131.6, 110.1, 119.2], 'regular': [158.5, 129.0, 85.3, 87.8, 116.5], 'long': [72.0, 52.9, 52.1, 56.7, 76.6]}
BL, DT, END, SMOOTH = 27.0, 2, 300, 2.5


def load(path):
    t, d = [], []
    for line in open(path):
        c = [x.strip() for x in line.split(',')]
        try: a, b = float(c[0]), -1000 * float(c[1])
        except (ValueError, IndexError): continue          # headers and frames Tracker lost
        t.append(a); d.append(b)
    return t, d


def rolling_median(x, w):
    h, win, out = w // 2, sorted(x[:w // 2]), []
    for i in range(len(x)):
        if i + h < len(x): insort(win, x[i + h])
        if i - h - 1 >= 0: win.pop(bisect_left(win, x[i - h - 1]))
        m = len(win); out.append(win[m // 2] if m % 2 else (win[m // 2 - 1] + win[m // 2]) / 2)
    return out


def drop_outliers(t, d, w=31):
    dev = [abs(a - b) for a, b in zip(d, rolling_median(d, w))]
    lim = [3 * 1.4826 * max(m, 0.05) for m in rolling_median(dev, w)]
    keep = [i for i in range(len(d)) if dev[i] <= lim[i]]
    return [t[i] for i in keep], [d[i] for i in keep]


def monotonic(y):                                          # pool adjacent violators
    v, n = [], []
    for a in y:
        v.append(a); n.append(1)
        while len(v) > 1 and v[-2] > v[-1]:
            b, k = v.pop(), n.pop(); v[-1] = (v[-1] * n[-1] + b * k) / (n[-1] + k); n[-1] += k
    return [a for a, k in zip(v, n) for _ in range(k)]


def sample(t, y, q):
    j = min(max(bisect_left(t, q), 1), len(t) - 1)
    f = min(1, max(0, (q - t[j - 1]) / (t[j] - t[j - 1])))
    return y[j - 1] + (y[j] - y[j - 1]) * f


def run(path):
    t, d = drop_outliers(*load(path))
    m = monotonic(d); m = [a - m[0] for a in m]
    out = []
    for q in range(0, END + 1, DT):
        w = min(SMOOTH, q, END - q)                        # the window closes at the ends, so 0 s and 300 s stay exact
        out.append(st.mean(sample(t, m, q + w * k / 10) for k in range(-10, 11)) / BL)
    return out


src = sys.argv[1]
runs = {k: [run(os.path.join(src, f'{f}_{i}.txt')) for i in range(1, 6)] for k, f in FILE.items()}
for k in runs:
    print(f'{k:8s}', ' '.join(f'{r[-1]:.3f}/{w:.2f}' for r, w in zip(runs[k], LAB[k])), f' mean {st.mean(r[-1] for r in runs[k]):.3f} sd {st.stdev(r[-1] for r in runs[k]):.3f}')
    assert all(abs(r[-1] - w) < 0.012 for r, w in zip(runs[k], LAB[k])), 'does not match the lab table'
    assert all(abs(r[-1] * BL - w) < 0.35 for r, w in zip(runs[k], LAB_MM[k])), 'does not match the lab table in mm'
    assert all(b >= a - 1e-9 for r in runs[k] for a, b in zip(r, r[1:]))

data = {
    'dt': DT, 'bl': BL,
    'mm': {k: round(st.mean(v)) for k, v in LAB_MM.items()},
    'mean': {k: [round(st.mean(c), 3) for c in zip(*v)] for k, v in runs.items()},
    'runs': {k: [[round(x, 2) for x in r] for r in v] for k, v in runs.items()},
    'final': LAB, 'finalMm': LAB_MM,
    'avg': {k: [round(st.mean(v), 2), round(st.stdev(v), 2)] for k, v in LAB.items()},
    'avgMm': {'short': [131.3, 17.4], 'regular': [115.4, 30.5], 'long': [62.1, 11.4]},      # as printed in the lab table
}
out = os.path.join(os.path.dirname(__file__), '..', 'js', 'cad', 'trials.js')
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    f.write('/* Depth (body-lengths) every 2 s for 300 s: five runs per design and their mean, from my Tracker exports.\n'
            '   Built by dev/trials.py. Final depths are the ones in my lab table, which the fit reproduces. */\n'
            'LG.trials = ' + json.dumps(data, separators=(',', ':')) + ';\n')
print('avg', data['avg'], 'mm', data['mm'], os.path.getsize(out), 'bytes')
