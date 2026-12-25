# SecureChat v2.10

Ứng dụng nhắn tin ẩn danh mã hóa đầu cuối (End-to-End Encrypted) đa thiết bị hỗ trợ cả **Chat 1-1 Riêng tư** và **Chat Nhóm E2E**, chạy hoàn toàn trên trình duyệt bằng **Web Crypto API**, **MQTT-over-WSS Zero-Knowledge Relay** và **BroadcastChannel API**.

## Kiến trúc bảo mật (v2.10)

- **Chat 1-1 Riêng tư (Direct E2E)**: Trao đổi khóa ECDH P-256 + **HKDF-SHA-256** (gắn salt theo mã phòng) chuẩn NIST SP 800-56A, tự động chặn thiết bị thứ 3 và hỗ trợ xác minh **Safety Number (SAS)** đối xứng (6 emoji + mã hex 32 ký tự).
- **Chat Nhóm E2E (Group E2E)**: Dẫn xuất khóa nhóm AES-256-GCM bằng **PBKDF2-SHA-256 (100.000 vòng)** kết hợp tùy chọn mật khẩu nhóm, xác thực chữ ký ECDSA P-256 & Anti-Replay độc lập cho từng thành viên, hỗ trợ xoay khóa nhóm PFS (bọc riêng bằng ECDH từng thành viên) và **tự động đồng bộ Epoch cho thành viên vào sau**.
- **Chống nhầm chế độ & Link mời thông minh**: Kiểm tra khớp chế độ `direct` / `group` khi bắt tay `PRESENCE` và nhúng rõ `?mode=` trong mọi link mời.
- **Mã hóa xác thực AEAD + AAD**: AES-256-GCM (nonce 96-bit CSPRNG, auth tag 128-bit) kèm Additional Authenticated Data (`Room | Sender | MsgID | Seq#`) chống giả mạo metadata.
- **Chữ ký số Encrypt-then-Sign nghiêm ngặt**: ECDSA P-256 / SHA-256 ký trên `AAD | IV | Ciphertext`; xác minh chữ ký **trước khi** giải mã AES-GCM và từ chối mọi gói tin/chỉnh sửa/xoay khóa không hợp lệ.
- **Anti-Replay & Dọn sạch bộ nhớ**: Kiểm tra Seen-ID Set, Sequence # tăng đơn điệu theo từng người gửi, cửa sổ thời gian 120s, và xóa sạch dữ liệu khỏi RAM khi tin nhắn bị xóa hoặc tự hủy.
- **Plausible Deniability & Panic Mode**: Lưu mật khẩu phòng giả dưới dạng mã băm SHA-256; nhấn `Esc` × 3 hoặc nút 🚨 để xóa sạch khóa/storage và chuyển hướng khẩn cấp; nhấn `Alt + H` để che màn hình nhanh.

## Tính năng nổi bật

- **Kết nối đa thiết bị bền bỉ**: MQTT-over-WSS Zero-Knowledge Relay (tự động failover EMQX → HiveMQ → Mosquitto, hỗ trợ custom relay) tự kiểm tra và khôi phục kết nối khi quay lại tab hoặc đổi mạng.
- **Tên hiển thị tùy chọn**: Có thể đặt tên ngắn gọn để dễ nhận diện trong nhóm (mặc định vẫn ẩn danh `Agent-XXXXXX`), kèm dải phân cách ngày trong khung chat.
- **Chia sẻ media an toàn**: Gửi ảnh (tự động nén ảnh lớn >2.5MB, dán từ clipboard, kéo thả, xem Lightbox), tệp tin (tối đa 5MB) và tin nhắn thoại mã hóa E2E.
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
