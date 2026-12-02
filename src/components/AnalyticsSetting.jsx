import { setAnalyticsOn, useAnalyticsOn } from '../lib/analytics';

/**
 * 이용 현황 분석 켜기·끄기 (SPEC 6-135). 푸터에 두어 로그인 전에도 쓸 수 있다. 기본은 켜짐.
 * 선택은 이 기기(브라우저·앱)에만 저장하고 서버에는 보내지 않는다. 끄면 바로 멈추고 다음 실행부터 분석 도구를 불러오지 않는다.
 */
export default function AnalyticsSetting() {
  const on = useAnalyticsOn();
  return (
    <div className="analytics-setting">
      <label className="analytics-setting-label">
        <input type="checkbox" checked={on} onChange={(e) => setAnalyticsOn(e.target.checked)} /> 이용 현황 분석
      </label>
      <small className="hint">
        방문한 화면·기기·대략적인 지역 등을 통계로만 모으며, 닉네임·이메일 같은 회원 정보와 연결하지 않습니다. 이 기기에서만 적용됩니다.
      </small>
    </div>
  );
}
