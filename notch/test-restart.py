# Changes the screen on an invisible desktop, so Desk Cat starts itself again, then checks that it may still ask for a
# password. Without that, Ubuntu refuses the box and no update can be installed.   Usage: ./desk.sh python3 test-restart.py
import os, subprocess, time
from gi.repository import Gio, GLib

HERE = os.path.dirname(os.path.abspath(__file__)); EXE = os.path.realpath(HERE + "/node_modules/electron/dist/electron")
MARK = "--desk=" + os.environ["XDG_RUNTIME_DIR"] # goes along when it starts again, so it can be told from a real one
bus = Gio.bus_get_sync(Gio.BusType.SESSION); DC = "org.gnome.Mutter.DisplayConfig"
def ask(m, args=None): return bus.call_sync(DC, "/org/gnome/Mutter/DisplayConfig", DC, m, args, None, 0, 8000, None).unpack()
def mine(): # the main process of a Desk Cat on this desktop: not a helper, and not one on the real desktop
    app.poll(); found = [] # poll: clears the closed one away, as the desktop does
    for p in filter(str.isdigit, os.listdir("/proc")):
        try: exe, args = os.readlink(f"/proc/{p}/exe"), open(f"/proc/{p}/cmdline").read()
        except OSError: continue
        if exe == EXE and MARK in args and "--type=" not in args: found.append(int(p))
    return found
def until(is_so, what):
    for _ in range(150):
        got = is_so()
        if got: return got
        time.sleep(.2)
    raise SystemExit("FAILED: " + what)

app = subprocess.Popen([EXE, HERE, "--ozone-platform=x11", "--password-store=basic", MARK], stdout=open(os.environ["HOME"] + "/said", "w"), stderr=subprocess.DEVNULL, start_new_session=True)
until(lambda: "barH" in open(os.environ["HOME"] + "/said").read(), "its window is up"); time.sleep(4); first = until(mine, "it opened")[0]
serial, monitors, _logical, _props = ask("GetCurrentState")
(name, *_), modes, _ = monitors[0]; mode = modes[0]; scale = max(mode[5])
ask("ApplyMonitorsConfig", GLib.Variant("(uua(iiduba(ssa{sv}))a{sv})", (serial, 1, [(0, 0, scale, 0, True, [(name, mode[0], {})])], {})))
print("ok   the screen changed: scale", scale)
second = until(lambda: [p for p in mine() if p != first and first not in mine()], "it started again")[0]
time.sleep(3)
try:
    assert mine() == [second], f"one copy, still open: {mine()}"
    assert "--quiet" in open(f"/proc/{second}/cmdline").read()
    print("ok   it started itself again")
    assert "NoNewPrivs:\t0" in open(f"/proc/{second}/status").read(), "FAILED: it can't ask for a password any more"
    print("ok   it can still ask for a password\nrestart passed")
finally:
    for p in mine(): os.kill(p, 15)
