# ECO-NEXUS

3D 섬 도시에서 직접 녹지를 그리고 강우에 따른 침수, 바람길, 지표 온도 변화를 비교합니다.

[시뮬레이터 실행](https://leejuhan-1214.github.io/eco-nexus/) · [실험 방법과 빌드 안내](EcoNexus/README.md) · [무제한 녹지 실험 검증](EcoNexus/Tests/무제한_검증.md)

![섬 전체 전경](city.png)

## 실행 방법

GitHub의 **Code → Download ZIP**을 눌러 압축을 풀고 최상위 폴더의 `index.html`을 Chrome 또는 Edge로 여세요. WebGL을 지원하는 브라우저에서 오프라인으로 실행할 수 있습니다.

**AI 배치 → AI 후보 시뮬레이션**에서 직접 그린 안과 예산 AI, 예산 무시 AI, 무제한 AI를 비교합니다. 무제한 AI는 예산과 철거 동수, 녹지 면적 한도를 풀고 침수를 줄이는 입지를 탐색합니다. 허용 필지에서 시험한 후보 중 최대 시가지 침수 면적이 가장 작은 안을 보여줍니다.

## 프로젝트 구성

- [브라우저 소스와 빌드 도구](EcoNexus/Tools)
- [지형과 토지 피복 데이터](EcoNexus/Content/MapData)
- [시뮬레이션 검증 코드](EcoNexus/Tests)
- [언리얼 엔진용 C++ 소스](EcoNexus/Source)

지도는 합성 지형이며 비용과 기상 조건은 실험용 가정입니다.
