# The phone test of the AIgorithmic Butterfly Effect: what a real phone does to the sound when its screen goes dark.
#
# Not a part of the work, and no stand-in: this drives the real page in Chrome on a real Android phone that is plugged into
# a computer with USB debugging on. Standard library only. See AGENTS.md, "Seen on the phone" (12 December 2026).
#
#   1. Copy this file into an empty folder on the computer (on the author's drive: _ABE_workspace/phone_test/, with
#      "Start the phone test.bat", which finds Python and starts it again whenever this file is replaced).
#   2. python3 tools/dark/phone_plans.py <that folder>/plan.json      (or write a plan by hand: the steps are in Run.step)
#   3. python phone_test.py     It finds adb (or fetches Google's platform-tools), waits for the phone, and does what
#      plan.json says: one plan, or a "queue" of them. What it saw goes into out/<plan id>/ : result.json (every step and
#      every sample), events.json (what Chrome's debugger reported of the page: media, network, console), notebook_*.txt
#      (the page's own notebook, see #log), logcat.txt (Android's log, filtered) and raw.zip (every dumpsys, whole).
#   4. A page that is not published yet: put its index.html into site/ beside this file. The phone reaches it at
#      http://localhost:8377/ (adb reverse); everything else of the site is fetched from the live one.
#
# It talks to the phone through adb, and to the page through Chrome's own remote debugging (the same thing chrome://inspect
# uses; close that tab first, it holds the cable). It has a fixed list of things it can do: open the work in Chrome on the
# phone, press things in that page, switch the phone's screen off and on, send a media key, wait, and read what Android says
# about sound (dumpsys, logcat). It cannot unlock a phone: it beeps and asks. It sends nothing anywhere.
# If this file itself is replaced while it runs, it ends with code 7 and the .bat starts the new one.
import base64, hashlib, http.server, io, json, os, re, shutil, socket, struct, subprocess, sys, threading, time, traceback
import urllib.error, urllib.parse, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SITE_DIR = os.path.join(HERE, 'site')            # a page not yet published, served to the phone at http://localhost:8377/
PLAN = os.path.join(HERE, 'plan.json')
STATUS = os.path.join(HERE, 'status.json')
LIVE = 'https://ranaji10.github.io/aigorithmic-butterfly-effect/'
PKG, SOCK, DPORT, SPORT = 'com.android.chrome', 'chrome_devtools_remote', 9333, 8377
TOOLS = os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~'), 'abe-tools')
ADB_ZIP = {'win32': 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip',
           'darwin': 'https://dl.google.com/android/repository/platform-tools-latest-darwin.zip',
           'linux': 'https://dl.google.com/android/repository/platform-tools-latest-linux.zip'}
ME = os.path.abspath(__file__)
MY_MTIME = os.path.getmtime(ME)
ADB = None
LOGLINES = []
LOCK = threading.Lock()


def say(*a):
    s = time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a)
    with LOCK:
        LOGLINES.append(s)
    try:
        print(s, flush=True)
    except Exception:
        print(s.encode('ascii', 'replace').decode(), flush=True)


def beep(n=2):
    for _ in range(n):
        try:
            sys.stdout.write('\a'); sys.stdout.flush()
        except Exception:
            pass
        time.sleep(0.25)


def status(**kw):
    kw['alive'] = time.strftime('%Y-%m-%d %H:%M:%S')
    kw['script'] = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(MY_MTIME))
    kw['tail'] = LOGLINES[-25:]
    try:
        tmp = STATUS + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(kw, f, indent=1)
        os.replace(tmp, STATUS)
    except Exception:
        pass


# ---------------------------------------------------------------- adb
def find_adb():
    exe = 'adb.exe' if sys.platform == 'win32' else 'adb'
    c = [os.environ.get('ABE_ADB'), shutil.which('adb'), os.path.join(TOOLS, 'platform-tools', exe)]
    la = os.environ.get('LOCALAPPDATA')
    if la:
        c.append(os.path.join(la, 'Android', 'Sdk', 'platform-tools', exe))
    c.append(os.path.join(os.path.expanduser('~'), 'Android', 'Sdk', 'platform-tools', exe))
    for p in c:
        if p and os.path.isfile(p):
            return p
    url = ADB_ZIP.get(sys.platform if sys.platform in ADB_ZIP else 'linux')
    say('adb is not on this computer. Fetching Google\'s platform-tools from', url)
    os.makedirs(TOOLS, exist_ok=True)
    data = urllib.request.urlopen(url, timeout=120).read()
    say('  fetched %.1f MB; unpacking into %s' % (len(data) / 1e6, TOOLS))
    zipfile.ZipFile(io.BytesIO(data)).extractall(TOOLS)
    p = os.path.join(TOOLS, 'platform-tools', exe)
    if sys.platform != 'win32':
        os.chmod(p, 0o755)
    return p


