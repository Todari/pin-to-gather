import type {Pin, PinEvaluation} from '@pin-to-gather/protocol';
import {PIN_COLORS} from '@pin-to-gather/ui';

export type PinBucket = Pin['bucket'];
export type PlanningCategory = Pin['planningCategory'];
export type PinReaction = PinEvaluation['reaction'];

export const PLACE_BUCKETS: ReadonlyArray<{
  value: PinBucket;
  label: string;
  description: string;
}> = [
  {value: 'selected', label: '갈 곳', description: '이번 모임에서 방문하기로 정한 장소'},
  {value: 'candidate', label: '유력 후보', description: '조금 더 이야기해볼 장소'},
  {value: 'inbox', label: '수집함', description: '아직 충분히 평가하지 않은 장소'},
  {value: 'later', label: '다음 기회', description: '좋지만 이번 일정에는 넣지 않은 장소'},
  {value: 'excluded', label: '제외', description: '이번 모임의 조건과 맞지 않는 장소'},
];

export const PLACE_BUCKET_COLORS: Record<PinBucket, string> = {
  selected: PIN_COLORS.orange,
  candidate: PIN_COLORS.butter,
  inbox: PIN_COLORS.mint,
  later: PIN_COLORS.sky,
  excluded: '#C9B6FF',
};

export const PLANNING_CATEGORIES: ReadonlyArray<{
  value: PlanningCategory;
  label: string;
}> = [
  {value: 'food', label: '식사'},
  {value: 'cafe', label: '카페'},
  {value: 'drink', label: '술'},
  {value: 'activity', label: '놀거리'},
  {value: 'stay', label: '숙소'},
  {value: 'other', label: '기타'},
];

export const PIN_REACTIONS: ReadonlyArray<{
  value: PinReaction;
  label: string;
  compactLabel: string;
}> = [
  {value: 'want', label: '가고 싶어요', compactLabel: '가고 싶음'},
  {value: 'okay', label: '괜찮아요', compactLabel: '괜찮음'},
  {value: 'pass', label: '이번엔 어려워요', compactLabel: '어려움'},
];

export function bucketLabel(bucket: PinBucket): string {
  return PLACE_BUCKETS.find(option => option.value === bucket)?.label ?? bucket;
}

export function planningCategoryLabel(category: PlanningCategory): string {
  return PLANNING_CATEGORIES.find(option => option.value === category)?.label ?? category;
}

export function reactionLabel(reaction: PinReaction): string {
  return PIN_REACTIONS.find(option => option.value === reaction)?.label ?? reaction;
}

export function countPinReactions(evaluations: PinEvaluation[]): Record<PinReaction, number> {
  const counts: Record<PinReaction, number> = {want: 0, okay: 0, pass: 0};
  for (const evaluation of evaluations) counts[evaluation.reaction] += 1;
  return counts;
}

export function groupPlannedPins(pins: Pin[]): Record<PinBucket, Pin[]> {
  const grouped: Record<PinBucket, Pin[]> = {
    inbox: [],
    candidate: [],
    selected: [],
    later: [],
    excluded: [],
  };
  for (const pin of pins) {
    if (pin.state === 'pinned') grouped[pin.bucket].push(pin);
  }
  grouped.selected.sort((a, b) => {
    const dateA = a.scheduledDate ?? '9999-12-31';
    const dateB = b.scheduledDate ?? '9999-12-31';
    const dateOrder = dateA.localeCompare(dateB);
    if (dateOrder !== 0) return dateOrder;
    const orderA = a.visitOrder && a.visitOrder > 0 ? a.visitOrder : Number.MAX_SAFE_INTEGER;
    const orderB = b.visitOrder && b.visitOrder > 0 ? b.visitOrder : Number.MAX_SAFE_INTEGER;
    return orderA - orderB || a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
  });
  return grouped;
}
