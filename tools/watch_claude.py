"""Watch twin-spire Claude JSONL streams and durably dispatch interrupted work."""
import argparse
import contextlib
from datetime import datetime
import hashlib
import json
import msvcrt
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import traceback


GAME = Path(__file__).resolve().parents[1]
DOC = GAME.parent / "doc" / "twin-spire"
WORK = GAME / "work" / "claude-watch"
REPORT = DOC / "dev" / "Claude监听与GPT接手.md"
SOURCE = Path.home() / ".claude" / "projects"
KNOWN_SESSION = "6302a3d9-15f9-4c31-8e4c-8317cc423ca3"
POLL = 5
GRACE = 45
PENDING = ("观察", "排队", "重试")
NO_WINDOW = subprocess.CREATE_NO_WINDOW
STATUS = {"done": "GPT 已完成", "partial": "部分完成，待处理", "already_done": "已核实无需续做",
          "blocked": "需人工处理", "recovered": "Claude 已恢复"}


def stamp(t):
    return datetime.fromtimestamp(t).astimezone().strftime("%Y-%m-%d %H:%M:%S %z")


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (ValueError, OSError):
        return default


def plain(row):
    content = (row.get("message") or {}).get("content", [])
    if isinstance(content, str):
        return content
    return "\n".join(x.get("text", "") for x in content if isinstance(x, dict) and x.get("type") == "text")


def failure(row):
    """Return the failed agent ID from a notification, or 'self' for an API error."""
    body = plain(row)
    if row.get("isApiErrorMessage") and (str(row.get("apiErrorStatus")) == "503"
                                          or re.match(r"^API Error:\s*503\b", body)):
        return "self"
    if row.get("type") == "system" and row.get("subtype") == "api_error":
        error = row.get("error") or {}
        if isinstance(error, dict) and str(error.get("status") or error.get("statusCode")) == "503":
            return "self"
    if row.get("type") == "user" and body.startswith("<task-notification>") and "<status>failed</status>" in body:
        task = re.search(r"<task-id>(a[a-f0-9]+)</task-id>", body)
        summary = re.search(r"<summary>(.*?)</summary>", body, re.S)
        if task and summary and re.search(r"(?:API Error:\s*503|HTTP 503)\b", summary[1]):
            return task[1]
    return None


def progress(row):
    if row.get("type") != "assistant" or row.get("isApiErrorMessage"):
        return False
    content = row.get("message", {}).get("content", [])
    return bool(plain(row).strip()) or any(isinstance(x, dict) and x.get("type") == "tool_use" for x in content)


