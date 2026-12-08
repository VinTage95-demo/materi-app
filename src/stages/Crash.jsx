import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

/*
 * Một lỗi trong một màn hình không được làm tắt cả app (1.3.26, user 15/10).
 *
 * Bấm Syncs trên dự án 8443 ném "Cannot set properties of undefined (setting
 * 'details')" giữa lúc dựng lại cấu hình. React gỡ nguyên cây, và cái anh Vinh
 * thấy là **một cửa sổ đen** — không một chữ nào nói chuyện gì vừa xảy ra, nên
 * cũng không có gì để báo lại ngoài "đơ".
 *
 * Lưới chắn này không sửa được lỗi, nhưng nó biến một cửa sổ đen thành một câu
 * đọc được: lỗi gì, ở đâu, và bấm vào đâu để quay lại làm việc. Dữ liệu đã ghi
 * xuống đĩa vẫn còn — tải lại là thấy.
 */

export default class Crash extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: '' };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info: String(info?.componentStack || '').trim() });
    /* Vẫn in ra console để còn soi được bằng DevTools. */
    console.error('Ti-MAT dừng vì lỗi:', error, info);
  }

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash-screen">
        <div className="crash-card">
          <h1><AlertTriangle size={20} /> Ti-MAT vừa dừng giữa chừng</h1>
          <p>
            Một thao tác vừa rồi ném lỗi nên màn hình không dựng tiếp được. <strong>Dữ liệu đã lưu vẫn còn</strong> —
            dự án, vùng, mapping và ô sửa tay nằm trong thư mục dự án, không mất theo lỗi này.
          </p>
          <pre className="crash-what">{String(error?.message || error)}</pre>
          {info && (
            <details>
              <summary>Chi tiết cho người sửa</summary>
              <pre className="crash-stack">{info.split('\n').slice(0, 12).join('\n')}</pre>
            </details>
          )}
          <div className="crash-actions">
            <button type="button" className="primary-action" onClick={() => window.location.reload()}>
              <RotateCcw size={14} /> Tải lại Ti-MAT
            </button>
          </div>
          <p className="crash-note">
            Chụp lại đúng dòng chữ đỏ ở trên rồi gửi kèm khi báo lỗi — nó nói thẳng chỗ hỏng, nhanh hơn nhiều so với
            mô tả lại thao tác.
          </p>
        </div>
      </div>
    );
  }
}
