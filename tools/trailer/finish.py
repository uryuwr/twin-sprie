"""按 --plan 生成的时间线串行剪辑。运行前先用 mix.py 生成同目录 mix.wav。"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parents[2]
FONT = "work/fonts_src"
SERIF = f"{FONT}/NotoSerifSC-SemiBold.otf"
SANS = f"{FONT}/NotoSansSC-Medium.otf"
WIDTH, HEIGHT = 1920, 1080


def encode(ff, *args):
    subprocess.run([ff, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
                    "-filter_threads", "2", "-filter_complex_threads", "4", *args],
                   cwd=ROOT, check=True)


def text_layer(text, font, size, x, y, color, alpha="1"):
    # 文案写在剪辑表里。保留中文标点，转义滤镜字符串的 ASCII 特殊字符。
    text = text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "’")
    return (f"drawtext=fontfile={font}:text='{text}':expansion=none:fontsize={size}:"
            f"fontcolor={color}:x={x}:y={y}:alpha='{alpha}'")


def caption_filters(shot, timeline):
    filters = []
    for cue in [*timeline["subs"], *timeline["cards"]]:
        start = cue["t"] - shot["start"]
        stop = start + cue["dur"]
        if start >= shot["dur"] or stop <= 0:
            continue
        text = re.sub("<[^>]*>", "", cue.get("text") or cue["html"])
        # 同一句跨镜时沿用全片淡入淡出进度，切镜不让字重新闪现。
        alpha = f"clip(min((t-({start:.5f}))/0.15,(({stop:.5f})-t)/0.20),0,1)"
        card = cue.get("kind") == "card"
        filters.append(text_layer(text, SERIF, 43 if card else 37, "(w-tw)/2",
                                  "1033-th/2", "0xf1d59a" if card else "0xf5efe2", alpha))
    return filters


def shot_filters(shot, timeline):
    filters = ["setpts=PTS-STARTPTS"]
    if "holdWindow" in shot:
        start, stop = shot["holdWindow"]
        filters.extend([f"select='not(between(t,{start},{stop}))'", f"fps={timeline['fps']}"])
    if "crop" in shot:
        x, y, w, h = shot["crop"]
        filters.append(f"crop={w}:{h}:{x}:{y}")
    filters += ["scale=1728:972:flags=lanczos:out_color_matrix=bt709",
                "setsar=1", "format=yuv420p", "pad=1920:1080:96:16:0x171b32",
                "drawbox=x=94:y=14:w=1732:h=976:color=0xc5aa78@0.85:t=2",
                "drawbox=x=96:y=1032:w=34:h=2:color=0x78ccd9:t=fill",
                "drawbox=x=136:y=1032:w=12:h=2:color=0xe0ae74:t=fill",
                text_layer("第一幕", SANS, 23, 166, "1033-th/2", "0xdac9a8"),
                text_layer("实机画面 · 开发中", SANS, 21, "w-96-tw", "1033-th/2", "0xc5c4c8")]
    filters.extend(caption_filters(shot, timeline))
    if shot.get("fadeIn"):
        filters.append(f"fade=in:st=0:d={shot['fadeIn']}")
    return ",".join(filters)


def ending_art(ff, plan, dest):
    # 首领战双人切入的定格，叠同版主菜单实拍的字标与星丝。
    combo = next(s for s in plan["segs"] if s["key"] == "combo")
    meta = json.loads(Path(combo["file"]).with_suffix(".json").read_text("utf-8"))
    still = dest.with_name("duo.png")
    encode(ff, "-threads", "2", "-ss", str(meta["marks"]["comboCut"] + 0.46),
           "-i", combo["file"], "-frames:v", "1", "-threads", "2", still)
    base = Image.open(still).convert("RGB").resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
    shade = Image.new("L", (1, HEIGHT))
    shade.putdata([int(255 * (.06 + .92 * min(1, max(0, (y - 315) / 660)) ** 1.15))
                   for y in range(HEIGHT)])
    base.paste((17, 21, 43), (0, 0, WIDTH, HEIGHT), shade.resize(base.size))
    home = ROOT.parent / "doc/twin-spire/ui/星途Logo_v1/home_b.jpg"
    ink = Image.open(home).convert("RGB").crop((1083, 43, 1334, 181))
    alpha = ImageOps.grayscale(ink).point(lambda v: min(255, max(0, (v - 65) * 3)))
    ink.putalpha(alpha)
    ink = ink.resize((452, 248), Image.Resampling.LANCZOS)
    base.paste(ink, ((WIDTH - ink.width) // 2, 602), ink)
    draw = ImageDraw.Draw(base)
    for label, xy, size, font, fill in [
        (plan["end"]["slogan"], (960, 895), 44, SERIF, "#f6eddd"),
        (plan["end"]["demo"], (960, 982), 23, SANS, "#c7c5ca"),
    ]:
        draw.text(xy, label, anchor="mm", font=ImageFont.truetype(str(ROOT / font), size), fill=fill)
    base.save(dest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timeline", type=Path)
    parser.add_argument("ffmpeg", type=Path)
    parser.add_argument("--output", type=Path, help="另存复剪版本")
    args = parser.parse_args()
    plan = json.loads(args.timeline.read_text("utf-8"))
    work = args.timeline.resolve().parent
    dest = args.output.resolve() if args.output else Path(plan["out"])
    if dest.exists():
        raise FileExistsError(f"目标已有成片，请先核对归属：{dest}")
    fps = plan["fps"]
    ff = args.ffmpeg.resolve()
    segments = []
    encoder = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-threads", "4",
               "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709",
               "-color_trc", "bt709", "-r", str(fps), "-video_track_timescale", "60000"]
    for shot in plan["segs"]:
        out = work / (shot["key"] + ".mp4")
        frames = round(shot["dur"] * fps)
        print(f"{shot['key']}  {frames} 帧", flush=True)
        encode(ff, "-threads", "2", "-ss", str(shot["in"]), "-i", shot["file"],
               "-vf", shot_filters(shot, plan), "-frames:v", str(frames), *encoder, out)
        segments.append((out, frames))
    end_png, end_clip = work / "end.png", work / "end.mp4"
    ending_art(ff, plan, end_png)
    end_len = plan["end"]["dur"]
    encode(ff, "-threads", "1", "-framerate", str(fps), "-loop", "1", "-i", end_png,
           "-vf", f"scale=1920:1080:out_color_matrix=bt709,fade=in:st=0:d=0.35,fade=out:st={end_len-0.55}:d=0.55",
           "-frames:v", str(round(end_len * fps)), *encoder, end_clip)
    segments.append((end_clip, round(end_len * fps)))
    listing = work / "segments.ffconcat"
    listing.write_text("ffconcat version 1.0\n" + "".join(
        f"file '{p.name}'\nduration {n/fps:.9f}\n" for p, n in segments), encoding="utf-8")
    staged = work / "master.mp4"
    encode(ff, "-f", "concat", "-safe", "1", "-i", listing, "-i", work / "mix.wav",
           "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
           "-af", "loudnorm=I=-16:TP=-2.6:LRA=11,aresample=48000,asetpts=N/SR/TB", "-c:a", "aac",
           "-b:a", "192k", "-threads", "4", "-movflags", "+faststart", staged)
    # 工作区和交付目录在同一卷。Windows rename 在目标已存在时失败。
    os.rename(staged, dest)
    print(dest, flush=True)


if __name__ == "__main__":
    main()
