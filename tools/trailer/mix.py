# 「星途」宣传片混音：把录制时截下的游戏音频（音效缓冲 + 配乐循环）按剪辑后的时间线原样回放，混成一条立体声 wav。
# 用法：python tools/trailer/mix.py <spec.json> <out.wav>
# spec = { "sr": 48000, "dur": 秒,
#          "music": [{ "file", "t", "len", "fadeIn", "fadeOut", "gain", "off" }],          # 循环曲目：从 off 秒起循环铺满 len 秒
#          "sfx":   [{ "file", "t", "gain", "pan", "rate", "off", "maxLen", "fadeOut" }] }   # 一次性声音：从缓冲 off 秒起播，最多 maxLen 秒
# 母线：软削波（tanh 膝点 0.8）；响度由 ffmpeg loudnorm 统一。依赖 numpy + scipy（墨途工具链同款）。
import json, sys, wave
import numpy as np
from scipy.signal import resample_poly
from math import gcd

def load(path, cache={}):
    if path in cache:
        return cache[path]
    with wave.open(path, 'rb') as w:
        n, sr, k = w.getnchannels(), w.getframerate(), w.getnframes()
        a = np.frombuffer(w.readframes(k), dtype='<i2').astype(np.float32) / 32767.0
    a = a.reshape(-1, n)
    if n == 1:
        a = np.repeat(a, 2, axis=1)
    cache[path] = (a[:, :2].copy(), sr)
    return cache[path]

def to_sr(a, sr, out_sr, rate=1.0):
    # 变速（playbackRate）= 把采样率当成 sr*rate 再重采样到 out_sr（音高跟着变，与 Web Audio 一致）
    src = int(round(sr * rate))
    if src == out_sr:
        return a
    g = gcd(src, out_sr)
    return resample_poly(a, out_sr // g, src // g, axis=0).astype(np.float32)

def pan_gains(p):
    p = max(-1.0, min(1.0, p))
    x = (p + 1) / 2 * np.pi / 2
    return np.cos(x) * np.sqrt(2), np.sin(x) * np.sqrt(2)

def env(n, sr, fi, fo):
    e = np.ones(n, dtype=np.float32)
    a, b = int(fi * sr), int(fo * sr)
    if a > 0:
        e[:min(a, n)] = np.linspace(0, 1, min(a, n), dtype=np.float32)
    if b > 0:
        e[max(0, n - b):] *= np.linspace(1, 0, n - max(0, n - b), dtype=np.float32)
    return e

def main(spec_path, out):
    S = json.load(open(spec_path, encoding='utf8'))
    sr = int(S.get('sr', 48000))
    N = int(S['dur'] * sr) + 1
    mix = np.zeros((N, 2), dtype=np.float32)
    rs = {}
    def get(path, rate=1.0):
        k = (path, round(rate, 4))
        if k not in rs:
            a, s0 = load(path)
            rs[k] = to_sr(a, s0, sr, rate)
        return rs[k]
    for m in S.get('music', []):
        a = get(m['file'])
        n = int(m['len'] * sr)
        off = int(m.get('off', 0) * sr) % max(1, len(a))
        reps = (off + n) // len(a) + 2
        seg = np.tile(a, (reps, 1))[off:off + n]
        seg = seg * env(len(seg), sr, m.get('fadeIn', 0), m.get('fadeOut', 0))[:, None] * m.get('gain', 1.0)
        t0 = int(m['t'] * sr)
        end = min(N, t0 + len(seg))
        if end > t0:
            mix[t0:end] += seg[:end - t0]
    for e in S.get('sfx', []):
        a = get(e['file'], e.get('rate', 1.0))
        o = int(e.get('off', 0) * sr / max(1e-6, e.get('rate', 1.0)))
        seg = a[o:]
        if e.get('maxLen') is not None:
            seg = seg[:int(e['maxLen'] * sr)]
        if len(seg) == 0:
            continue
        seg = seg * env(len(seg), sr, 0, e.get('fadeOut', 0))[:, None]
        gl, gr = pan_gains(e.get('pan', 0))
        g = e.get('gain', 1.0)
        t0 = int(e['t'] * sr)
        if t0 < 0:
            seg = seg[-t0:]
            t0 = 0
        end = min(N, t0 + len(seg))
        if end > t0:
            mix[t0:end, 0] += seg[:end - t0, 0] * g * gl
            mix[t0:end, 1] += seg[:end - t0, 1] * g * gr
    # 母线软削波：0.8 以下线性，以上 tanh 压到 1
    k = 0.8
    over = np.abs(mix) > k
    mix[over] = np.sign(mix[over]) * (k + (1 - k) * np.tanh((np.abs(mix[over]) - k) / (1 - k)))
    peak = float(np.max(np.abs(mix))) if N else 0
    rms = float(np.sqrt(np.mean(mix ** 2))) if N else 0
    pcm = (np.clip(mix, -1, 1) * 32767).astype('<i2')
    with wave.open(out, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())
    print(json.dumps({'out': out, 'sec': round(N / sr, 2), 'peakDb': round(20 * np.log10(max(peak, 1e-9)), 1), 'rmsDb': round(20 * np.log10(max(rms, 1e-9)), 1), 'music': len(S.get('music', [])), 'sfx': len(S.get('sfx', []))}, ensure_ascii=False))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
