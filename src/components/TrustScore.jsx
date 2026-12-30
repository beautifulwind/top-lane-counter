import { cleanTrust, trustLabel, trustText } from '../lib/trust';

/**
 * 빌드 신뢰도 숫자 (090): 빌드 탭·[더보기]·목록 카드·내 빌드·운영자 화면이 예전 추천 숫자 자리에 쓴다.
 * compact: 숫자만(빌드 탭·[더보기]). 평가가 없으면(090 전 DB 포함) 「-」. 읽는 이름은 「신뢰도 72」 / 「신뢰도 평가 없음」. 평가 인원수는 보이지 않는다.
 */
export default function TrustScore({ value, compact = false, className = '' }) {
  const n = cleanTrust(value);
  return (
    <span className={`trust-score${n === null ? ' none' : ''}${className ? ` ${className}` : ''}`}>
      {!compact && <span className="trust-score-label" aria-hidden="true">신뢰도</span>}
      <span aria-hidden="true">{trustText(n)}</span>
      <span className="sr-only">{trustLabel(n)}</span>
    </span>
  );
}
