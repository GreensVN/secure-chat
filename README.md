# SecureChat v2.6

Ứng dụng nhắn tin ẩn danh mã hóa đầu cuối (End-to-End Encrypted) đa thiết bị chạy hoàn toàn trên trình duyệt bằng **Web Crypto API**, **MQTT-over-WSS Zero-Knowledge Relay** và **BroadcastChannel API**.

## Kiến trúc bảo mật (v2.6)

- **Trao đổi khóa & dẫn xuất khóa**: ECDH P-256 + **HKDF-SHA-256** (gắn salt theo mã phòng) để sinh khóa phiên AES-256-GCM chuẩn NIST SP 800-56A.
- **Mã hóa xác thực AEAD + AAD**: AES-256-GCM (nonce 96-bit CSPRNG, auth tag 128-bit) kèm Additional Authenticated Data (`Room | Sender | MsgID | Seq#`) chống giả mạo metadata.
- **Chữ ký số Encrypt-then-Sign nghiêm ngặt**: ECDSA P-256 / SHA-256 ký trên `AAD | IV | Ciphertext`; xác minh chữ ký **trước khi** giải mã AES-GCM và từ chối mọi gói tin/chỉnh sửa/xoay khóa không hợp lệ.
- **Safety Number (SAS)**: Tính mã xác minh đối xứng từ cả hai cặp khóa công khai (hiển thị dạng 6 emoji + mã hex 32 ký tự giống hệt nhau trên cả 2 thiết bị) kèm trạng thái xác minh.
- **Perfect Forward Secrecy (PFS) có ký số**: Xoay khóa thủ công hoặc tự động (2/5/10 phút) với khóa chống chạy đua, bắt buộc chữ ký ECDSA của khóa trước đó và chặn phát lại Epoch cũ.
- **Anti-Replay & Dọn sạch bộ nhớ**: Kiểm tra Seen-ID Set, Sequence # tăng đơn điệu, cửa sổ thời gian 120s, và xóa sạch dữ liệu plaintext/ciphertext khỏi RAM khi tin nhắn bị xóa hoặc tự hủy.
- **Plausible Deniability**: Lưu mật khẩu phòng giả dưới dạng mã băm SHA-256 (không lưu plaintext), hỗ trợ nhắn tin giả lập đầy đủ.
- **Panic Mode**: Nhấn `Esc` × 3 hoặc nút 🚨 trên thanh tiêu đề để xóa sạch khóa, phiên, storage và chuyển hướng khẩn cấp.

## Tính năng nổi bật

- **Kết nối đa thiết bị (Multi-Device)**: Hỗ trợ chat giữa 2 thiết bị khác nhau qua Internet bằng MQTT-over-WSS Zero-Knowledge Relay (tự động failover EMQX → HiveMQ → Mosquitto, hỗ trợ custom relay) kèm BroadcastChannel cho cùng trình duyệt.
- **Chia sẻ media an toàn**: Gửi ảnh (tự động nén ảnh lớn >2.5MB, dán từ clipboard, kéo thả không nhấp nháy, xem phóng to Lightbox), gửi tệp tin (tối đa 5MB) và tin nhắn thoại mã hóa E2E.
- **Tiện ích trò chuyện**: Markdown đầy đủ, xác nhận đã nhận (`✓`) / đã đọc (`✓✓`), ghim nhiều tin nhắn kèm cuộn tới tin nhắn, tìm kiếm không khớp nhầm chuỗi base64, thả reaction và thanh thông báo tin nhắn mới khi đang cuộn lên trên.
- **Phòng Lab MITM**: Mô phỏng trực tiếp 3 kịch bản tấn công (Ciphertext Bit-Flip, Giả mạo Metadata AAD, Giả mạo chữ ký ECDSA) + mô phỏng Anti-Replay.
- **Trợ lý AI đa chế độ**: Chế độ phân tích cục bộ **Zero-Cloud Offline** cùng tùy chọn Gemini API / Claude API (lưu API key riêng biệt theo từng nhà cung cấp).

## Chạy dự án

```bash
npm install
npm run dev
```

## Kiểm tra chất lượng mã nguồn

```bash
npx tsc -b && npm run lint && npm run build
```
