"""Runs the addon on a real Bedrock Dedicated Server.

    BDS_DIR=path/to/bedrock-server python3 tests/server/run.py scaling carving   # in-game suites
    BDS_DIR=path/to/bedrock-server python3 tests/server/run.py --load            # the pack exactly as shipped

Suites run inside a temporary copy of the pack, because dynamic properties are private to each pack."""
import json, os, re, shutil, struct, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); BDS = os.path.abspath(os.environ["BDS_DIR"])

def nbt(text): b = text.encode(); return struct.pack("<H", len(b)) + b
def enable_experiments(level_dat, names):
    raw = open(level_dat, "rb").read(); version, size = struct.unpack("<II", raw[:8]); body = raw[8:8 + size]; head = b"\x0a" + nbt("experiments")
    fresh = head + b"".join(b"\x01" + nbt(n) + b"\x01" for n in ["experiments_ever_used", "saved_with_toggled_experiments", *names]) + b"\x00"; at = body.find(head)
    if at >= 0:
        end = at + len(head)
        while body[end]: end += 3 + struct.unpack("<H", body[end + 1:end + 3])[0] + 1
        body = body[:at] + fresh + body[end + 1:]
    else: body = body[:3] + fresh + body[3:]
    open(level_dat, "wb").write(struct.pack("<II", version, len(body)) + body)

class Server:
    """A private copy of the server settings, sharing its big read-only folders by link."""
    def __init__(self, port):
        self.dir = tempfile.mkdtemp(prefix="scale-shift-")
        for f in os.listdir(BDS):
            if f not in ("worlds", "server.properties", "development_behavior_packs"): os.symlink(f"{BDS}/{f}", f"{self.dir}/{f}")
        wanted = {"level-name": "test", "online-mode": "false", "allow-list": "false", "allow-cheats": "true", "content-log-console-output-enabled": "true", "enable-lan-visibility": "false", "level-type": "FLAT",
                  "server-port": port, "server-portv6": port + 1, "persistent-ticking-area-max-count": 100, "persistent-ticking-area-max-chunks": 2000, "server-performance-warning-threshold-ms": 5000}
        lines = [l for l in open(f"{BDS}/server.properties") if l.split("=")[0] not in wanted]
        open(f"{self.dir}/server.properties", "w").writelines(lines + [f"\n{k}={v}" for k, v in wanted.items()])
    def run(self, until, timeout):
        p = subprocess.Popen(["./bedrock_server"], cwd=self.dir, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, "LD_LIBRARY_PATH": "."}, text=True, errors="replace")
        lines, done = [], threading.Event()
        def read():
            for l in p.stdout:
                lines.append(l.rstrip())
                if until in l: done.set()
            done.set()
        t = threading.Thread(target=read, daemon=True); t.start(); done.wait(timeout)
        if until == "Server started": time.sleep(4)
        try: p.stdin.write("stop\n"); p.stdin.flush(); p.wait(20)
        except Exception: p.kill()
        t.join(3); return lines
    def install(self, bp, rp, experiments):
        world = f"{self.dir}/worlds/test"
        for kind, pack in (("behavior", bp), ("resource", rp)):
            shutil.copytree(pack, f"{world}/{kind}_packs/pack", dirs_exist_ok=True); h = json.load(open(f"{pack}/manifest.json"))["header"]
            json.dump([{"pack_id": h["uuid"], "version": h["version"]}], open(f"{world}/world_{kind}_packs.json", "w"))
        if experiments: enable_experiments(f"{world}/level.dat", ["gametest"])
    def close(self): shutil.rmtree(self.dir, ignore_errors=True)

def test_pack(suite):
    out = tempfile.mkdtemp(prefix="scale-shift-bp-"); shutil.copytree(f"{ROOT}/BP", out, dirs_exist_ok=True)
    m = json.load(open(f"{out}/manifest.json"))
    m["dependencies"] = [d for d in m["dependencies"] if "module_name" not in d] + [{"module_name": n, "version": v} for n, v in (("@minecraft/server", "2.13.0-beta"), ("@minecraft/server-ui", "2.5.0-beta"), ("@minecraft/server-gametest", "1.0.0-beta"))]
    json.dump(m, open(f"{out}/manifest.json", "w")); os.makedirs(f"{out}/scripts/test")
    shutil.copy(f"{HERE}/kit.js", f"{out}/scripts/test/kit.js"); shutil.copy(f"{HERE}/suites/{suite}.js", f"{out}/scripts/test/suite.js")
    with open(f"{out}/scripts/main.js", "a") as f: f.write('\nimport { world as testWorld } from "@minecraft/server";\nimport { run as runSuite } from "./test/kit.js";\nimport { cases } from "./test/suite.js";\ntestWorld.afterEvents.worldLoad.subscribe(() => runSuite(cases));\n')
    return out

NOISE = re.compile(r"TELEMETRY|elemetry|======|^\s*$|INFO\]\s*$|signaling")
def go(name, port):
    s = Server(port); bp = f"{ROOT}/BP" if name == "--load" else test_pack(name)
    try:
        s.run("Server started", 30); s.install(bp, f"{ROOT}/RP", name != "--load")
        log = s.run("Server started" if name == "--load" else "ALLDONE", int(os.environ.get("TEST_TIMEOUT", 80)))
        if any("] T AGAIN" in l for l in log): log = [l for l in log if "ALLDONE" not in l] + s.run("ALLDONE", 60) # the suite wants to see the world after a restart
    finally: s.close()
    if name != "--load": shutil.rmtree(bp)
    text = [l for l in log if not NOISE.search(l)]
    problems = [l for l in text if re.search(r"ERROR|WARN", l) and "] T " not in l]
    results = [l.split("] T ", 1)[1] for l in text if "] T " in l]
    failed = any(r.startswith("FAIL") for r in results) or (name != "--load" and not any(r.startswith("RESULT") for r in results)) or not any("Server started" in l for l in text)
    return name, results, problems, failed or bool(problems)

if __name__ == "__main__":
    from concurrent.futures import ThreadPoolExecutor
    names = sys.argv[1:] or ["--load"] + sorted(f[:-3] for f in os.listdir(f"{HERE}/suites"))
    code = 0
    with ThreadPoolExecutor(min(4, max(1, (os.cpu_count() or 2) - 1))) as pool:
        for name, results, problems, failed in pool.map(lambda a: go(a[1], 19200 + 10 * a[0]), enumerate(names)):
            print(f"\n=== {name}: {'FAILED' if failed else 'ok'}"); print("\n".join("  " + r[:1000] for r in results))
            groups = {}
            for p in problems:
                short = re.sub(r"^\[[^\]]*?(\w+)\]", r"\1", p); groups.setdefault(re.sub(r"scaleshift:\w+|[\w/]+\.json|\d+", "#", short), []).append(short)
            if problems: print(f"  --- {len(problems)} content log lines"); print("\n".join(f"  x{len(g)} {g[0][:330]}" for g in list(groups.values())[:25]))
            code |= failed or bool(problems)
    sys.exit(code)
