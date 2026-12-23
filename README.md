# SecureChat v2.0

Ứng dụng nhắn tin ẩn danh mã hóa đầu cuối (End-to-End Encrypted) chạy hoàn toàn trên trình duyệt bằng **Web Crypto API** và **BroadcastChannel API**, không cần máy chủ trung gian.

## Kiến trúc bảo mật (v2.0)

- **Trao đổi khóa & dẫn xuất khóa**: ECDH P-256 + **HKDF-SHA-256** (gắn salt theo mã phòng) để sinh khóa phiên AES-256-GCM chuẩn NIST SP 800-56A.
- **Mã hóa xác thực AEAD + AAD**: AES-256-GCM (nonce 96-bit CSPRNG, auth tag 128-bit) kèm Additional Authenticated Data (`Room | Sender | MsgID | Seq#`) chống giả mạo metadata.
- **Chữ ký số Encrypt-then-Sign**: ECDSA P-256 / SHA-256 ký trên `AAD | IV | Ciphertext` — bất kỳ chỉnh sửa nào lên ciphertext, IV hay metadata đều bị phát hiện ngay.
- **Safety Number (SAS)**: Tính mã xác minh đối xứng từ cả hai cặp khóa công khai (hiển thị dạng 6 emoji + mã hex 32 ký tự giống hệt nhau trên cả 2 thiết bị) kèm trạng thái xác minh.
- **Perfect Forward Secrecy (PFS)**: Hỗ trợ xoay khóa thủ công hoặc tự động (2/5/10 phút), đồng thời lưu lịch sử khóa theo Epoch để các tin nhắn cũ vẫn xác minh được chữ ký.
- **Anti-Replay**: Kiểm tra Seen-ID Set, Sequence # tăng đơn điệu và cửa sổ thời gian.
- **Plausible Deniability**: Lưu mật khẩu phòng giả dưới dạng mã băm SHA-256 (không lưu plaintext), hỗ trợ nhắn tin giả lập đầy đủ.
- **Panic Mode**: Nhấn `Esc` × 3 để xóa sạch khóa, phiên, storage và chuyển hướng khẩn cấp.

## Tính năng nổi bật

- Nhắn tin Markdown (`**bold**`, `*italic*`, `~~strike~~`, `` `code` ``, code block có nút sao chép, danh sách, trích dẫn).
- Gửi hình ảnh (dán từ clipboard / kéo thả / chọn tệp + xem phóng to Lightbox), gửi tệp tin (tối đa 5MB) và tin nhắn thoại mã hóa E2E.
- Ghim tin nhắn, trả lời trích dẫn, chỉnh sửa/xóa có kiểm tra quyền người gửi, thả biểu cảm toggle theo người dùng và tìm kiếm emoji bằng tiếng Việt/Anh.
- **Phòng Lab MITM**: Mô phỏng trực tiếp 3 kịch bản tấn công (Ciphertext Bit-Flip, Giả mạo Metadata AAD, Giả mạo chữ ký ECDSA) + mô phỏng Anti-Replay.
- **Trợ lý AI đa chế độ**: Chế độ phân tích cục bộ **Zero-Cloud Offline** (tóm tắt, lọc liên kết, quét rò rỉ Email/SĐT/API Key) cùng tùy chọn kết nối Gemini API hoặc Claude API.

## Chạy dự án

```bash
npm install
npm run dev
```

Mở ứng dụng, nhấn **Tham gia kênh bảo mật**, sau đó nhấn **Mở Tab thứ 2 ngay** để kiểm thử trực tiếp 2 phiên mã hóa đầu cuối.

## Kiểm tra chất lượng mã nguồn

```bash
npm run lint
npm run build
```
