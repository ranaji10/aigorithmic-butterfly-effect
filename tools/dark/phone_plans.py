# Plans for tools/dark/phone_test.py: the runs of 12 December 2026 on the author's phone, to be made again.
#   python3 tools/dark/phone_plans.py <folder of the tester>/plan.json [names ...]
# names: landing control document unwatched lock40 lock170 candidate   (none given: all but candidate)
# Every plan begins with the phone unlocked and Chrome in front (the tester asks), switches the page's notebook on, and
# ends by reading it. "control" tells the page it is not on Android, so that the soundless sound does not run: the page as it
# was before Amendment 27. "candidate" plays the page in site/ beside the tester, not the published one.
import json, sys

LIVE = 'https://ranaji10.github.io/aigorithmic-butterfly-effect/'
LOCAL = 'http://localhost:8377/'
FULL = ['power', 'audio', 'media', 'services', 'oom', 'keyguard', 'notif', 'procs']
FACTS = ("JSON.stringify({href:location.href,hidden:document.hidden,play:document.querySelector('#bplay').getAttribute('aria-label'),"
         "raw:document.body.classList.contains('raw'),sound:localStorage.getItem('abe-sound'),ua:navigator.userAgent,"
         "who:(document.querySelector('#who')||{}).textContent})")
NOTEBOOK = "localStorage.setItem('abe-log','1');'notebook on'"
NOT_ANDROID = 'Mozilla/5.0 (Linux; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Mobile Safari/537.36'


def begin(pid, about, url, before=()):
    return {'id': pid, 'about': about, 'steps': [
        {'do': 'unlock', 'text': 'The run "%s" is about to start.' % pid},
        {'do': 'tab', 'open': LIVE, 'must': True}, *before,
        {'do': 'eval', 'js': NOTEBOOK},
        {'do': 'nav', 'url': url, 'settle': 9},
        {'do': 'eval', 'js': FACTS, 'as': 'facts after reload'},
        {'do': 'say', 'text': 'Pressing play. Hands off the phone until this window asks for it.'}]}


def end(pid):
    return [{'do': 'dump', 'what': FULL, 'name': 'dark_end'},
            {'do': 'screen', 'to': 'on'},
            {'do': 'watch', 'secs': 8, 'every': 2, 'what': FULL},
            {'do': 'unlock', 'text': 'The run "%s" is over.' % pid},
            {'do': 'watch', 'secs': 16, 'every': 1.5},
            {'do': 'notebook', 'name': pid, 'last': 40},
            {'do': 'eval', 'js': FACTS, 'as': 'facts at the end'}]


def landing(pid='landing', dark=240, ua=None, about='play at the landing, the screen off'):
    p = begin(pid, about, LIVE + '?t=' + pid, [{'do': 'cdp', 'method': 'Emulation.setUserAgentOverride', 'params': {'userAgent': ua}}] if ua else [])
    p['steps'] += [{'do': 'tap', 'sel': '#bplay'},
                   {'do': 'watch', 'secs': 14, 'every': 2, 'what': FULL},
                   {'do': 'screen', 'to': 'off'},
                   {'do': 'watch', 'secs': dark, 'every': 3, 'until_stopped': 45}] + end(pid)
    return p


def document(pid='document', first='m00560', dark=240):
    p = begin(pid, 'a section of the document chosen (from %s), the screen off' % first, LIVE + '?t=' + pid + '#browse/document/' + first)
    sel = '#views [data-id="%s"]' % first
    p['steps'] += [{'do': 'tap', 'sel': sel}, {'do': 'wait', 'secs': 2},
                   {'do': 'tap', 'sel': '#bplay', 'when': "document.querySelector('#bplay').getAttribute('aria-label')=='Play'"},
                   {'do': 'watch', 'secs': 12, 'every': 2, 'what': FULL},
                   {'do': 'screen', 'to': 'off'},
                   {'do': 'watch', 'secs': dark, 'every': 3, 'until_stopped': 60}] + end(pid)
    return p