def adb(*args, timeout=40):
    try:
        r = subprocess.run([ADB] + list(args), capture_output=True, timeout=timeout)
        return (r.stdout or b'').decode('utf-8', 'replace') + (('\n[stderr] ' + r.stderr.decode('utf-8', 'replace')) if r.stderr and r.returncode else '')
    except subprocess.TimeoutExpired:
        return '[timeout after %ss: adb %s]' % (timeout, ' '.join(args)[:80])
    except Exception as e:
        return '[adb failed: %r]' % (e,)


def sh(cmd, timeout=40):
    return adb('shell', cmd, timeout=timeout)


def wait_device():
    adb('start-server', timeout=60)
    n = 0
    while True:
        out = adb('devices')
        rows = [l.split() for l in out.splitlines()[1:] if l.strip() and not l.startswith('*')]
        ok = [r for r in rows if len(r) > 1 and r[1] == 'device']
        if ok:
            say('phone found:', ok[0][0], '(' + sh('getprop ro.product.model').strip() + ', Android ' + sh('getprop ro.build.version.release').strip() + ')')
            return
        if n % 4 == 0:
            if any(len(r) > 1 and r[1] == 'unauthorized' for r in rows):
                say('The phone asks "Allow USB debugging?" - unlock it and press Allow (tick "Always allow from this computer").')
                beep()
            elif rows:
                say('The phone is seen but not ready:', rows)
            else:
                say('No phone seen. Is the cable in and USB debugging on? If chrome://inspect is open in a browser on this')
                say('  computer, close that tab (it holds the cable), then unplug the phone and plug it in again.')
        n += 1
        status(state='waiting for the phone', devices=rows)
        time.sleep(3)


def forwards():
    a = adb('forward', 'tcp:%d' % DPORT, 'localabstract:' + SOCK)
    b = adb('reverse', 'tcp:%d' % SPORT, 'tcp:%d' % SPORT)
    return (a + b).strip()


# ---------------------------------------------------------------- a small web server for a page that is not published yet
class Site(http.server.BaseHTTPRequestHandler):
    cache = {}

    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        p = urllib.parse.unquote(u.path).lstrip('/') or 'index.html'
        if p.endswith('/'):
            p += 'index.html'
        local = os.path.normpath(os.path.join(SITE_DIR, p))
        try:
            if local.startswith(os.path.normpath(SITE_DIR)) and os.path.isfile(local):
                with open(local, 'rb') as f:
                    body = f.read()
                ctype = self.guess(p)
                if p == 'index.html':
                    hook = os.path.join(SITE_DIR, '_hook.js')
                    if os.path.isfile(hook):
                        h = body.decode('utf-8'); i = h.rfind('})();')
                        with open(hook, encoding='utf-8') as f:
                            body = (h[:i] + f.read() + h[i:]).encode('utf-8')
                src = 'local'
            else:
                if p not in Site.cache:
                    r = urllib.request.urlopen(urllib.request.Request(LIVE + p, headers={'User-Agent': 'abe-phone-test'}), timeout=30)
                    Site.cache[p] = (r.read(), r.headers.get('Content-Type') or self.guess(p))
                body, ctype = Site.cache[p]
                src = 'live'
            self.send_response(200)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-From', src)
            self.end_headers()
            self.wfile.write(body)
        except urllib.error.HTTPError as e:
            self.send_response(e.code); self.end_headers()
        except Exception as e:
            try:
                self.send_response(502); self.end_headers(); self.wfile.write(repr(e).encode())
            except Exception:
                pass

    @staticmethod
    def guess(p):
        return {'.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
                '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
                '.xml': 'application/xml', '.md': 'text/plain; charset=utf-8', '.webp': 'image/webp'}.get(os.path.splitext(p)[1].lower(), 'application/octet-stream')


def serve():
    try:
        s = http.server.ThreadingHTTPServer(('127.0.0.1', SPORT), Site)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        say('serving this folder\'s "site" (and the live site for the rest) at http://localhost:%d/' % SPORT)
    except Exception as e:
        say('could not start the local web server on port %d: %r' % (SPORT, e))


