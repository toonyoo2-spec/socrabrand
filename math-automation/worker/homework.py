"""Transcribe selected lesson and homework questions using the review worker's existing source images and transcription model."""
import hashlib
import json
import os
import sys
import signal
import tempfile
import urllib.error
from pathlib import Path
from subprocess import TimeoutExpired

ROOT = Path.home() / 'Documents/Codex/Projects/Socrabrand/work'
PRIMARY = ROOT / 'ra-math-web-20261118'
BOOKS = {'concept-m1', 'concept-appendix', 'rpm-student', 'rpm-pro-student', 'rpm-appendix'}


class QuestionDeadline(Exception):
    pass


def transcribe(question, inspect=None, *, seconds=75):
    # The serial Mac worker runs on the main thread. Bound the entire read,
    # including file hydration and internal network retries, per question.
    def expired(*_):
        raise QuestionDeadline()
    previous = signal.signal(signal.SIGALRM, expired)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        return capture_source(question, inspect)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


CACHE = Path(__file__).resolve().parent / 'book-sources'


class SourceReadError(OSError):
    pass


def source_bytes(book, page):
    name = f'page-{page:03}.webp'
    group = 'rpm-projection-quality' if book in ('rpm-student', 'rpm-pro-student') else 'projection-question-layout'
    paths = [CACHE / book / name, PRIMARY / group / book / 'projection-hq' / name]
    if book == 'concept-m1':
        paths.append(ROOT / 'ra-math-missing-sections-20261120/projection-hq' / name)
    # The cache lives outside cloud-synced Documents. Verify against the deployed book edition.
    try:
        expected = json.loads((CACHE/'manifest.json').read_text())[book][str(page)]
    except FileNotFoundError:
        expected = None
    except KeyError:
        expected = None
    for index, path in enumerate(paths):
        if not index and not expected:
            continue
        try:
            data = path.read_bytes()
        except OSError as exc:
            print(f'Book {book} p{page} source={index} errno={exc.errno}',file=sys.stderr)
            continue
        if data[:4]!=b'RIFF' or data[8:12]!=b'WEBP' or (expected and hashlib.md5(data).hexdigest()!=expected):
            print(f'Book {book} p{page} source={index} validation failed',file=sys.stderr)
            continue
        return data
    raise SourceReadError('교재 원본을 읽을 수 없습니다.')


def failure(exc):
    code = getattr(exc,'code',None)
    print(f'Homework error {type(exc).__name__} status={code} errno={getattr(exc,"errno",None)}',file=sys.stderr)
    if isinstance(exc, SourceReadError):
        detail='교재 원본을 읽지 못했습니다. 원본 파일의 동기화 상태를 확인해 주세요.'
    elif isinstance(exc,(TimeoutError,QuestionDeadline,TimeoutExpired)):
        detail='교재 문항의 처리 시간이 초과됐습니다.'
    elif isinstance(exc,urllib.error.HTTPError):
        detail=f'전사 서비스 요청에 실패했습니다 (HTTP {code}).'
    elif isinstance(exc,urllib.error.URLError):
        detail='전사 서비스에 연결하지 못했습니다.'
    elif isinstance(exc,ValueError) and not isinstance(exc,json.JSONDecodeError):
        detail=str(exc)[:220]
    elif '키체인' in str(exc):
        detail='검수 Mac의 전사 서비스 인증을 확인해 주세요.'
    else:
        detail='검수 프로그램에서 문항 처리 중 오류가 발생했습니다.'
    return {'retry':transient(exc) or code==401,'detail':detail,'refresh_key':code==401}


def capture_source(question, inspect=None):
    from transcribe import capture
    book, page = question['preview_book'], question['page']
    if book not in BOOKS or not isinstance(page, int) or page < 1:
        raise ValueError('교재 원본 정보를 확인해 주세요.')
    data = source_bytes(book,page)
    with tempfile.TemporaryDirectory() as tmp:
        prior = Path.cwd()
        try:
            os.chdir(tmp)
            Path('originals').mkdir()
            (Path('originals') / f'{book}-{page}.webp').write_bytes(data)
            Path('submission.json').write_text('{"catalog":[]}')
            if inspect is None:
                from review import inspect_images as inspect
            return capture(question, inspect)
        finally:
            os.chdir(prior)


def transient(exc):
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code in (408, 429, 500, 502, 503, 504)
    return isinstance(exc, (OSError, TimeoutExpired, QuestionDeadline, urllib.error.URLError)) or '키체인' in str(exc)


def lesson(job, inspect, publish):
    # The PPT-only track ignores saved quiz overrides. Other custom quizzes need no book.
    required = {p['question_id'] for p in job['selections']}
    required.update(p['question_id'] for p in job['stage_questions']
                    if job['course']['id'] == 'rpm-application-han'
                    or not p.get('quiz_override') or p['quiz_override'].get('book_quiz'))
    catalog = {q['question_id']: q for q in job['catalog']}
    if not required.issubset(catalog):
        return {'status':'attention','summary':'제출한 문항의 교재 정보를 찾지 못했습니다.'}
    failed, retry = [], False
    for ident in sorted(required):
        q = catalog[ident]
        if ((q.get('gothic_content') or {}).get('stem') or '').strip():
            continue
        try:
            content = transcribe(q, inspect)
            publish({str(ident):content})
            q['gothic_content'] = content
        except Exception as exc:
            failed.append(f"{q['book']} {q['label']}")
            retry |= transient(exc)
            print(f'Question {ident}: {type(exc).__name__}',file=sys.stderr)
            if isinstance(exc,urllib.error.HTTPError) and exc.code in (401,403,429):
                return {'status':'attention','summary':f'전사 서비스 HTTP {exc.code}', 'retryable':retry or exc.code==401}
    if failed:
        return {'status':'attention','summary':'전사 확인 필요 · '+', '.join(failed),'retryable':retry}
    return {'status':'passed','summary':'선택한 교재 문항의 텍스트 변환을 완료했습니다.'}


if __name__ == '__main__':
    if '--lesson' in sys.argv:
        from review import job, inspect_images, publish_transcriptions
        result = lesson(job, inspect_images, publish_transcriptions)
        # Retrying this job must preserve successful per-question saves.
        for name, obj in [('submission.json',job),('result.json',result)]:
            tmp = Path(name+'.tmp')
            tmp.write_text(json.dumps(obj, ensure_ascii=False))
            tmp.chmod(0o600)
            tmp.replace(name)
    else:
        try:
            result = {'content': transcribe(json.loads(sys.stdin.buffer.readline()))}
        except Exception as exc:
            result = failure(exc)
        print(json.dumps(result))
