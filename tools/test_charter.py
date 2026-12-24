"""The charter's summary is read again with every amendment (section 9; Amendment 36).

Standard library only:  python3 tools/test_charter.py

"In short", at the head of CHARTER.md, says the essentials in plain words. From 12 to 23 December 2026 five amendments
were added and nobody read the summary against them. This test cannot read; it holds the one thing a machine can hold:
the last sentence of "In short" names the newest amendment. Whoever adds Amendment N has to open the summary to write N
into it, and is asked there to read it against the change. If this fails, do that; do not change the number alone.
"""
import re
import unittest
from pathlib import Path

CHARTER = Path(__file__).resolve().parent.parent / 'CHARTER.md'


class CharterTest(unittest.TestCase):
    def setUp(self):
        self.text = CHARTER.read_text(encoding='utf-8')
        self.heads = [(m.start(), m.group(1)) for m in re.finditer(r'^## (.+)$', self.text, re.M)]
        self.amendments = [int(m.group(1)) for _, h in self.heads for m in [re.match(r'Amendment (\d+)\b', h)] if m]

    def test_summary_stands_first(self):
        names = [h for _, h in self.heads]
        self.assertEqual(names[0], 'In short', 'the summary is the first thing under the charter\'s title')
        self.assertTrue(names[1].startswith('1. '), 'section 1 follows the summary')

    def test_amendments_are_numbered_in_order(self):
        self.assertEqual(self.amendments, list(range(1, len(self.amendments) + 1)))

    def test_summary_was_read_against_the_newest_amendment(self):
        start = self.heads[0][0]; end = self.heads[1][0]
        summary = self.text[start:end]
        m = re.search(r'last read against them at Amendment (\d+)\.', summary)
        self.assertIsNotNone(m, '"In short" ends by naming the amendment it was last read against')
        self.assertEqual(int(m.group(1)), self.amendments[-1],
                         'CHARTER.md has Amendment %d, but "In short" was last read at Amendment %s: read the summary against the '
                         'change, mend it where an essential has changed, then write the new number (section 9)' % (self.amendments[-1], m.group(1)))

    def test_summary_stays_short(self):
        start = self.heads[0][0]; end = self.heads[1][0]
        points = [l for l in self.text[start:end].split('\n') if l.startswith('- ')]
        self.assertLessEqual(len(points), 12, 'a summary of more than twelve points is no summary')
        for p in points:
            self.assertLessEqual(len(p.split()), 40, 'a point of "In short" is a sentence or two: ' + p[:60])

    def test_section_9_holds_the_rule(self):
        nine = self.text[[p for p, h in self.heads if h.startswith('9. ')][0]:]
        self.assertIn('reads "In short" against the change', nine[:1200])


if __name__ == '__main__':
    unittest.main()
