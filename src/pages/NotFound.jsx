import { Link, useLocation } from 'react-router-dom';
import { firstSegment, useTrackOnce } from '../lib/analytics';

export default function NotFound() {
  const { pathname } = useLocation();
  useTrackOnce('not_found_view', { view_path: firstSegment(pathname) }); // 6-136: 첫 칸만
  return (
    <div className="status">
      <h1 className="doc-title">문서를 찾을 수 없습니다</h1>
      <p>
        <Link to="/">홈으로 돌아가기</Link>
      </p>
    </div>
  );
}
