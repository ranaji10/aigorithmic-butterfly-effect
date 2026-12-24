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

    def test_a_steward_settles_a_request(self):
        def asked(n):
            work.save('removals/x%05d.json' % n, {'n': n, 'id': 'r001.0002', 'why': 'other', 'state': 'veiled',
                                                  'via': 'door:0000000000', 'at': '2026-12-24', 'with': ['r001.0001', 'r001.0003']})
        def hidden():
            work.build()
            v = work.load('data/veiled.json')
            return set(v['ids']), set(v['kept'])
        three = {'r001.0001', 'r001.0002', 'r001.0003'}
        cases = [('approve', [], three), ('deny', [], set()), ('approve', ['0002'], {'r001.0002'}),
                 ('approve', ['0001', '0003'], {'r001.0001', 'r001.0003'}), ('approve', ['0001', '0002', '0003'], three)]
        for what, minutes, gone in cases:
            with self.subTest(what=what, minutes=minutes):
                for f in Path(work.path('removals')).glob('*.json'):
                    f.unlink()
                asked(1)
                done, words = work.settle_request(1, what, minutes)
                self.assertTrue(done, words)
                self.assertEqual(hidden(), (gone, three - gone))
                self.assertTrue(all(x['state'] in ('removed', 'restored') for x in work.removals()))
                self.assertFalse(work.settle_request(1, 'deny')[0], 'a settled request is left as it is')
                self.assertEqual(hidden(), (gone, three - gone))
        for f in Path(work.path('removals')).glob('*.json'):
            f.unlink()
        asked(1)
        for what, minutes in [('approve', ['0009']), ('deny', ['0001'])]:
            self.assertFalse(work.settle_request(1, what, minutes)[0])
        self.assertFalse(work.settle_request(7, 'approve')[0])
        self.assertEqual(hidden(), (three, set()))

    def test_only_a_steward_settles_by_issue(self):
        import json, os
        work.save('data/config.json', {'open': True, 'stewards': ['keeper']})
        def issue(login, title):
            work.save('removals/x00001.json', {'n': 1, 'id': 's001', 'why': 'other', 'state': 'veiled', 'via': 'door:0', 'at': '2026-12-24'})
            work.save('event.json', {'issue': {'user': {'login': login}, 'title': title, 'number': 1, 'body': ''}, 'sender': {'login': login}})
            out = {}
            with patch.dict(os.environ, {'GITHUB_EVENT_PATH': work.path('event.json')}), patch.object(work, 'set_output', lambda **k: out.update(k)):
                work.intake()
            return out['accepted'], work.load('removals/x00001.json')['state']
        self.assertEqual(issue('stranger', 'approve x00001'), ('no', 'veiled'))
        self.assertEqual(issue('stranger', 'deny x00001'), ('no', 'veiled'))
        self.assertEqual(issue('keeper', 'approve x00001 please'), ('no', 'veiled'))
        self.assertEqual(issue('keeper', 'Approve x00001'), ('yes', 'removed'))
        self.assertEqual(issue('keeper', 'deny x00001'), ('yes', 'restored'))

    def test_the_note_to_the_stewards_is_understood(self):
        import settled
        x = work.veil('s001', 'other', via='door:0')
        asked, done, other, _ = settled.read('- ' + work.request_words(x))
        self.assertEqual((asked, other), (1, False))
        self.assertIn('#review=x00001', work.request_words(x))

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
