// 국토부 아파트 매매 실거래 자료를 구 단위로 받아 data/deals.json 으로 저장한다.
// 실행: node tools/fetch-deals.js
// 인증키는 저장소 맨 위의 key.txt 파일(키 한 줄만 적힌 파일)에서 읽는다. key.txt 는 깃허브에 올리지 않는다.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const API = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev';
const GU = { code: '11200', name: '성동구' };
const START = '202401'; // 이 달부터 지금까지 받는다

function readKey() {
  // 깃허브가 자동으로 돌릴 때는 key.txt 가 없으므로, 깃허브에 따로 저장해 둔 값을 받는다.
  if (process.env.DATA_GO_KR_KEY) return process.env.DATA_GO_KR_KEY.trim();
  const file = path.join(ROOT, 'key.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
}

function monthsFrom(start) {
  // 한국 시간 기준 이번 달까지
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const end = now.getUTCFullYear() * 100 + (now.getUTCMonth() + 1);
  const out = [];
  for (let ym = Number(start); ym <= end; ym += (ym % 100 === 12 ? 89 : 1)) out.push(String(ym));
  return out;
}

function tag(xml, name) {
  const m = xml.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>'));
  return m ? m[1].trim() : '';
}

// 받은 글자(XML)를 거래 목록으로 바꾼다. 오류 응답이면 이유를 담아 던진다.
function parsePage(text) {
  const code = tag(text, 'resultCode') || tag(text, 'returnReasonCode');
  if (!code || code.indexOf('00') !== 0) {
    throw new Error(tag(text, 'resultMsg') || tag(text, 'returnAuthMsg') || text.slice(0, 200));
  }
  const items = (text.match(/<item>[\s\S]*?<\/item>/g) || []).map(block => {
    const o = {};
    block.slice(6, -7).replace(/<(\w+)>([\s\S]*?)<\/\1>/g, (_, k, v) => { o[k] = v.trim(); return ''; });
    return o;
  });
  return { items, total: Number(tag(text, 'totalCount')) || 0 };
}

async function fetchMonth(key, ym) {
  // 인증키가 이미 주소용으로 바뀐 형태(% 포함)면 그대로, 아니면 바꿔서 붙인다.
  const k = key.indexOf('%') >= 0 ? key : encodeURIComponent(key);
  const urlOf = page => API + '?serviceKey=' + k + '&LAWD_CD=' + GU.code + '&DEAL_YMD=' + ym + '&pageNo=' + page + '&numOfRows=1000';
  const first = parsePage(await (await fetch(urlOf(1))).text());
  let items = first.items;
  // 한 달에 1000건이 넘을 때만 다음 쪽을 더 받는다.
  for (let page = 2; (page - 1) * 1000 < first.total; page++) {
    items = items.concat(parsePage(await (await fetch(urlOf(page))).text()).items);
  }
  return items;
}

async function main() {
  const key = readKey();
  if (!key) {
    console.error('key.txt 파일에 인증키가 없습니다.');
    process.exit(1);
  }
  const yms = monthsFrom(START);
  const byComplex = new Map();
  let count = 0;
  for (const ym of yms) {
    let items;
    try { items = await fetchMonth(key, ym); }
    catch (e) { console.error(ym + ' 받기 실패: ' + e.message); process.exit(1); }
    for (const o of items) {
      const id = o.aptSeq || (o.umdNm + ' ' + o.jibun + ' ' + o.aptNm);
      if (!byComplex.has(id)) {
        byComplex.set(id, { id, name: o.aptNm, dong: o.umdNm, jibun: o.jibun, road: [o.roadNm, Number(o.roadNmBonbun) || ''].join(' ').trim(), year: Number(o.buildYear) || null, deals: [] });
      }
      // 거래 한 줄: [계약일, 전용(㎡), 층, 금액(만원), 해제 여부(1/0), 거래 유형, 동]
      byComplex.get(id).deals.push([
        o.dealYear + '-' + ('0' + o.dealMonth).slice(-2) + '-' + ('0' + o.dealDay).slice(-2),
        Number(o.excluUseAr),
        Number(o.floor),
        Number(String(o.dealAmount).replace(/,/g, '')),
        o.cdealType === 'O' ? 1 : 0,
        o.dealingGbn || '',
        o.aptDong || '',
      ]);
      count++;
    }
    console.log(ym + ': ' + items.length + '건');
  }
  const complexes = [...byComplex.values()];
  complexes.forEach(c => c.deals.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)));
  complexes.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const now = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const out = { gu: GU.name, source: '국토교통부 아파트 매매 실거래가 자료 (공공데이터포털)', fetched: now, from: START, complexes };
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'deals.json'), JSON.stringify(out));
  console.log('단지 ' + complexes.length + '곳, 거래 ' + count + '건 저장 (' + now + ' 기준)');
}

main();
