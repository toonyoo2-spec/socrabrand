from pathlib import Path
import sys
import time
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


if __name__=='__main__':
    unittest.main()
