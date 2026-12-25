# SecureChat v2.15

Ứng dụng nhắn tin ẩn danh mã hóa đầu cuối (End-to-End Encrypted) đa thiết bị hỗ trợ cả **Chat 1-1 Riêng tư** và **Chat Nhóm E2E**, chạy hoàn toàn trên trình duyệt bằng **Web Crypto API**, **MQTT-over-WSS Zero-Knowledge Relay** và **BroadcastChannel API**.

## Kiến trúc bảo mật (v2.15)

- **Chat 1-1 Riêng tư (Direct E2E)**: Trao đổi khóa ECDH P-256 + **HKDF-SHA-256** (gắn salt theo mã phòng) chuẩn NIST SP 800-56A, tự động chặn thiết bị thứ 3 và hỗ trợ xác minh **Safety Number (SAS)** đối xứng (6 emoji + mã hex 32 ký tự).
- **Chat Nhóm E2E (Group E2E)**: Dẫn xuất khóa nhóm AES-256-GCM bằng **PBKDF2-SHA-256 (100.000 vòng)** kết hợp tùy chọn mật khẩu nhóm, xác thực chữ ký ECDSA P-256 & Anti-Replay độc lập cho từng thành viên, **hàng đợi giữ tin nhắn chờ khóa ECDSA** (không mất tin khi tin đến trước gói `PRESENCE`), hỗ trợ xoay khóa nhóm PFS (bọc riêng bằng ECDH từng thành viên) và **tự động đồng bộ Epoch cho thành viên vào sau**.
- **Chống nhầm chế độ & Link mời thông minh**: Kiểm tra khớp chế độ `direct` / `group` khi bắt tay `PRESENCE` và nhúng rõ `?mode=` trong mọi link mời.
- **Mã hóa xác thực AEAD + AAD**: AES-256-GCM (nonce 96-bit CSPRNG, auth tag 128-bit) kèm Additional Authenticated Data (`Room | Sender | MsgID | Seq#`) chống giả mạo metadata.
- **Chữ ký số Encrypt-then-Sign nghiêm ngặt**: ECDSA P-256 / SHA-256 ký trên `AAD | IV | Ciphertext`; xác minh chữ ký **trước khi** giải mã AES-GCM cho cả tin nhắn mới, **chỉnh sửa tin nhắn (EDIT E2E đồng bộ thời gian thực)** và xoay khóa PFS.
- **Anti-Replay theo Epoch & Xử lý tuần tự**: Hàng đợi giải mã tuần tự chống race-condition khi nhận gói tin dồn dập, kiểm tra Seen-ID Set, Sequence # tăng đơn điệu tách biệt theo từng `(người gửi, Epoch)` (tránh xung đột khi xoay khóa PFS), cửa sổ thời gian thích ứng (120s văn bản / 300s media lớn, chặn timestamp `NaN`), và xóa sạch RAM khi xóa hoặc tự hủy.
- **Plausible Deniability & Panic Mode**: Lưu mật khẩu phòng giả dưới dạng mã băm SHA-256; nhấn `Esc` × 3 (tự đóng hộp thoại trước khi đếm Panic) hoặc nút 🚨 để xóa sạch khóa/storage và chuyển hướng khẩn cấp; nhấn `Alt + H` để che màn hình nhanh.

## Tính năng nổi bật

- **Kết nối đa thiết bị bền bỉ**: MQTT-over-WSS Zero-Knowledge Relay (tự động failover EMQX → HiveMQ → Mosquitto, hỗ trợ custom relay) tự kiểm tra, khôi phục kết nối khi quay lại tab hoặc đổi mạng, và tự dọn tiến độ truyền tải khi rớt mạng.
- **Tên hiển thị tùy chọn**: Có thể đặt tên ngắn gọn để dễ nhận diện trong nhóm (mặc định vẫn ẩn danh `Agent-XXXXXX`), kèm dải phân cách ngày trong khung chat.
- **Gửi nhiều ảnh, video & tệp tin mạnh mẽ**: Đính kèm tối đa 6 mục mỗi lần (ảnh gốc đến **25MB** với chế độ **Nén nhanh / HD**, video đến **16MB** phát trực tiếp kèm poster/thời lượng/lightbox, tệp thường đến **12MB**), hàng đợi truyền tách biệt tin nhắn điều khiển và chunk media kèm nút **Hủy gửi**, tải xuống an toàn bằng Blob URL và Lightbox thu phóng/xoay/chép.
- **Tin nhắn thoại & Markdown đầy đủ**: Ghi âm thoại mã hóa E2E (tự động giải phóng micro an toàn khi hủy/đóng), hiển thị Markdown (in đậm, nghiêng, gạch ngang, mã nguồn, danh sách gạch đầu dòng & đánh số, liên kết tự động).
- **Phòng Lab MITM & Trợ lý AI**: Mô phỏng trực tiếp 3 kịch bản tấn công (Ciphertext Bit-Flip, Giả mạo AAD, Giả mạo chữ ký ECDSA) + Replay, kèm trợ lý phân tích **Zero-Cloud Offline** và tùy chọn Gemini / Claude API.

## Chạy dự án

```bash
npm install
npm run dev
```

## Kiểm tra chất lượng mã nguồn

```bash
npx tsc -b && npm run lint && npm run build
```
