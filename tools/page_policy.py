"""Check the inline script hashes in index.html. Use --write after changing a script."""
import argparse
import base64
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import re


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.inside = False
        self.hashes = []

    def handle_starttag(self, tag, attrs):
        if tag == 'script':
            if 'src' in dict(attrs):
                raise ValueError('The artwork serves its scripts inside the page.')
            self.inside = True

    def handle_data(self, data):
        if self.inside:
            digest = hashlib.sha256(data.encode('utf-8')).digest()
            self.hashes.append("'sha256-" + base64.b64encode(digest).decode() + "'")

    def handle_endtag(self, tag):
        if tag == 'script':
            self.inside = False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    page = Path(__file__).resolve().parents[1] / 'index.html'
    content = page.read_text(encoding='utf-8')
    scripts = Scripts()
    scripts.feed(content)
    if not scripts.hashes:
        raise SystemExit('Missing scripts in index.html')
    policy = re.compile(r'(?<=; )script-src [^;"]+;')
    updated, count = policy.subn('script-src ' + ' '.join(scripts.hashes) + ';', content)
    if count != 1 or 'script-src-elem ' in updated:
        raise SystemExit('Check the script policy in index.html.')
    if updated != content:
        if not args.write:
            raise SystemExit('Refresh the script hashes with python3 tools/page_policy.py --write')
        page.write_text(updated, encoding='utf-8')
    print(f'{len(scripts.hashes)} script hashes checked.')


if __name__ == '__main__':
    main()
