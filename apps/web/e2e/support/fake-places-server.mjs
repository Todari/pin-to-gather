import http from 'node:http';

const port = Number(process.env.FAKE_PLACES_PORT ?? 18090);

function writeJson(response, status, value) {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  response.end(JSON.stringify(value));
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? `localhost:${port}`}`);

  if (url.pathname === '/healthz') {
    writeJson(response, 200, {ok: true});
    return;
  }

  if (request.method !== 'GET' || url.pathname !== '/v1/search/local.json') {
    writeJson(response, 404, {error: 'not found'});
    return;
  }

  const query = url.searchParams.get('query')?.trim() || '테스트 장소';
  const items = Array.from({length: 5}, (_, index) => ({
    title: `<b>${query}</b> 후보 ${index + 1}`,
    address: `서울특별시 테스트로 ${index + 1}`,
    roadAddress: `서울특별시 테스트로 ${index + 1}`,
    mapx: String(1269700000 + index * 10000),
    mapy: String(375660000 + index * 10000),
    category: '음식점>카페',
    description: `${query} 여행 중 쉬어가기 좋은 장소`,
    // 실제 지역 검색은 상세 링크가 비어 있는 경우가 많다. 첫 결과로 이름 검색 폴백을 검증한다.
    link: index === 0 ? '' : `https://map.naver.com/p/entry/place/e2e-${index + 1}`,
  }));
  writeJson(response, 200, {items});
});

server.listen(port, '127.0.0.1');

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