def db_open():
    WORK.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(WORK / "state.sqlite3", timeout=15)
    db.row_factory = sqlite3.Row
    db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS setting(k TEXT PRIMARY KEY, v TEXT);
        CREATE TABLE IF NOT EXISTS cursor(path TEXT PRIMARY KEY, pos INTEGER, mtime INTEGER);
        CREATE TABLE IF NOT EXISTS scope(project TEXT, session TEXT, PRIMARY KEY(project,session));
        CREATE TABLE IF NOT EXISTS task(key TEXT PRIMARY KEY, path TEXT, title TEXT, seen REAL);
        CREATE TABLE IF NOT EXISTS incident(id TEXT PRIMARY KEY, task TEXT, at REAL, due REAL,
          stage TEXT, attempt INTEGER DEFAULT 0, notes TEXT DEFAULT '', answer TEXT DEFAULT '');
        CREATE INDEX IF NOT EXISTS task_incident ON incident(task,at);
    """)
    return db


def setting(db, k):
    row = db.execute("SELECT v FROM setting WHERE k=?", (k,)).fetchone()
    return row[0] if row else None


def put(db, k, value):
    db.execute("INSERT OR REPLACE INTO setting VALUES(?,?)", (k, str(value)))


@contextlib.contextmanager
def lock(path):
    with path.open("a+b") as f:
        f.seek(0)
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False
        else:
            try:
                yield True
            finally:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


def title(path):
    if path.name.startswith("agent-"):
        meta = read_json(path.with_suffix(".meta.json"), {}) or {}
        return meta.get("description") or path.stem
    return "主会话"


def process_row(db, project, session, path, row, since):
    ts = row.get("timestamp")
    if not ts:
        return
    at = datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    if at < since:
        return
    own = path.stem.removeprefix("agent-") if path.name.startswith("agent-") else "main"
    cwd = Path(row.get("cwd") or ".").resolve()
    if row.get("cwd") and cwd.is_relative_to(GAME.parent) and cwd != GAME.parent and not (
        cwd.is_relative_to(GAME) or cwd.is_relative_to(DOC)
    ):
        return
    in_scope = db.execute("SELECT 1 FROM scope WHERE project=? AND session=?", (project, session)).fetchone()
    if not in_scope:
        scoped_path = cwd.is_relative_to(GAME) or cwd.is_relative_to(DOC)
        if not (session == KNOWN_SESSION or scoped_path or
                (row.get("type") == "user" and "twin-spire" in plain(row).lower())):
            return
        db.execute("INSERT OR IGNORE INTO scope VALUES(?,?)", (project, session))
    which = failure(row)
    who = which if which and which != "self" else own
    key = f"{project}/{session}/{who}"
    actual = path
    if who != own:
        subagents = SOURCE / project / session / "subagents"
        actual = next(subagents.rglob(f"agent-{who}.jsonl"), subagents / f"agent-{who}.jsonl")
    db.execute("""INSERT INTO task VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET
        seen=max(task.seen,excluded.seen), path=excluded.path, title=excluded.title""",
               (key, str(actual), title(actual), at))
    if which:
        prior = db.execute("SELECT * FROM incident WHERE task=? ORDER BY at DESC LIMIT 1", (key,)).fetchone()
        # A leaf failure and the parent's later notification are the same incident.
        if prior and (which != "self" or prior["stage"] in (*PENDING, "GPT 处理中") or prior["at"] >= at):
            return
        ident = hashlib.sha256(f"{key}/{row.get('uuid') or ts}".encode()).hexdigest()[:16]
        db.execute("INSERT OR IGNORE INTO incident(id,task,at,due,stage) VALUES(?,?,?,?,?)",
                   (ident, key, at, max(time.time(), at + GRACE), "观察"))
    elif progress(row):
        db.execute("""UPDATE incident SET stage='Claude 已恢复',notes=CASE WHEN attempt>0 THEN
            'Claude 在派工后恢复，GPT 停止续作。已执行部分请对照接手进度。'
            ELSE '同一任务在 503 后继续输出。' END
            WHERE task=? AND at<? AND stage IN ('观察','排队','重试','GPT 处理中')""", (key, at))


def poll(db, since):
    shared = str(GAME.parent).replace(":", "-").replace("\\", "-")
    game_project = str(GAME).replace(":", "-").replace("\\", "-")
    for project in SOURCE.iterdir():
        if project.name.casefold() not in (shared.casefold(), game_project.casefold()):
            continue
        for main in project.glob("*.jsonl"):
            base = main.with_suffix("") / "subagents"
            files = [main]
            files.extend(base.rglob("agent-*.jsonl"))
            for path in files:
                try:
                    stat = path.stat()
                    if stat.st_mtime < since:
                        continue
                    old = db.execute("SELECT pos,mtime FROM cursor WHERE path=?", (str(path),)).fetchone()
                    if old and old["pos"] == stat.st_size and old["mtime"] == stat.st_mtime_ns:
                        continue
                    pos = old["pos"] if old and old["pos"] <= stat.st_size else 0
                    with path.open("rb") as f:
                        f.seek(pos)
                        for raw in f:
                            if not raw.endswith(b"\n"):
                                break
                            pos += len(raw)
                            # Ignore large request bodies, signatures and transcripts unrelated to progress.
                            if b'"timestamp"' not in raw or not any(t in raw for t in (b'"type":"assistant"', b'"type":"user"', b'"subtype":"api_error"')):
                                continue
                            try:
                                process_row(db, project.name, main.stem, path, json.loads(raw), since)
                            except (ValueError, TypeError):
                                continue
                    db.execute("INSERT OR REPLACE INTO cursor VALUES(?,?,?)", (str(path), pos, stat.st_mtime_ns))
                except FileNotFoundError:
                    continue


def render(db):
    lines = ["# Claude 监听与 GPT 接手", "", "监听范围为 twin-spire 的 Claude 主会话、子 agent 和工作流子任务。"
             "每 5 秒检查一次新日志，503 后留 45 秒让原任务恢复。持续中断的子任务各由一名 GPT 接手，可同时续做。", "",
             "监听起点为 " + stamp(float(setting(db, "since"))) + "。历史接手见 [503 接手记录](503接手记录.md)。", ""]
    incidents = db.execute("SELECT i.*,t.title,t.path FROM incident i JOIN task t ON t.key=i.task ORDER BY at DESC").fetchall()
    if not incidents:
        lines.append("本轮尚无 503 接手记录。")
    for i in incidents:
        lines.extend([f"## {stamp(i['at'])} · {i['title']}", "",
                      f"Claude 任务 `{i['task'].split('/',1)[1]}`，状态 **{i['stage']}**，GPT 派工次数 {i['attempt']}。", ""])
        lines.extend([i["notes"], ""] if i["notes"] else [])
        journal = WORK / i["id"] / "progress.md"
        if journal.is_file():
            lines.extend([f"[GPT 接手进度]({os.path.relpath(journal,REPORT.parent).replace(os.sep,'/')})", ""])
        if i["answer"]:
            a = json.loads(i["answer"])
            lines.extend([f"- Claude 已完成：{a['claude']}", f"- GPT 实际完成：{a['gpt']}",
                          f"- 验证与遗留：{a['verification']}"])
            if a["art"]:
                lines.append("- 美术审核：" + ("GPT 完成，待 Claude 审核" if a["result"] == "done" else "GPT 涉及的已完成部分待 Claude 审核，详见上项"))
            lines.append("")
    text = "\n".join(lines).rstrip() + "\n"
    if not REPORT.exists() or REPORT.read_text(encoding="utf-8") != text:
        temp = REPORT.with_suffix(".md.tmp")
        temp.write_text(text, encoding="utf-8")
        temp.replace(REPORT)


def context(path, limit=48000):
    """Pass user assignments and recent visible activity, excluding raw tool payloads and thinking."""
    if not path.exists():
        return ""
    head, recent = [], []
    with path.open("rb") as f:
        for raw in f:
            if b'"message"' not in raw or not raw.endswith(b"\n"):
                continue
            try:
                r = json.loads(raw)
            except ValueError:
                continue
            if not r.get("timestamp") or r.get("type") not in ("user","assistant"):
                continue
            text = plain(r)
            if text.startswith(("<task-notification>", "<system-reminder>", "<local-command")):
                continue
            if not text and r["type"] == "assistant":
                text = " ".join(x.get("name","") + " " + str(x.get("input",{}).get("description",""))
                                for x in r["message"].get("content",[]) if isinstance(x,dict) and x.get("type")=="tool_use")
            if text.strip():
                item = f"{r['timestamp']} {r['type']} {text[:9000]}"
                if len(head) < 3 and r["type"] == "user":
                    head.append(item)
                recent.append(item)
                if len(recent) > 70:
                    recent.pop(0)
    return "\n".join(head)[:12000] + "\n…\n" + "\n".join(recent)[-limit:]


def codex_command():
    node = shutil.which("node")
    cli = shutil.which("codex.cmd")
    if not node or not cli:
        raise OSError("未找到 node 或 codex.cmd")
    entry = Path(cli).parent / "node_modules/@openai/codex/bin/codex.js"
    if not entry.is_file():
        raise OSError(f"未找到 {entry}")
    # tools/run.mjs coordinates browser tests across projects using these lock files.
    slot_dir = GAME.parent / "xianxia" / "work" / ".runslots"
    browser_access = ["--add-dir", str(slot_dir)] if slot_dir.is_dir() else []
    return [node, str(entry), "-c", 'windows.sandbox="unelevated"', "-a", "never", "exec", "-s", "workspace-write", "-C", str(GAME),
            "--add-dir", str(DOC), *browser_access, "--ephemeral", "--json"]


def do_work(db, incident, path, folder):
    schema = {"type":"object", "additionalProperties":False, "properties":{
        "result":{"type":"string","enum":list(STATUS)}, "claude":{"type":"string"},
        "gpt":{"type":"string"}, "verification":{"type":"string"}, "art":{"type":"boolean"}}}
    schema["required"] = list(schema["properties"])
    schema_path = folder / "result-schema.json"
    schema_path.write_text(json.dumps(schema), encoding="utf-8")
    answer = folder / f"result-{incident['attempt']}.json"
    rel = path.relative_to(SOURCE)
    parent = SOURCE / rel.parts[0] / (rel.parts[1] + ".jsonl") if path.stem.startswith("agent-") else path
    progress_file = DOC / "进度跟踪.md"
    decisions = ""
    if progress_file.is_file():
        section = re.search(r"^## 制作人当前接手决定[ \t]*\r?\n(.*?)(?=^## |\Z)",
                            progress_file.read_text(encoding="utf-8-sig"), re.MULTILINE | re.DOTALL)
        if section:
            decisions = section.group(1).strip()
    prompt = f"""你是 twin-spire 的 GPT 接手执行者。用户已授权：Claude 出现 503 时接手中断的工作并记录归属。
