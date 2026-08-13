# ozi V2 Social Network

เพิ่มจาก V1:
- Follow / Unfollow
- Notifications API
- Direct Messages API + UI
- Report post
- Admin Dashboard + รายงาน + สถิติ
- โครงสร้างฐานข้อมูลพร้อมต่อยอด
- ยังคง Login/Register, friends, feed, post image/video, like, comment, bookmark, delete

## Run
1. Node.js 18+
2. `npm install`
3. `npm start`
4. เปิด http://localhost:3000

## ตั้ง Admin
หลังสมัครสมาชิก ให้เปิด SQLite `ozi.db` แล้วรัน:
`INSERT OR REPLACE INTO admins(user_id,role) VALUES(1,'admin');`
เปลี่ยน `1` เป็น id ของบัญชีเจ้าของระบบ

## หมายเหตุ
นี่เป็น V2 ที่พร้อมพัฒนา/ทดสอบบนเซิร์ฟเวอร์ แต่การเปิดสาธารณะจริงควรใช้ HTTPS, secret ที่สุ่ม, PostgreSQL, object storage/CDN, rate limiting, validation และระบบ backup.
