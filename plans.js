/* 하루 계획, 식당, 주차 기본값. 리프트는 이름 일부로 찾음 (예: 'sky' -> Sky Express).
   item: ride = 탈 리프트, to.lift = 그 리프트 타는 곳까지, repeat = 반복 횟수,
         prefer = 우선 코스, meal = 식당 key, home = 주차로 하산 */
(function (root) {
  const PLANS = {
    1: {
      title: '1일차 · 캘리포니아', short: '1일차 CA',
      base: { label: 'California Lodge 주차장', lift: 'tram', end: 'bot' },
      homeBy: '15:15',
      items: [
        { id: 'd1-1', t: '트램 타고 올라가서 Powderbowl로', ride: 'tram', to: { lift: 'powderbowl' } },
        { id: 'd1-2', t: 'Powderbowl 워밍업', ride: 'powderbowl', to: { lift: 'powderbowl' }, repeat: 2 },
        { id: 'd1-3', t: 'Sky Express로 이동', ride: 'powderbowl', to: { lift: 'sky' } },
        { id: 'd1-4', t: 'Sky Express → Ridge Run', ride: 'sky', to: { lift: 'sky' }, prefer: ['ridge run'], repeat: 3 },
        { id: 'd1-5', t: '점심 · Tamarack Lodge', meal: 'tamarack' },
        { id: 'd1-6', t: '오후 Sky Express → Ridge Run', ride: 'sky', to: { lift: 'sky' }, prefer: ['ridge run'], repeat: 2 },
        { id: 'd1-7', t: '하산 · 주차장으로', home: true }
      ]
    },
    2: {
      title: '2일차 · 네바다', short: '2일차 NV',
      base: { label: 'Stagecoach Lodge 주차장', lift: 'stagecoach', end: 'bot' },
      homeBy: '14:30',
      items: [
        { id: 'd2-1', t: 'Stagecoach 타고 Comet으로', ride: 'stagecoach', to: { lift: 'comet' } },
        { id: 'd2-2', t: 'Comet 블루 루프', ride: 'comet', to: { lift: 'comet' }, repeat: 2 },
        { id: 'd2-3', t: 'Dipper로 이동', ride: 'comet', to: { lift: 'dipper' } },
        { id: 'd2-4', t: 'Dipper → Big Dipper', ride: 'dipper', to: { lift: 'dipper' }, prefer: ['big dipper'], repeat: 3 },
        { id: 'd2-5', t: '점심 · East Peak Lodge', meal: 'eastpeak' },
        { id: 'd2-6', t: '오후 Dipper → Big Dipper', ride: 'dipper', to: { lift: 'dipper' }, prefer: ['big dipper'], repeat: 1 },
        { id: 'd2-7', t: '하산 · 주차장으로', home: true }
      ]
    }
  };
  // 식당: 공식 사이트 기준 위치/시간 (바뀔 수 있음). 위치는 OSM 이름 → 없으면 리프트 끝 지점.
  const DINING = [
    { key: 'tamarack', name: 'Tamarack Lodge', side: 'CA', osm: 'tamarack', anchor: { lift: 'gondola', end: 'top' }, hours: [9, 16], desc: '곤돌라 정상. 가장 큰 식당: 버거, 피자, 수프, 샐러드바' },
    { key: 'lakeview', name: 'Lakeview Lodge', side: 'CA', osm: 'lakeview', anchor: { lift: 'tram', end: 'top' }, hours: [10, 15], desc: '트램 정상. 자이로·그릭 퀵서비스, 호수 뷰' },
    { key: 'skydeck', name: 'Sky Deck', side: 'CA', osm: 'sky deck', anchor: { lift: 'sky', end: 'bot' }, hours: [10, 15], desc: 'Sky Express 타는 곳. 야외 BBQ' },
    { key: 'calodge', name: 'California Lodge', side: 'CA', osm: 'california', anchor: { lift: 'tram', end: 'bot' }, hours: [9, 17], desc: '캘리포니아 베이스. 버거, 라멘, 샐러드바' },
    { key: 'eastpeak', name: 'East Peak Lodge', side: 'NV', osm: 'east peak', anchor: { lift: 'dipper', end: 'bot' }, hours: [9, 15.5], desc: 'Dipper·Comet 타는 곳. 푸드코트와 바' },
    { key: 'stagecoach', name: 'Stagecoach Lodge', side: 'NV', osm: 'stagecoach', anchor: { lift: 'stagecoach', end: 'bot' }, hours: null, desc: '네바다 베이스 (주차장)' },
    { key: 'boulder', name: 'Boulder Lodge', side: 'NV', osm: 'boulder', anchor: { lift: 'boulder', end: 'bot' }, hours: null, desc: '네바다 베이스. 버거, 수프' }
  ];
  const LIFT_HOURS = '리프트 운영 9:00–16:00 (리프트마다 마지막 탑승이 더 이를 수 있어요)';
  const api = { PLANS, DINING, LIFT_HOURS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SKI_PLANS = api;
})(this);
