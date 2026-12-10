"""Process selected homework using the review worker's existing source images and transcription model."""
import json
import os
import sys
import tempfile
import urllib.error
from pathlib import Path
from subprocess import TimeoutExpired

ROOT = Path.home() / 'Documents/Codex/Projects/Socrabrand/work'
PRIMARY = ROOT / 'ra-math-web-20261118'
BOOKS = {'concept-m1', 'concept-appendix', 'rpm-student', 'rpm-pro-student', 'rpm-appendix'}


def transcribe(question):
    from transcribe import capture
    book, page = question['preview_book'], question['page']
    if book not in BOOKS or not isinstance(page, int) or page < 1:
        raise ValueError('교재 원본 정보를 확인해 주세요.')
    name = f'page-{page:03}.webp'
    group = 'rpm-projection-quality' if book in ('rpm-student', 'rpm-pro-student') else 'projection-question-layout'
    source = PRIMARY / group / book / 'projection-hq' / name
    if not source.is_file() and book == 'concept-m1':
        source = ROOT / 'ra-math-missing-sections-20261120/projection-hq' / name
    if not source.is_file():
        raise ValueError('교재 원본 페이지를 확인해 주세요.')
    with tempfile.TemporaryDirectory() as tmp:
        prior = Path.cwd()
        try:
            os.chdir(tmp)
            Path('originals').mkdir()
            (Path('originals') / f'{book}-{page}.webp').symlink_to(source)
            Path('submission.json').write_text('{"catalog":[]}')
            from review import inspect_images
            return capture(question, inspect_images)
        finally:
            os.chdir(prior)


if __name__ == '__main__':
    try:
        result = {'content': transcribe(json.loads(sys.stdin.buffer.readline()))}
    except Exception as exc:
        retry = isinstance(exc, (TimeoutError, TimeoutExpired, urllib.error.URLError)) or '키체인' in str(exc)
        if isinstance(exc, urllib.error.HTTPError):
            retry = exc.code in (408, 429, 500, 502, 503, 504)
        result = {'retry': retry, 'detail': str(exc)[:220] if isinstance(exc, ValueError) else '교재 전사 서비스 연결을 확인해 주세요.'}
    print(json.dumps(result))
