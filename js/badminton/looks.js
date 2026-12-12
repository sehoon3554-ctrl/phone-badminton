// 커리어 상대 10명의 3D 겉모습 (데이터만). athlete.setLook(LOOKS[i]) 로 입힘. 배열 0..9 = 상대 1..10
//   height: 키(m, 1.63~1.88, 기본 모델 1.82) · build: 'heavy'|'slim'|'muscle'|'avg'|'big'
//   hair: 'thin_short'|'ponytail'|'buzz'|'bob'|'crew'|'fringe'|'high_ponytail'|'curly'|'middle_part'|'undercut'
//   hairColor · skin: 'light'|'medium'|'olive' · shirt · trim(소매·목 줄) · shorts
//   acc: 'headband'|'wristband'|'hairpin'|'kneepad'|'gold_wristband' 목록
// 모두 지어낸 선수: 실제 인물·상표 없음
export const LOOKS = [
  { height: 1.68, build: 'heavy', hair: 'thin_short', hairColor: '#45423f', skin: 'medium', shirt: '#e8772e', trim: '#2a3550', shorts: '#2a3550', acc: ['headband'] },
  { height: 1.63, build: 'slim', hair: 'ponytail', hairColor: '#5a3a22', skin: 'light', shirt: '#59b7e8', trim: '#eeeeee', shorts: '#eeeeee', acc: [] },
  { height: 1.80, build: 'muscle', hair: 'buzz', hairColor: '#141414', skin: 'medium', shirt: '#d9363e', trim: '#1c1c22', shorts: '#1c1c22', acc: ['wristband'] },
  { height: 1.66, build: 'avg', hair: 'bob', hairColor: '#141210', skin: 'light', shirt: '#3cc7a6', trim: '#eeeeee', shorts: '#eeeeee', acc: ['hairpin'] },
  { height: 1.85, build: 'big', hair: 'crew', hairColor: '#161616', skin: 'medium', shirt: '#8a93a3', trim: '#1c1c22', shorts: '#1c1c22', acc: ['kneepad'] },
  { height: 1.74, build: 'slim', hair: 'fringe', hairColor: '#dcc48a', skin: 'light', shirt: '#d8f03a', trim: '#1c1c22', shorts: '#1c1c22', acc: [] },
  { height: 1.70, build: 'avg', hair: 'high_ponytail', hairColor: '#121212', skin: 'medium', shirt: '#7a4fd6', trim: '#eeeeee', shorts: '#eeeeee', acc: ['headband'] },
  { height: 1.83, build: 'muscle', hair: 'curly', hairColor: '#3a2416', skin: 'olive', shirt: '#ffffff', trim: '#c8283a', shorts: '#c8283a', acc: ['wristband'] },
  { height: 1.72, build: 'slim', hair: 'middle_part', hairColor: '#141414', skin: 'light', shirt: '#1f3f8f', trim: '#ffffff', shorts: '#eeeeee', acc: [] },
  { height: 1.88, build: 'big', hair: 'undercut', hairColor: '#ece3c8', skin: 'light', shirt: '#15161c', trim: '#d4a63a', shorts: '#15161c', acc: ['gold_wristband'] },
];