def unwatched(pid='unwatched', dark=360):
    p = begin(pid, 'play at the landing, the debugger taken off the page, the power key, the notebook read afterwards', LIVE + '?t=' + pid)
    p['steps'] += [{'do': 'tap', 'sel': '#bplay'}, {'do': 'wait', 'secs': 10},
                   {'do': 'eval', 'js': FACTS, 'as': 'facts while playing'},
                   {'do': 'detach'}, {'do': 'key', 'key': 'power'},
                   {'do': 'watch', 'secs': dark, 'every': 4, 'cdp': False},
                   {'do': 'dump', 'what': FULL, 'name': 'dark_end'},
                   {'do': 'key', 'key': 'wake'},
                   {'do': 'watch', 'secs': 8, 'every': 2, 'what': FULL, 'cdp': False},
                   {'do': 'unlock', 'text': 'The run "%s" is over.' % pid}, {'do': 'wait', 'secs': 12},
                   {'do': 'tab', 'open': LIVE},
                   {'do': 'notebook', 'name': pid, 'last': 40},
                   {'do': 'eval', 'js': FACTS, 'as': 'facts at the end'}]
    return p


def lock(pid, gap):
    p = begin(pid, 'play, the screen off, a pause from outside (a media key, as a lock screen or a headset sends it) for %d s, then play from outside' % gap, LIVE + '?t=' + pid)
    p['steps'] += [{'do': 'tap', 'sel': '#bplay'}, {'do': 'wait', 'secs': 10},
                   {'do': 'screen', 'to': 'off'},
                   {'do': 'watch', 'secs': 24, 'every': 3},
                   {'do': 'key', 'key': 'media_pause'},
                   {'do': 'watch', 'secs': gap, 'every': 3, 'what': FULL},
                   {'do': 'key', 'key': 'media_play'},
                   {'do': 'watch', 'secs': 75, 'every': 3, 'what': FULL}] + end(pid)
    return p


def candidate(pid='candidate', thing='r007.0002', dark=180):
    """The page in site/ beside the tester. Its address is another one than the live site's, so the phone's browser holds
    nothing for it: the plan says it has come in before and sees the work uncensored, and forgets that again at the end."""
    came = ("localStorage.setItem('abe-raw','true');localStorage.setItem('abe-in','1');localStorage.setItem('abe-hint','1');"
            "localStorage.setItem('abe-rkey','1');localStorage.setItem('abe-log','1');'come in, uncensored, notebook on'")
    return {'id': pid, 'about': 'the page not yet published, served from this computer: %s played in sight, then the screen off' % thing, 'steps': [
        {'do': 'unlock', 'text': 'The run "%s" is about to start.' % pid},
        {'do': 'tab', 'open': LIVE, 'must': True},
        {'do': 'nav', 'url': LOCAL + '?t=' + pid + '#' + thing, 'settle': 10},
        {'do': 'eval', 'js': came},
        {'do': 'nav', 'url': LOCAL + '?t=' + pid + 'b#' + thing, 'settle': 10},
        {'do': 'eval', 'js': FACTS, 'as': 'facts after reload'},
        {'do': 'tap', 'sel': '#bplay'},
        {'do': 'watch', 'secs': 26, 'every': 2, 'what': FULL},
        {'do': 'notebook', 'name': pid + '_in_sight', 'last': 14},
        {'do': 'screen', 'to': 'off'},
        {'do': 'watch', 'secs': dark, 'every': 3, 'until_stopped': 50}] + end(pid) + [
        {'do': 'eval', 'js': "localStorage.clear();'forgotten'"},
        {'do': 'nav', 'url': LIVE, 'settle': 5}]}


PLANS = {'landing': lambda: landing(),
         'control': lambda: landing('control', ua=NOT_ANDROID, about='CONTROL: the page told it is not on Android (no soundless sound), play at the landing, the screen off'),
         'document': lambda: document(), 'unwatched': lambda: unwatched(),
         'lock40': lambda: lock('lock40', 40), 'lock170': lambda: lock('lock170', 170), 'candidate': lambda: candidate()}

if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__ or 'usage: phone_plans.py <plan.json> [names ...]')
    names = sys.argv[2:] or [n for n in PLANS if n != 'candidate']
    with open(sys.argv[1], 'w', encoding='utf-8') as f:
        json.dump({'queue': [PLANS[n]() for n in names]}, f, indent=1)
    print('written:', ', '.join(names))
