"""Rehearse the public indexes using invented lines and ordinary steward decisions."""
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import patch

import wingbeat as work


class PublicationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = patch.object(work, 'ROOT', tmp.name)
        root.start()
        self.addCleanup(root.stop)
        artwork_image = patch('og_build.build')
        artwork_image.start()
        self.addCleanup(artwork_image.stop)
        self.lines = [
            {'id': 's001', 'text': 'First fixture caption', 'shot': 1},
            {'id': 's002', 'text': 'Second fixture caption', 'shot': 2},
            {'id': 's003', 'text': 'Third fixture caption', 'shot': 3},
        ]
        work.save('data/config.json', {'open': True})
        work.save('data/seeds-2021.json', self.lines)
        work.save('themes/t-test.json', {'id': 't-test', 'title': 'Fixture theme', 'items': ['r001.0000', 's003']})
        work.save('people/p-test.json', {'id': 'p-test', 'name': 'Fixture', 'wrote': [['r001', 12, 'fixture chat']]})
        work.save('wingbeats/w000001.json', {'id': 'w000001', 'hears': 's001', 'text': 'Reply',
                                             'name': 'fixture', 'by': 'ai', 'at': '2026-12-07'})

    def test_removal_and_restoration(self):
        for target in ['s001', 'r001', 't-test']:
            work.veil(target, 'fixture')
        work.build()
        self.assertNotIn('s001', [r['id'] for r in work.load('data/open.json')['lines']])
        for file in ('feed.xml', 'llms-full.txt', 'data/daily-visit.xml'):
            self.assertNotIn(self.lines[0]['text'], Path(work.path(file)).read_text())
        self.assertNotIn('Fixture theme', Path(work.path('llms-full.txt')).read_text())
        self.assertEqual(work.load('data/themes.json')['themes'], [])
        self.assertEqual(work.load('data/people.json')['people'][0]['wrote'], [])
        for x in work.removals():
            x['state'] = 'restored'
            work.save('removals/x%05d.json' % x['n'], x)
        work.build()
        self.assertIn(self.lines[0]['text'], Path(work.path('feed.xml')).read_text())
        self.assertEqual(work.load('data/themes.json')['themes'][0]['items'], ['r001.0000', 's003'])

    def test_daily_invitation(self):
        def read(day, is_open):
            work.daily_invitation(self.lines, day, is_open)
            root = ET.parse(work.path('data/daily-visit.xml'))
            return root.find('{*}entry')
        today, again, tomorrow = (read(d, True) for d in ['2026-12-07', '2026-12-07', '2026-12-08'])
        self.assertEqual(ET.tostring(today), ET.tostring(again))
        self.assertNotEqual(today.find('{*}id').text, tomorrow.find('{*}id').text)
        self.assertNotEqual(today.find('{*}link').attrib, tomorrow.find('{*}link').attrib)
        self.assertIsNone(read('2026-12-09', False))

    def test_full_theme_id_survives_intake(self):
        title = 't-through-the-night'
        work.save('themes/' + title + '.json', {'id': title, 'title': 'A long theme'})
        mark = work.normalise({'hears': title, 'by': 'ai', 'text': 'A little echo.'})
        self.assertEqual(mark['hears'], title)
        self.assertEqual(work.problems(mark, work.Known()), [])


if __name__ == '__main__':
    unittest.main()
