// 한국부동산원 주간 아파트 매매가격지수(서울 전체와 25개 구)를 받아 data/weekly.json 으로 저장한다.
// 실행: node tools/fetch-weekly.js
// 인증키는 깃허브에 REB_KEY 라는 이름으로 저장해 둔 값을 받는다.
// 인증키 없이 돌리면 부동산원이 지역마다 5줄만 내주므로, 화면에 찍기만 하고 파일은 저장하지 않는다.

const fs = require('fs');
const path = require('path');

const API = 'https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do';
const TABLE = 'T244183132827305'; // 통계표 "(주) 매매가격지수"
const START = '202301'; // 연도 + 그 해의 몇째 주. 이 주부터 지금까지 받는다
// 부동산원이 지역마다 붙인 번호. 서울 전체, 그리고 종로구부터 강동구까지 25개 구.
const REGIONS = [50008,
  50043, 50044, 50045,
  50047, 50048, 50049, 50050, 50051, 50052, 50053, 50054,
  50056, 50057, 50058,
  50060, 50061, 50062, 50063, 50064, 50065, 50066,
  50067, 50068, 50069, 50070];

const KEY = (process.env.REB_KEY || '').trim();

async function fetchRegion(id) {
  const rows = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({
      STATBL_ID: TABLE, DTACYCLE_CD: 'WK', CLS_ID: String(id),
      START_WRTTIME: START, Type: 'json', pIndex: String(page), pSize: '1000'
    });
    if (KEY) q.set('KEY', KEY);
    const res = await fetch(API + '?' + q);
    const body = (await res.json()).SttsApiTblData;
    // 오류일 때는 목록 없이 이유만 온다. 주소에 인증키가 들어 있으므로 주소는 찍지 않는다.
    if (!body) throw new Error('지역 ' + id + ': 부동산원이 자료 대신 오류를 보냈습니다 (응답 ' + res.status + ')');
    const got = body[1].row;
    rows.push(...got);
    if (!KEY || rows.length >= body[0].head[0].list_total_count || !got.length) break;
  }
  rows.sort((a, b) => a.WRTTIME_IDTFR_ID.localeCompare(b.WRTTIME_IDTFR_ID));
  return rows;
}

(async () => {
  const all = [];
  for (const id of REGIONS) all.push(await fetchRegion(id));

  const weeks = all[0].map(r => r.WRTTIME_DESC); // 서울 전체의 주 목록을 기준으로 삼는다
  const regions = all.map((rows, i) => {
    const byWeek = new Map(rows.map(r => [r.WRTTIME_DESC, Math.round(r.DTA_VAL * 1000) / 1000]));
    return { id: REGIONS[i], name: rows[0].CLS_NM, idx: weeks.map(w => byWeek.has(w) ? byWeek.get(w) : null) };
  });

  if (!KEY) {
    console.log('인증키가 없어 지역마다 5줄만 받았습니다. 파일은 저장하지 않습니다.');
    regions.forEach(r => console.log(r.id, r.name, r.idx.join(' ')));
    return;
  }
  // 덜 받은 자료로 좋은 파일을 덮어쓰지 않게 한다
  if (weeks.length < 100) throw new Error('받은 주가 ' + weeks.length + '개뿐이라 저장하지 않습니다');

  const now = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const out = { source: '한국부동산원 주간아파트가격동향 (매매가격지수)', fetched: now, weeks, regions };
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'weekly.json'), JSON.stringify(out));
  console.log('저장: ' + weeks.length + '주 (' + weeks[0] + ' ~ ' + weeks[weeks.length - 1] + '), 지역 ' + regions.length + '곳');
})().catch(e => { console.error(e.message); process.exit(1); });
