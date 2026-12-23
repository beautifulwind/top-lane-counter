import { buildLabel, isInfluencerBuild } from '../lib/wikiBuild';

/**
 * 빌드 이름 (탭·제목): 처음 만든 분이 지금 장인이면 이름 앞에 진홍 "장인 빌드" (046, SPEC 6-32 · 6-33).
 * editors: 다른 사람이 고쳤으면 옆에 작게 "이후 N명이 수정했습니다" (build.editors = 처음 만든 분을 뺀 기여자 수)
 * tag: false면 "장인 빌드" 배지를 빼고 이름만 (design-1 D·E: /builds 줄처럼 작성자 「장인」 태그가 이미 보이는 곳)
 */
/** 실제 장인 빌드 배지 — 사이트 어디서나 같은 모습(6-160: 홈 인기 카드도 이것을 그대로 쓴다) */
export function InfluencerBuildTag() {
  return <span className="inf-build-tag">장인 빌드</span>;
}

export default function BuildTitle({ build, index = 0, editors = false, tag = true }) {
  if (!isInfluencerBuild(build) || !tag) return buildLabel(build, index);
  const n = build.editors ?? 0;
  return (
    <>
      <InfluencerBuildTag />
      {build.name && <>{' '}{build.name}</>}
      {editors && n > 0 && <>{' '}<small className="inf-build-edits">이후 {n}명이 수정했습니다</small></>}
    </>
  );
}
