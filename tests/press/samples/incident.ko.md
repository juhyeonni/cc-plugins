---
title: 결제 호출 한 줄이 47분 동안 주문을 막았다
summary: 2026년 12월 8일 결제 API 장애 보고서. 원인은 결제사가 아니라 우리 쪽 커넥션 풀이었고, 이틀이면 고칠 수 있습니다.
lang: ko
---

:::decision[A안을 지금 적용하고, B안은 다음 분기에 계획하는 것을 승인해 주세요.]
- 지금 | 결제 호출을 트랜잭션 밖으로 되돌리고 풀 알림을 추가합니다. 2일, 위험 낮음.
- 다음 분기 | 아웃박스 패턴으로 결제 재시도를 자동화합니다. 8일, 위험 중간.
- 감수할 점 | 그때까지는 커밋과 결제 사이에 서버가 멈춘 주문을 사람이 직접 재시도해야 합니다.
:::

:::figures
- 장애 시간 | 47 | 분 | 14:02–14:49
- 실패한 주문 | 3,214 | 건 | 카드가 59%
- 최고 오류율 | 38 | % | 데이터 손실 없음
- 매출 손실 | 4,100 | 만 원 | 추정치
:::

## 커넥션 20개가 모두 결제사 응답을 기다렸다

v2.31에서 결제사를 부르는 HTTP 호출이 데이터베이스 트랜잭션 안으로 옮겨졌습니다. 주문 하나가 결제사의 응답을 받을 때까지 커넥션 하나를 붙잡게 됐고, 20개뿐인 풀이 금세 바닥났습니다.[^pool]

[^pool]: 커넥션 풀은 데이터베이스 연결을 미리 만들어 돌려 쓰는 묶음입니다. 빈 연결이 없으면 새 요청은 줄을 섭니다.

:::figure[막힌 곳은 데이터베이스 앞의 커넥션 풀]{note="v2.31의 주문 요청 흐름"}
<svg viewBox="0 0 440 212" role="img" aria-label="클라이언트에서 결제 API를 거쳐 커넥션 풀, 데이터베이스로 이어진다. 커넥션 20개가 모두 사용 중이고, 결제사의 응답이 올 때까지 돌려주지 못한다." font-size="14">
<defs><marker id="m" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 .5 7 4 0 7.5" fill="none" stroke="var(--dim)" stroke-width="1.3"/></marker><marker id="mo" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 .5 7 4 0 7.5" fill="none" stroke="var(--accent)" stroke-width="1.3"/></marker>
<pattern id="slots" x="270" y="28" width="26.4" height="20" patternUnits="userSpaceOnUse"><rect width="22" height="15" fill="var(--accent)"/></pattern></defs>
<g fill="var(--ink)"><text x="0" y="69">클라이언트</text><text x="108" y="69" font-weight="700">결제 API</text><text x="336" y="204">데이터베이스</text><text x="112" y="204">결제사</text><text x="270" y="16" font-weight="700">커넥션 풀</text></g>
<g stroke="var(--dim)" stroke-width="1.2" fill="none"><path d="M74 64H101" marker-end="url(#m)"/><path d="M376 112V186" marker-end="url(#m)"/><path d="M132 80V186" marker-end="url(#m)"/></g>
<path d="M170 64H260" stroke="var(--accent)" stroke-width="2" marker-end="url(#mo)"/>
<path d="M162 199H290V112" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 4" fill="none"/>
<g font-size="13"><text x="214" y="53" text-anchor="middle" fill="var(--accent)">빈자리 대기</text><text x="440" y="16" text-anchor="end" fill="var(--accent)">20개 모두 사용 중</text><text x="122" y="138" text-anchor="end" fill="var(--dim)">HTTP 호출</text><text x="281" y="146" text-anchor="end" fill="var(--ink)">응답이 올 때까지</text><text x="281" y="166" text-anchor="end" fill="var(--ink)">돌려주지 못함</text></g>
<rect x="270" y="28" width="130" height="78" fill="url(#slots)"/>
</svg>
:::

