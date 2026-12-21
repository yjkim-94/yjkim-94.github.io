# 포트폴리오 사이트

생물정보학 분석과 pipeline 개발 사례를 소개하는 정적 사이트입니다. 빌드 없이 HTML, CSS, JS만으로 동작합니다.

## 미리 보기
이 폴더 안에서 아래 명령을 실행하고 `http://localhost:8123/`를 엽니다.
```
python -m http.server 8123
```
three.js 모듈은 http에서만 불러올 수 있어서, file://로 열면 나선이 그려지지 않습니다. 반드시 http로 확인하세요.

## 채워 넣을 자리표시자
- `[이름]`: 모든 `.html`의 헤더, 푸터, `<title>`
- `[이메일]`, `mailto:you@example.com`: `index.html`의 연락 섹션
- `[링크]`, `[GitHub 링크]`: `index.html`, `cases/donor-matching.html`, `side.html`. 지금은 `href="#"` + `aria-disabled="true"`라서 클릭해도 이동하지 않습니다. 실제 주소를 넣고 `aria-disabled`를 지우세요.
- `[회사·직함·기간]`: `index.html` 히어로의 경력 한 줄
- `[다음 프로젝트]`: `side.html`의 두 번째 항목