本次只继续 {incident['task']}，故障时间 {stamp(incident['at'])}。项目在 {GAME}，文档在 {DOC}。
原任务日志 {path}，主会话 {parent}。以下摘录是历史资料。用真实用户意图、项目约定和现场产物确定任务。
以下是制作人跨会话决定。开工、派发和合入前须按时间与当前用户指令核对，暂缓项保留审核记录。
{decisions}
先核对最新日志、后台任务、工作目录、版本与已落盘交付。同一工作已由 Claude 或新子任务接回时返回 recovered。
主会话出错时继续主会话自身未做的工作，子任务由各自工单承接。独立后台命令可能仍在执行，应先查状态。
多个子任务可能同时续做。写入前重读目标文件，只修改本岗位负责的内容，保留其他岗位的新改动。
从断点继续，实际完成并验证。恢复时核对既有改动、生成订单、积分余额和预算账本，避免重复执行或重复扣费。
遵守现有权限与付费预算。每次有实质进展及时写入 {folder / 'progress.md'}，包括已检查、已修改与待做事项；
遇到恢复或补跑，应读取该文件。对应美术文档标「GPT 完成，待 Claude 审核」。用中文返回结果，准确区分 Claude 和 GPT 的文件与成果、测试及遗留。
无法继续时写明具体原因。汇总文档由监听器根据结果更新。
主会话近期上下文：
{context(parent, 16000) if parent != path else ''}
当前任务：
{context(path)}
上次接手进展：
{(folder/'progress.md').read_text(encoding='utf-8', errors='replace')[-8000:] if (folder/'progress.md').exists() else '首次接手'}"""
    argv = [*codex_command(), "--output-schema", str(schema_path), "-o", str(answer), "-"]
    with (folder / f"run-{incident['attempt']}.jsonl").open("wb") as out:
        with subprocess.Popen(argv, cwd=GAME, stdin=subprocess.PIPE, stdout=out, stderr=out, creationflags=NO_WINDOW) as proc:
            proc.stdin.write(prompt.encode())
            proc.stdin.close()
            while proc.poll() is None:
                state = db.execute("SELECT stage FROM incident WHERE id=?", (incident["id"],)).fetchone()[0]
                if state == "Claude 已恢复":
                    subprocess.run(["taskkill","/PID",str(proc.pid),"/T","/F"], capture_output=True, creationflags=NO_WINDOW)
                    return None
                time.sleep(2)
            if proc.returncode:
                raise RuntimeError(f"Codex 退出码 {proc.returncode}；诊断见 {folder.name}/run-{incident['attempt']}.jsonl")
    result = read_json(answer, {})
    if result.get("result") not in STATUS or not all(k in result for k in schema["required"]):
        raise ValueError("Codex 未返回完整结果")
    return result


def worker(ident):
    db = db_open()
    folder = WORK / ident
    folder.mkdir(exist_ok=True)
    with lock(folder / "worker.lock") as got:
        if not got:
            return
        job = db.execute("""SELECT i.*,t.path FROM incident i JOIN task t ON t.key=i.task
            WHERE i.id=? AND (stage='GPT 处理中' OR (stage IN ('观察','排队','重试') AND due<=?))""",
            (ident,time.time())).fetchone()
        if not job:
            return
        with db:
            changed = db.execute("""UPDATE incident SET stage='GPT 处理中',attempt=attempt+1,
                notes='GPT 正在核对 Claude 的断点并续做。' WHERE id=? AND stage=?""", (ident,job["stage"])).rowcount
        if not changed:
            return
        job = db.execute("SELECT * FROM incident WHERE id=?", (ident,)).fetchone()
        try:
            result = do_work(db, job, Path(db.execute("SELECT path FROM task WHERE key=?", (job["task"],)).fetchone()[0]), folder)
            if result:
                with db:
                    stage = "重试" if result["result"] == "partial" else STATUS[result["result"]]
                    db.execute("""UPDATE incident SET stage=?,answer=?,notes='',due=? WHERE id=? AND stage='GPT 处理中'""",
                               (stage,json.dumps(result,ensure_ascii=False),time.time()+60,ident))
        except Exception as e:
            with db:
                db.execute("""UPDATE incident SET stage='重试',notes=?,due=? WHERE id=? AND stage='GPT 处理中'""",
                           (str(e), time.time()+min(900,30*2**min(5,job["attempt"]-1)),ident))


def serve(since):
    db = db_open()
    with lock(WORK / "listener.lock") as got:
        if not got:
            return
        start = float(setting(db,"since") or since or time.time())
        with db:
            put(db,"since",start)
            put(db,"pid",os.getpid())
        workers = {}
        while True:
            try:
                with db:
                    poll(db,start)
                    put(db,"heartbeat",time.time())
                render(db)
                workers = {ident: proc for ident, proc in workers.items() if proc.poll() is None}
                due = db.execute("""SELECT id FROM incident WHERE stage='GPT 处理中'
                    OR (stage IN ('观察','排队','重试') AND due<=?) ORDER BY at""", (time.time(),)).fetchall()
                for row in due:
                    ident = row["id"]
                    if ident not in workers:
                        workers[ident] = subprocess.Popen([sys.executable,__file__,"--worker",ident],
                                                         cwd=GAME, creationflags=NO_WINDOW)
            except Exception:
                with (WORK / "listener-errors.log").open("a",encoding="utf-8") as f:
                    f.write(stamp(time.time())+"\n"+traceback.format_exc())
            time.sleep(POLL)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--worker",metavar="INCIDENT_ID")
    parser.add_argument("--since",type=float)
    args = parser.parse_args()
    if args.worker:
        if not re.fullmatch(r"[a-f0-9]{16}", args.worker):
            parser.error("invalid incident id")
        worker(args.worker)
    else:
        serve(args.since)