:::figure[`COMMIT` 한 줄의 위치가 바뀌었다]{note="주문 처리 의사 코드"}
```diff
 BEGIN
 insert(order)
-COMMIT
 provider.charge(order)
+COMMIT
```
:::

:::bars[커넥션을 붙잡는 시간이 70배로 늘었다]{note="주문 한 건의 평균 점유 시간, 밀리초(ms)" highlight="v2.31"}
- v2.31 이전 | 12
- v2.31 | 840
:::

이 속도라면 풀은 :estimate[초당 약 24건]밖에 처리하지 못합니다.

:::details[처리 한도를 계산한 방법]
풀 크기를 평균 점유 시간으로 나눴습니다. 이전에는 20 ÷ 0.012초로 초당 약 1,667건, v2.31에서는 20 ÷ 0.84초로 초당 약 24건입니다. 실측값이 아닌 이론상 한도입니다.
:::

## 되돌리는 데 5분, 원인을 찾는 데 26분

알림이 울린 뒤 원인을 찾기까지 26분이 걸렸습니다. 그중 14분은 결제사 장애를 의심하며 보냈습니다.[^alert]

[^alert]: 풀 사용률 알림이 있었다면 의심할 곳이 바로 드러났을 것입니다. 후속 조치에 넣었습니다.

:::timeline[14:23의 잘못된 단서가 가장 긴 공백을 만들었다]{note="12월 8일 오후. 세로 간격은 실제 걸린 시간에 비례" highlight="14:23"}
- 14:02 | v2.31 배포
- 14:06 | 오류율 5% 초과
- 14:11 | 알림 발생, 당직자 합류
- 14:23 | 결제사 장애로 의심 | 잘못된 단서. 14분을 썼습니다.
- 14:37 | 커넥션 풀 고갈 확인
- 14:44 | 롤백 시작
- 14:49 | 오류율 정상 복귀
:::

## 실패한 주문 열에 여섯은 카드 결제였다

:::bars{note="결제 수단별 실패한 주문, 건" highlight="카드"}
- 카드 | 1,890 | 59%
- 간편결제 | 960 | 30%
- 계좌이체 | 364 | 11%
:::

## 롤백은 빨랐지만, 미리 알 방법이 없었다

| | |
|---|---|
| 잘된 점 | 롤백을 시작한 지 5분 만에 정상으로 돌아왔습니다. |
| 부족한 점 | 풀 사용률을 보는 알림이 없었습니다. 부하 테스트가 지연 0 ms인 가짜 결제사를 써서 이 문제를 잡지 못했습니다.[^load] |

[^load]: 다음 부하 테스트부터는 결제사 지연을 500 ms로 둡니다.

## A안은 이틀 만에 막고, B안은 재시도까지 없앤다

:::compare{recommend="A. 호출 위치 되돌리기"}
| | A. 호출 위치 되돌리기 | B. 아웃박스와 워커 |
|---|---|---|
| 기간 | **2일** | 8일 |
| 위험 | **낮음** | 중간 |
| 재시도 | 사람이 직접 | **자동** |
| 하는 일 | 커밋한 뒤 결제사를 부르고, 풀 알림을 추가 | 결제 요청을 주문과 함께 저장하고, 워커가 처리 |
:::

## 여기서 알 수 없는 것

- 수단별 전체 주문 수가 없어 카드 결제가 특히 취약한지는 비교할 수 없습니다.
- 매출 손실은 평균 주문 금액으로 어림한 값입니다.

## 승인되면 12월 10일부터 네 가지를 진행한다

| 기한 | 할 일 | 담당 |
|---|---|---|
| 12.10 목 | 결제 호출을 트랜잭션 밖으로 이동 | 백엔드 |
| 12.11 금 | 풀 사용률 80% 알림 추가 | SRE |
| 12.17 목 | 결제사 지연 500 ms로 부하 테스트 | QA |
| 1.15 금 | 아웃박스 설계 문서 작성 | 백엔드 |

이 보고서의 사건과 수치는 예시로 만든 가상 데이터입니다.
