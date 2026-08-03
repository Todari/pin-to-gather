/**
 * 지도 위 UI의 쌓임 순서. Naver 지도 내부 오버레이와 DOM UI는 서로 다른 stacking context라
 * 별도 그룹으로 관리한다.
 */
export const UI_LAYERS = {
  toolbar: 10,
  floatingControl: 10,
  legend: 12,
  placeBoard: 20,
  placeBoardToggle: 21,
  tripPlanner: 25,
  pinDetail: 30,
  toast: 80,
  guideBackdrop: 90,
  guide: 100,
} as const;

export const MAP_LAYERS = {
  tracePin: 100,
  pinnedPin: 150,
  tripRoute: 175,
  presence: 200,
  searchResult: 300,
} as const;