# ---------------------------------------------------------------- Chrome's remote debugging (a WebSocket, by hand)
class WS:
    def __init__(self, url, timeout=10):
        u = urllib.parse.urlsplit(url)
        self.s = socket.create_connection((u.hostname, u.port), timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(('GET %s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n'
                        % (u.path, u.hostname, u.port, key)).encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            d = self.s.recv(4096)
            if not d:
                raise IOError('closed during the handshake')
            buf += d
        head, self.buf = buf.split(b'\r\n\r\n', 1)
        if b' 101 ' not in head.split(b'\r\n')[0]:
            raise IOError('no upgrade: ' + head[:200].decode('latin1'))
        self.s.settimeout(None)
        self.wl = threading.Lock()

    def _frame(self, op, data):
        n = len(data); m = os.urandom(4)
        h = bytes([0x80 | op]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack('>H', n) if n < 65536 else bytes([0x80 | 127]) + struct.pack('>Q', n))
        body = bytes(b ^ m[i & 3] for i, b in enumerate(data)) if n < 4096 else self._mask(data, m)
        with self.wl:
            self.s.sendall(h + m + body)

    @staticmethod
    def _mask(data, m):
        k = (m * (len(data) // 4 + 1))[:len(data)]
        return (int.from_bytes(data, 'big') ^ int.from_bytes(k, 'big')).to_bytes(len(data), 'big')

    def send(self, text):
        self._frame(1, text.encode('utf-8'))

    def _read(self, n):
        while len(self.buf) < n:
            d = self.s.recv(65536)
            if not d:
                raise IOError('closed')
            self.buf += d
        r, self.buf = self.buf[:n], self.buf[n:]
        return r

    def recv(self):
        parts = []
        while True:
            b0, b1 = self._read(2)
            op, n = b0 & 15, b1 & 127
            if n == 126:
                n = struct.unpack('>H', self._read(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self._read(8))[0]
            mask = self._read(4) if b1 & 128 else None
            data = self._read(n)
            if mask:
                data = self._mask(data, mask) if n else data
            if op == 8:
                return None
            if op == 9:
                self._frame(10, data); continue
            if op == 10:
                continue
            parts.append(data)
            if b0 & 128:
                return b''.join(parts).decode('utf-8', 'replace')

    def close(self):
        try:
            self.s.close()
        except Exception:
            pass


CDP_OK = {'Emulation.setUserAgentOverride', 'Page.bringToFront', 'Page.reload', 'Network.setCacheDisabled', 'Network.emulateNetworkConditions', 'Page.setWebLifecycleState', 'Emulation.setCPUThrottlingRate'}
KEEP_NET = re.compile(r'\.(webm|mp4|m4a|mp3|ogg|wav)(\?|$)|/aud/|archive\.org|blob:', re.I)


class CDP:
    def __init__(self, wsurl):
        self.ws = WS(wsurl); self.id = 0; self.wait = {}; self.ev = []; self.alive = True; self.req = {}
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self):
        try:
            while True:
                m = self.ws.recv()
                if m is None:
                    break
                try:
                    o = json.loads(m)
                except Exception:
                    continue
                if 'id' in o:
                    w = self.wait.pop(o['id'], None)
                    if w:
                        w[1] = o; w[0].set()
                else:
                    self._event(o.get('method', ''), o.get('params', {}))
        except Exception as e:
            self.ev.append([time.time(), 'closed', repr(e)])
        self.alive = False
        for w in list(self.wait.values()):
            w[0].set()

    def _event(self, m, p):
        t = time.time()
        if m == 'Runtime.consoleAPICalled':
            self.ev.append([t, 'console.' + p.get('type', ''), ' '.join(str(a.get('value', a.get('description', ''))) for a in p.get('args', []))[:2000]])
        elif m == 'Runtime.exceptionThrown':
            d = p.get('exceptionDetails', {})
            self.ev.append([t, 'exception', (d.get('text', '') + ' ' + str((d.get('exception') or {}).get('description', '')))[:2000] + ' @' + str(d.get('lineNumber'))])
        elif m == 'Log.entryAdded':
            e = p.get('entry', {})
            self.ev.append([t, 'log.' + e.get('level', ''), (e.get('text', '') + ' ' + e.get('url', ''))[:1500]])
        elif m == 'Network.requestWillBeSent':
            u = p.get('request', {}).get('url', '')
            if KEEP_NET.search(u):
                self.req[p.get('requestId')] = u
                self.ev.append([t, 'net.ask', u[-110:], p.get('request', {}).get('headers', {}).get('Range', '')])
        elif m in ('Network.responseReceived', 'Network.loadingFinished', 'Network.loadingFailed'):
            u = self.req.get(p.get('requestId'))
            if u:
                x = p.get('response', {}).get('status') if m.endswith('Received') else p.get('encodedDataLength') if m.endswith('Finished') else (p.get('errorText', '') + (' canceled' if p.get('canceled') else ''))
                self.ev.append([t, 'net.' + m.split('.')[1][:12], u[-60:], x])
        elif m.startswith('Network.') or m in ('Page.lifecycleEvent', 'Runtime.executionContextCreated', 'Runtime.executionContextsCleared', 'Runtime.executionContextDestroyed'):
            pass
        elif m == 'Media.playerEventsAdded':
            for e in p.get('events', []):
                self.ev.append([t, 'media.event', p.get('playerId', '')[-6:], e.get('value', '')[:600]])
        elif m == 'Media.playerMessagesLogged':
            for e in p.get('messages', []):
                self.ev.append([t, 'media.msg.' + e.get('level', ''), p.get('playerId', '')[-6:], e.get('message', '')[:600]])
        elif m == 'Media.playerErrorsRaised':
            self.ev.append([t, 'media.error', p.get('playerId', '')[-6:], json.dumps(p.get('errors', []))[:1500]])
        elif m == 'Media.playerPropertiesChanged':
            keep = {x.get('name'): x.get('value', '')[:160] for x in p.get('properties', []) if x.get('name') in ('kFrameUrl', 'kFrameTitle', 'kDuration', 'kIsAudioOnly', 'kAudioTracks', 'kMaxDuration', 'kStartTime', 'kRenderer', 'kIsPlatformAudioDecoder', 'kAudioDecoderName')}
            if keep:
                self.ev.append([t, 'media.props', p.get('playerId', '')[-6:], keep])
        elif m == 'Media.playersCreated':
            self.ev.append([t, 'media.created', [x[-6:] for x in p.get('players', [])]])
        else:
            self.ev.append([t, m, json.dumps(p)[:500]])

    def call(self, method, params=None, timeout=10):
        if not self.alive:
            return {'error': 'not connected'}
        self.id += 1; i = self.id; w = [threading.Event(), None]; self.wait[i] = w
        try:
            self.ws.send(json.dumps({'id': i, 'method': method, 'params': params or {}}))
        except Exception as e:
            self.wait.pop(i, None); self.alive = False
            return {'error': 'send failed: %r' % (e,)}
        if not w[0].wait(timeout):
            self.wait.pop(i, None)
            return {'error': 'no answer in %ss' % timeout}
        if w[1] is None:
            return {'error': 'connection closed'}
        return w[1].get('result', {'error': w[1].get('error')})

    def ev_js(self, expr, gesture=False, timeout=10, wait=True):
        r = self.call('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': wait, 'userGesture': bool(gesture)}, timeout)
        if 'error' in r:
            return {'error': r['error']}
        if r.get('exceptionDetails'):
            d = r['exceptionDetails']
            return {'error': 'threw: ' + str((d.get('exception') or {}).get('description', d.get('text')))[:600]}
        return {'value': (r.get('result') or {}).get('value')}

    def close(self):
        self.ws.close(); self.alive = False


def targets():
    try:
        return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/json' % DPORT, timeout=8).read().decode('utf-8', 'replace'))
    except Exception as e:
        return {'error': repr(e)}


def version():
    try:
        return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/json/version' % DPORT, timeout=8).read().decode('utf-8', 'replace'))
    except Exception as e:
        return {'error': repr(e)}


# ---------------------------------------------------------------- what the phone says about itself
DUMPS = {
    'power': "dumpsys power | grep -E 'mWakefulness=|mWakefulnessRaw=|Wake Locks: size|WAKE_LOCK|mHoldingDisplaySuspendBlocker|mDeviceIdleMode|mLowPowerModeEnabled|mIsPowered'",
    'audio': 'dumpsys audio',
    'media': 'dumpsys media_session',
    'services': 'dumpsys activity services ' + PKG,
    'oom': "dumpsys activity oom | grep -i -E 'chrome|webview'",
    'procs': "dumpsys activity processes | grep -i -E -A3 'ProcessRecord\\{[^}]*chrome'",
    'keyguard': "dumpsys window | grep -i -E 'mDreamingLockscreen|isKeyguardShowing|mShowingLockscreen|KeyguardServiceDelegate|showing=|mCurrentFocus|mFocusedApp'; dumpsys activity activities | grep -i -E 'KeyguardShowing|mKeyguardShowing|ResumedActivity|mAodShowing|mKeyguardGoingAway' | head -12",
    'notif': "dumpsys notification --noredact | grep -i -E -A12 'NotificationRecord\\([^)]*pkg=" + PKG.replace('.', '\\.') + "' | head -120",
    'battery': 'dumpsys battery; dumpsys deviceidle | head -40',
    'usage': 'dumpsys media.audio_flinger | head -150',
    'policy': 'dumpsys media.audio_policy | head -200',
    'appops': 'appops get ' + PKG,
    'settings': 'settings get system screen_off_timeout; settings get secure lock_screen_lock_after_timeout; settings get global low_power; settings get global app_standby_enabled; cmd deviceidle get deep; cmd deviceidle get light; cmd deviceidle whitelist | grep -i chrome; dumpsys package ' + PKG + " | grep -E 'versionName|targetSdk|versionCode' | head -6",
    'props': 'getprop ro.product.model; getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.build.display.id; getprop ro.build.version.security_patch',
    'freezer': "dumpsys activity settings | grep -i -E 'freez|cached_apps' ; cat /sys/fs/cgroup/uid_0/cgroup.freeze 2>/dev/null | head -2",
}
SAMPLE = ['power', 'audio', 'media', 'services', 'oom', 'keyguard']


def dump(names):
    cmd = '; '.join("echo '@@%s'; %s 2>&1" % (n, DUMPS[n]) for n in names if n in DUMPS) + "; echo '@@end'"
    raw = sh(cmd, timeout=60)
    out = {}; cur = None
    for line in raw.splitlines():
        if line.startswith('@@'):
            cur = line[2:].strip(); out[cur] = []
        elif cur:
            out[cur].append(line)
    out.pop('end', None)
    return {k: '\n'.join(v) for k, v in out.items()}


def brief(d):
    """One line of what a sample says, for the window. The whole text is kept in raw.zip."""
    o = {}
    m = re.search(r'mWakefulness=(\w+)', d.get('power', ''))
    o['screen'] = m.group(1) if m else '?'
    a = d.get('audio', '')
    m = re.search(r'Audio Focus stack entries[^\n]*\n((?:[^\n]*\S[^\n]*\n)*)', a)
    st = m.group(1) if m else ''
    o['focus'] = 'chrome' if PKG in st else ('other' if st.strip() else 'nobody')
    o['focus_n'] = len([l for l in st.splitlines() if l.strip()])
    pl = [l for l in a.splitlines() if 'piid:' in l and 'state:' in l]
    o['players'] = sorted(set(re.search(r'state:(\w+)', l).group(1) for l in pl if re.search(r'state:(\w+)', l)))
    md = d.get('media', '')
    i = md.find(PKG)
    seg = md[i:i + 1500] if i >= 0 else ''
    m = re.search(r'state=PlaybackState \{state=(\w+)', seg) or re.search(r'state=PlaybackState \{state=([\w()]+)', seg)
    o['session'] = m.group(1) if m else ('none' if i < 0 else '?')
    m = re.search(r'active=(\w+)', seg)
    o['session_active'] = m.group(1) if m else '?'
    sv = d.get('services', '')
    o['fgs'] = len(re.findall(r'isForeground=true', sv))
    o['svc'] = sorted(set(re.findall(r'ServiceRecord\{[^}]*/([\w.$]+)', sv)))[:8]
    kg = d.get('keyguard', '')
    o['locked'] = bool(re.search(r'(mDreamingLockscreen|mShowingLockscreen|isKeyguardShowing|KeyguardShowing|mKeyguardShowing)=true', kg, re.I) or re.search(r'KeyguardServiceDelegate[\s\S]{0,200}showing=true', kg))
    o['chrome_front'] = bool(re.search(r'ResumedActivity[^\n]*' + re.escape(PKG), kg))
    return o


# ---------------------------------------------------------------- one run
class Run:
    def __init__(self, plan):
        self.plan = plan; self.id = re.sub(r'[^\w.-]', '_', str(plan.get('id', 'plan')))[:60]
        self.dir = os.path.join(OUT, self.id); os.makedirs(self.dir, exist_ok=True)
        self.cdp = None; self.tab = None; self.steps = []; self.samples = []; self.events = []; self.t0 = time.time()
        self.zip = zipfile.ZipFile(os.path.join(self.dir, 'raw.zip'), 'w', zipfile.ZIP_DEFLATED)
        self.lc = None; self.nraw = 0; self.first = len(LOGLINES)

    # -- logcat beside the run
    def logcat_start(self):
        rx = re.compile(self.plan.get('logcat') or r'chrom|cr_|AudioFocus|MediaFocus|AudioService|AudioManager|ForegroundService|FGS|MediaSession|MediaNotif|AudioTrack|freez|Freez|PowerManager|Keyguard|deviceidle|DeviceIdle|ActivityManager.*(chrome|Killing)|audio_hw|AudioFlinger|AudioPolicy|APM_|PlaybackActivityMonitor|NotificationService.*chrome', re.I)
        f = open(os.path.join(self.dir, 'logcat.txt'), 'w', encoding='utf-8', errors='replace')
        try:
            p = subprocess.Popen([ADB, 'logcat', '-v', 'threadtime', '-T', '1'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        except Exception as e:
            say('logcat could not start:', repr(e)); return

        def loop():
            try:
                for raw in p.stdout:
                    l = raw.decode('utf-8', 'replace')
                    if rx.search(l):
                        f.write(l.rstrip('\r\n') + '\n')
            except Exception:
                pass
            f.close()
        threading.Thread(target=loop, daemon=True).start()
        self.lc = p

    def raw(self, name, d):
        self.nraw += 1
        for k, v in d.items():
            self.zip.writestr('%04d_%s_%s.txt' % (self.nraw, name, k), v)

    def take(self):
        if self.cdp:
            self.events += self.cdp.ev; self.cdp.ev = []

    # -- the page
    def attach(self, st=None):
        st = st or {}
        match = st.get('match') or 'aigorithmic-butterfly-effect'
        ts = targets()
        if isinstance(ts, dict):
            forwards(); time.sleep(1); ts = targets()
        if isinstance(ts, dict):
            return {'error': 'Chrome on the phone does not answer: ' + ts['error']}
        pages = [t for t in ts if t.get('type') == 'page']
        hit = [t for t in pages if match in t.get('url', '')]
        if not hit and st.get('open'):
            sh("am start -a android.intent.action.VIEW -d '%s' -n %s/com.google.android.apps.chrome.Main" % (st['open'].replace("'", ''), PKG))
            for _ in range(15):
                time.sleep(1); ts = targets()
                pages = [t for t in ts if t.get('type') == 'page'] if isinstance(ts, list) else []
                hit = [t for t in pages if match in t.get('url', '')]
                if hit:
                    break
        if not hit:
            return {'error': 'no tab with "%s" in its address' % match, 'tabs': [t.get('url', '')[:120] for t in pages][:20]}
        t = hit[0]
        if self.cdp:
            self.take(); self.cdp.close()
        try:
            urllib.request.urlopen('http://127.0.0.1:%d/json/activate/%s' % (DPORT, t['id']), timeout=5).read()
        except Exception:
            pass
        self.cdp = CDP(t['webSocketDebuggerUrl'].replace('ws://localhost', 'ws://127.0.0.1')); self.tab = t
        r = {}
        for dom, par in (('Runtime.enable', None), ('Log.enable', None), ('Page.enable', None), ('Page.setLifecycleEventsEnabled', {'enabled': True}), ('Network.enable', None), ('Media.enable', None)):
            if st.get('quiet') and dom in ('Network.enable', 'Media.enable', 'Page.enable', 'Page.setLifecycleEventsEnabled'):
                continue
            x = self.cdp.call(dom, par)
            if 'error' in x:
                r[dom] = x['error']
        return {'tab': t.get('url', '')[:200], 'title': t.get('title', '')[:80], 'tabs': len(pages), 'matching': len(hit), 'trouble': r or None}

    def js(self, expr, gesture=False, timeout=10):
        if not self.cdp or not self.cdp.alive:
            a = self.attach({'match': (self.tab or {}).get('_match')}) if self.tab else {'error': 'no tab'}
            if 'error' in a:
                return a
        return self.cdp.ev_js(expr, gesture, timeout)

    def step(self, st):
        do = st.get('do')
        if st.get('when'):
            w = self.js(st['when'])
            if not w.get('value'):
                return {'skipped': True, 'when': w}
        if do == 'nav':
            if not self.cdp or not self.cdp.alive:
                return {'error': 'no page attached'}
            n = self.cdp.call('Page.navigate', {'url': st['url']}, 20)
            time.sleep(float(st.get('settle', 6)))
            return {'navigate': n.get('errorText') or n.get('error') or 'ok'}
        if do == 'cdp':
            if st.get('method') not in CDP_OK:
                return {'error': 'not one of the calls this tester makes: ' + str(st.get('method'))}
            if not self.cdp or not self.cdp.alive:
                return {'error': 'no page attached'}
            return {'result': self.cdp.call(st['method'], st.get('params') or {}, 15)}
        if do == 'say':
            say('>>>', st.get('text', ''))
            if st.get('beep'):
                beep(3)
            return {}
        if do == 'info':
            d = dump(['props', 'settings', 'battery', 'freezer', 'appops']); self.raw('info', d)
            v = version()
            return {'chrome': v.get('Browser') or v, 'ua': v.get('User-Agent'), 'props': d.get('props', '').split('\n'), 'settings': d.get('settings', '').split('\n')}
        if do == 'tabs':
            ts = targets()
            return {'tabs': [{'url': t.get('url', '')[:160], 'title': t.get('title', '')[:60], 'type': t.get('type')} for t in ts] if isinstance(ts, list) else ts}
        if do == 'dump':
            d = dump(st.get('what') or SAMPLE); self.raw(st.get('name', 'dump'), d)
            r = {'brief': brief(d)}
            if st.get('show'):
                r['text'] = {k: d.get(k, '')[:int(st.get('chars', 6000))] for k in st['show']}
            return r
        if do == 'front':
            return {'out': sh('am start -n %s/com.google.android.apps.chrome.Main' % PKG).strip()[-300:]}
        if do == 'unlock':
            return self.unlock(st)
        if do == 'tab':
            r = self.attach(st)
            if 'error' in r:
                return r
            self.tab['_match'] = st.get('match')
            if st.get('url'):
                n = self.cdp.call('Page.navigate', {'url': st['url']}, 20)
                r['navigate'] = n.get('errorText') or n.get('error') or 'ok'
                time.sleep(float(st.get('settle', 4)))
            elif st.get('reload'):
                r['reload'] = self.cdp.call('Page.reload', {'ignoreCache': True}, 20).get('error') or 'ok'
                time.sleep(float(st.get('settle', 4)))
            return r
        if do == 'detach':
            if self.cdp:
                self.take(); self.cdp.close(); self.cdp = None
            return {}
        if do == 'eval':
            return self.js(st.get('js', ''), st.get('gesture'), float(st.get('timeout', 10)))
        if do == 'tap':
            sel = json.dumps(st.get('sel', ''))
            r = self.js("(()=>{const e=document.querySelector(%s);if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height,vis:!!(b.width&&b.height),label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,40)}})()" % sel)
            v = r.get('value')
            if not v:
                return {'error': 'nothing to press at ' + st.get('sel', ''), 'why': r}
            if st.get('how') == 'click' or not v.get('vis'):
                x = self.js('document.querySelector(%s).click()' % sel, gesture=True)
                return {'pressed': v, 'how': 'click', 'trouble': x.get('error')}
            p = [{'x': round(v['x']), 'y': round(v['y'])}]
            a = self.cdp.call('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': p})
            time.sleep(0.06)
            b = self.cdp.call('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            return {'pressed': v, 'how': 'touch', 'trouble': a.get('error') or b.get('error')}
        if do == 'key':
            k = {'sleep': 223, 'wake': 224, 'power': 26, 'home': 3, 'back': 4, 'menu': 82, 'media_play': 126, 'media_pause': 127, 'media_play_pause': 85, 'headsethook': 79}.get(st.get('key'))
            if not k:
                return {'error': 'unknown key'}
            return {'out': sh('input keyevent %d' % k).strip()}
        if do == 'screen':
            want = st.get('to', 'off')
            sh('input keyevent %d' % (223 if want == 'off' else 224)); time.sleep(float(st.get('settle', 1.5)))
            return {'now': (re.search(r'mWakefulness=(\w+)', sh(DUMPS['power'])) or [None, '?'])[1]}
        if do == 'wait':
            end = time.time() + float(st.get('secs', 1))
            while time.time() < end:
                time.sleep(min(1, max(0, end - time.time())))
            return {}
        if do == 'watch':
            return self.watch(st)
        if do == 'notebook':
            r = self.js("(()=>{try{return {on:localStorage.getItem('abe-log'),lines:JSON.parse(localStorage.getItem('abe-logv')||'[]')}}catch(e){return {error:String(e)}}})()")
            v = r.get('value') or {}
            if isinstance(v.get('lines'), list):
                with open(os.path.join(self.dir, 'notebook_%s.txt' % st.get('name', len(self.steps))), 'w', encoding='utf-8') as f:
                    f.write('\n'.join(str(x) for x in v['lines']))
                return {'on': v.get('on'), 'lines': len(v['lines']), 'last': v['lines'][-int(st.get('last', 12)):]}
            return r
        if do == 'quit':
            raise SystemExit(0)
        return {'error': 'unknown step ' + str(do)}

    def unlock(self, st):
        asked = 0; t0 = time.time()
        while True:
            d = dump(['power', 'keyguard']); b = brief(d)
            if b['screen'] == 'Awake' and not b['locked']:
                if not b['chrome_front'] and st.get('front', True):
                    sh('am start -n %s/com.google.android.apps.chrome.Main' % PKG); time.sleep(1.5)
                return {'waited': round(time.time() - t0, 1), 'asked': asked, 'keyguard': d.get('keyguard', '')[:700]}
            if b['screen'] != 'Awake':
                sh('input keyevent 224'); time.sleep(1)
                sh('input keyevent 82'); time.sleep(1)      # an unsecured lock screen goes away with this; a PIN stays
            if asked % 5 == 0:
                say('*** UNLOCK THE PHONE NOW, PLEASE (and leave Chrome in front). ' + st.get('text', '') + ' ***'); beep(3)
            asked += 1
            status(state='waiting for the phone to be unlocked', plan=self.id)
            if time.time() - t0 > float(st.get('max', 1800)):
                return {'error': 'not unlocked in time', 'keyguard': d.get('keyguard', '')[:700]}
            time.sleep(2)

    def watch(self, st):
        secs, every = float(st.get('secs', 60)), float(st.get('every', 3))
        page = st.get('page') if 'page' in st else "JSON.stringify({h:document.hidden,play:(document.querySelector('#bplay')||{getAttribute(){}}).getAttribute('aria-label'),hash:location.hash,who:(document.querySelector('#who')||{}).textContent,lg:(()=>{try{return JSON.parse(localStorage.getItem('abe-logv')||'[]').length}catch(e){return -1}})(),now:Date.now()})"
        end = time.time() + secs; n = 0; last = None; still = None; gone = float(st.get('until_stopped', 0))
        while time.time() < end:
            t = time.time()
            d = dump(st.get('what') or SAMPLE); b = brief(d); b['t'] = round(t - self.t0, 1); b['at'] = time.strftime('%H:%M:%S', time.localtime(t)); b['adb_ms'] = round((time.time() - t) * 1000)
            self.raw('w', d)
            if page and self.cdp and self.cdp.alive and st.get('cdp', True):
                r = self.cdp.ev_js(page, timeout=float(st.get('page_timeout', 2.5)))
                b['page'] = r.get('value', r.get('error'))
            self.take()
            self.samples.append(b); n += 1
            key = (b['screen'], b['focus'], b['session'], b['fgs'], b['locked'], tuple(b['players']))
            if key != last or n % 10 == 1:
                say('  %5.0fs screen=%s focus=%s(%d) session=%s fgs=%d players=%s locked=%s %s' % (b['t'], b['screen'], b['focus'], b['focus_n'], b['session'], b['fgs'], ','.join(b['players']), b['locked'], str(b.get('page', ''))[:150]))
                last = key
            status(state='watching', plan=self.id, sample=b, left=round(end - time.time()))
            if gone:
                stopped = ('"play":"Play"' in str(b.get('page', ''))) or (b['focus'] != 'chrome' and b['fgs'] == 0)
                still = (still or t) if stopped else None
                if still and t - still >= gone:
                    say('  play has stood still for %ds: this watch ends early' % gone)
                    return {'samples': n, 'stopped_at': round(still - self.t0, 1), 'ended_early': True}
            time.sleep(max(0.2, every - (time.time() - t)))
        return {'samples': n}

    def go(self):
        say('=== plan', self.id, '-', self.plan.get('about', ''))
        self.logcat_start()
        try:
            for i, st in enumerate(self.plan.get('steps', [])):
                status(state='step %d of %d: %s' % (i + 1, len(self.plan['steps']), st.get('do')), plan=self.id)
                t = time.time()
                try:
                    r = self.step(st)
                except SystemExit:
                    raise
                except Exception:
                    r = {'error': traceback.format_exc()[-1500:]}
                self.take()
                rec = {'n': i + 1, 't': round(t - self.t0, 1), 'at': time.strftime('%H:%M:%S', time.localtime(t)), 'took': round(time.time() - t, 2), 'do': st.get('do'), 'as': st.get('as'), 'out': r}
                self.steps.append(rec)
                s = json.dumps(r, ensure_ascii=True)
                say(' %2d %-8s %s' % (i + 1, st.get('do'), s[:300] + ('...' if len(s) > 300 else '')))
                if isinstance(r, dict) and r.get('error') and st.get('must'):
                    say('    this step was needed: the plan ends here'); break
        finally:
            self.finish()

    def finish(self):
        self.take()
        if self.cdp:
            self.cdp.close()
        if self.lc:
            try:
                self.lc.terminate()
            except Exception:
                pass
        try:
            self.zip.close()
        except Exception:
            pass
        ev = [[round(e[0] - self.t0, 3), time.strftime('%H:%M:%S', time.localtime(e[0])) + ('%.3f' % (e[0] % 1))[1:]] + e[1:] for e in self.events]
        with open(os.path.join(self.dir, 'events.json'), 'w', encoding='utf-8') as f:
            json.dump(ev, f, ensure_ascii=True, indent=0)
        res = {'id': self.id, 'about': self.plan.get('about'), 'began': time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(self.t0)), 'took': round(time.time() - self.t0, 1),
               'steps': self.steps, 'samples': self.samples, 'window': LOGLINES[self.first:]}
        with open(os.path.join(self.dir, 'result.json'), 'w', encoding='utf-8') as f:
            json.dump(res, f, ensure_ascii=True, indent=1)
        with open(os.path.join(self.dir, 'done.json'), 'w', encoding='utf-8') as f:
            json.dump({'done': time.strftime('%Y-%m-%d %H:%M:%S'), 'steps': len(self.steps), 'errors': [s['n'] for s in self.steps if isinstance(s['out'], dict) and s['out'].get('error')]}, f)
        say('=== plan', self.id, 'done; written to', self.dir)


def main():
    global ADB
    say('The phone test. Leave this window open; it waits for plans and says here when it needs you.')
    os.makedirs(OUT, exist_ok=True); os.makedirs(SITE_DIR, exist_ok=True)
    try:
        ADB = find_adb()
    except Exception as e:
        say('adb could not be found or fetched:', repr(e)); status(state='no adb', error=repr(e)); return 1
    say('adb:', ADB, '-', adb('version').splitlines()[0] if adb('version') else '')
    wait_device()
    say('ports:', forwards() or 'ok')
    serve()
    v = version()
    say('Chrome on the phone:', v.get('Browser') or v)
    idle = 0
    while True:
        if os.path.getmtime(ME) != MY_MTIME:
            say('this script was replaced: starting the new one'); status(state='restarting'); return 7
        plan = None
        try:
            if os.path.isfile(PLAN):
                with open(PLAN, encoding='utf-8-sig') as f:
                    plan = json.load(f)
        except Exception as e:
            if idle % 20 == 0:
                say('plan.json cannot be read yet:', repr(e))
            plan = None
        if plan and isinstance(plan.get('queue'), list):
            plan = next((q for q in plan['queue'] if q.get('id') and not os.path.isfile(os.path.join(OUT, re.sub(r'[^\w.-]', '_', str(q['id']))[:60], 'done.json'))), None)
        if plan and plan.get('id') and not os.path.isfile(os.path.join(OUT, re.sub(r'[^\w.-]', '_', str(plan['id']))[:60], 'done.json')):
            if 'device' not in adb('get-state'):
                wait_device(); forwards()
            run = Run(plan)
            try:
                run.go()
            except SystemExit:
                say('asked to end.'); status(state='ended'); return 0
            except Exception:
                say('the plan broke:', traceback.format_exc()[-800:])
            idle = 0
        else:
            if idle % 100 == 0:
                say('waiting for the next plan ...')
            idle += 1
            status(state='idle', last=(plan or {}).get('id'))
            time.sleep(3)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
