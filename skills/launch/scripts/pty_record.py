"""Records one real shell session. Reads a plan (JSON file), writes an asciicast v2 file.

The shell is a real bash on a real pseudo-terminal: keys go in one at a time,
whatever comes back is written down with its time. Nothing is composed here.
"""
import fcntl, json, os, pty, random, re, select, signal, struct, sys, termios, time

plan = json.load(open(sys.argv[1]))
out = open(sys.argv[2], "w", encoding="utf-8")
cols, rows = plan["cols"], plan["rows"]
rng = random.Random(7)

pid, fd = pty.fork()
if pid == 0:
    os.chdir(plan["cwd"])
    os.execvpe(plan["argv"][0], plan["argv"], plan["env"])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

json.dump({"version": 2, "width": cols, "height": rows, "env": {"TERM": "xterm-256color"}}, out)
out.write("\n")
start = None
prompts, codes, buf = 0, [], ""
deadline = time.monotonic() + plan["timeout"]
DONE = re.compile(r"\x1b\]133;D;(\d+)\x07")
tail = b""


def note(kind, data):
    out.write(json.dumps([round(time.monotonic() - start, 4), kind, data], ensure_ascii=False) + "\n")
    out.flush()


def pump(seconds=0.0, until=None):
    """Take in output for a while, or until a condition holds. True if it did."""
    global tail, buf, prompts
    end = time.monotonic() + seconds
    while True:
        if until and until():
            return True
        now = time.monotonic()
        if now >= end:
            return not until
        if now >= deadline:
            fail("the take ran out of time")
        ready, _, _ = select.select([fd], [], [], min(end - now, 0.05))
        if not ready:
            continue
        try:
            data = os.read(fd, 65536)
        except OSError:
            data = b""
        if not data:
            fail("the shell closed before the take was over")
        data = tail + data
        cut = len(data)
        for back in range(1, min(4, len(data)) + 1):  # keep a split character for the next read
            b = data[-back]
            if b & 0xC0 == 0x80:
                continue
            need = 4 if b >= 0xF0 else 3 if b >= 0xE0 else 2 if b >= 0xC0 else 1
            if need > back:
                cut = len(data) - back
            break
        tail, text = data[cut:], data[:cut].decode("utf-8", "replace")
        if start is not None:
            note("o", text)
        buf += text
        prompts += text.count("\x1b]133;A\x07")
        codes.extend(int(c) for c in DONE.findall(text))


def fail(message):
    print(json.dumps({"error": message, "codes": codes[1:], "tail": buf[-2000:]}))
    out.close()
    try:
        os.killpg(pid, signal.SIGKILL)
    except OSError:
        pass
    sys.exit(3)


def wait_prompt(count, seconds):
    if not pump(seconds, lambda: prompts >= count):
        fail("a command did not finish within %gs" % seconds)
    pump(0.05)


KEYS = {"enter": "\r", "tab": "\t", "esc": "\x1b", "up": "\x1b[A", "down": "\x1b[B", "right": "\x1b[C",
        "left": "\x1b[D", "space": " ", "backspace": "\x7f", "ctrl-c": "\x03", "ctrl-d": "\x04"}


def type_text(text, pace):
    for ch in text:
        os.write(fd, ch.encode())
        pump(pace * rng.uniform(0.55, 1.45) * (1.6 if ch == " " else 1))


if not pump(10, lambda: prompts >= 1):
    fail("the shell did not start")
pump(0.25)  # the prompt text itself arrives just after its marker
start = time.monotonic()
note("o", "\x1b[H\x1b[2J" + plan["prompt"])
expected = []
for step in plan["steps"]:
    pace = step.get("pace", 0.055)
    if "mark" in step:
        note("m", step["mark"])
    if "run" in step:
        type_text(step["run"], pace)
        pump(0.28)
        goal = prompts + 1
        os.write(fd, b"\r")
        wait_prompt(goal, step.get("timeout", 60))
        expected.append(step.get("exit", 0))
    if "type" in step:
        type_text(step["type"], pace)
    if "key" in step:
        os.write(fd, KEYS[step["key"]].encode())
    if "expect" in step:
        want, at = re.compile(step["expect"]), len(buf)
        if not pump(step.get("timeout", 60), lambda: want.search(buf[at:])):
            fail("never saw %r" % step["expect"])
    if "wait" in step:
        pump(step["wait"])
pump(0.2)
length = round(time.monotonic() - start, 4)
note("m", "end")
out.close()
ran = codes[1:]  # the first report is the shell starting
print(json.dumps({"codes": ran, "expected": expected, "duration": length, "tail": buf[-2000:]}))
try:
    os.killpg(pid, signal.SIGHUP)
except OSError:
    pass
