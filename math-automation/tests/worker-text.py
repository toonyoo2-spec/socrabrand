from pathlib import Path
import sys
import time
import json, hashlib, tempfile, urllib.error
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
import homework as worker


class LessonTextTests(unittest.TestCase):
    def setUp(self):
        self.job = {'course':{'id':'concept-foundations-oh'},
                    'selections':[{'question_id':1},{'question_id':2}],
                    'stage_questions':[{'quiz_override':{'prompt':'직접 출제'}}],
                    'catalog':[{'book':'개념원리','label':str(i),'question_id':i} for i in [1,2]]}

    def test_partial_retry(self):
        saved=[]
        with patch.object(worker,'capture_source',side_effect=[OSError(),{'stem':'둘'},{'stem':'하나'}]):
            first=worker.lesson(self.job,None,saved.append)
            self.assertTrue(first['retryable'])
            self.assertEqual(worker.lesson(self.job,None,saved.append)['status'],'passed')
        self.assertEqual(saved,[{'2':{'stem':'둘'}},{'1':{'stem':'하나'}}])

    def test_timeout(self):
        with patch.object(worker,'capture_source',side_effect=lambda *_:time.sleep(1)):
            with self.assertRaises(worker.QuestionDeadline):
                worker.transcribe({},seconds=.01)

    def test_ppt_only_and_custom(self):
        self.job['stage_questions']=[{'question_id':3,'quiz_override':{'prompt':'편집'}}]
        self.job['course']['id']='rpm-application-han'
        self.assertEqual(worker.lesson(self.job,None,None)['status'],'attention')
        self.job['course']['id']='oh-pending'
        with patch.object(worker,'capture_source',return_value={'stem':'지문'}):
            self.assertEqual(worker.lesson(self.job,None,lambda _:None)['status'],'passed')


class HomeworkTests(unittest.TestCase):
    def test_cached_when_documents_unavailable(self):
        with tempfile.TemporaryDirectory() as t:
            cache=Path(t)
            local=cache/'rpm-student'/'page-016.webp'
            local.parent.mkdir()
            data=b'RIFF1234WEBPtest'
            local.write_bytes(data)
            (cache/'manifest.json').write_text(json.dumps({'rpm-student':{'16':hashlib.md5(data).hexdigest()}}))
            with patch.object(worker,'CACHE',cache),patch.object(worker,'PRIMARY',cache/'offline'):
                self.assertEqual(worker.source_bytes('rpm-student',16),data)
                local.write_bytes(data+b'changed')
                with self.assertRaises(worker.SourceReadError):
                    worker.source_bytes('rpm-student',16)
                original=cache/'offline/rpm-projection-quality/rpm-student/projection-hq/page-016.webp'
                original.parent.mkdir(parents=True)
                original.write_bytes(data)
                self.assertEqual(worker.source_bytes('rpm-student',16),data)
                local.unlink()
                self.assertEqual(worker.source_bytes('rpm-student',16),data)

    def test_error_classification(self):
        for exc, retry, message in [(worker.SourceReadError(),True,'교재 원본'),
              (worker.QuestionDeadline(),True,'처리 시간'),(ValueError('도형 좌표 확인 필요'),False,'도형'),
              (urllib.error.URLError('test'),True,'연결')]:
            result=worker.failure(exc)
            self.assertEqual(result['retry'],retry)
            self.assertIn(message,result['detail'])
        for status,retry in [(401,True),(429,True),(503,True),(403,False)]:
            result=worker.failure(urllib.error.HTTPError('',status,'test',{},None))
            self.assertEqual(result['retry'],retry)
            self.assertEqual(result['refresh_key'],status==401)
            self.assertIn(str(status),result['detail'])

if __name__=='__main__':
    unittest.main()
