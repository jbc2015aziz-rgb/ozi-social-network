const express=require("express");
const session=require("express-session");
const bcrypt=require("bcryptjs");
const multer=require("multer");
const path=require("path");
const Database=require("better-sqlite3");

const app=express(), PORT=process.env.PORT||3000;
const db=new Database("ozi.db");
db.pragma("journal_mode=WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,avatar TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS friendships(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,friend_id INTEGER,status TEXT NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,UNIQUE(user_id,friend_id));
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,text TEXT,media_type TEXT,media_url TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS likes(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER,user_id INTEGER,UNIQUE(post_id,user_id));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER,user_id INTEGER,text TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS bookmarks(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER,user_id INTEGER,UNIQUE(post_id,user_id));
CREATE TABLE IF NOT EXISTS follows(id INTEGER PRIMARY KEY AUTOINCREMENT,follower_id INTEGER,following_id INTEGER,UNIQUE(follower_id,following_id));
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,type TEXT,actor_id INTEGER,post_id INTEGER,read_at DATETIME,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,sender_id INTEGER,receiver_id INTEGER,text TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT,reporter_id INTEGER,post_id INTEGER,reason TEXT,status TEXT DEFAULT 'open',created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS admins(user_id INTEGER PRIMARY KEY,role TEXT DEFAULT 'admin');
`);

app.use(express.json({limit:"1mb"}));
app.use(express.urlencoded({extended:true}));
app.use(session({secret:process.env.SESSION_SECRET||"ozi-change-this-secret",resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:"lax"}}));
app.use("/uploads",express.static(path.join(__dirname,"uploads")));
app.use(express.static(path.join(__dirname,"public")));

const storage=multer.diskStorage({destination:(r,f,cb)=>cb(null,path.join(__dirname,"uploads")),filename:(r,f,cb)=>cb(null,Date.now()+"-"+Math.random().toString(36).slice(2)+path.extname(f.originalname))});
const upload=multer({storage,limits:{fileSize:100*1024*1024},fileFilter:(r,f,cb)=>cb(null,f.mimetype.startsWith("image/")||f.mimetype.startsWith("video/"))});

const me=req=>req.session.userId?db.prepare("SELECT id,name,email,avatar FROM users WHERE id=?").get(req.session.userId):null;
const auth=(req,res,next)=>me(req)?next():res.status(401).json({error:"กรุณาเข้าสู่ระบบ"});
const friends=(a,b)=>a===b||!!db.prepare("SELECT 1 FROM friendships WHERE user_id=? AND friend_id=? AND status='accepted'").get(a,b);

app.get("/api/me",(req,res)=>res.json({user:me(req)}));
app.post("/api/register",async(req,res)=>{const {name,email,password}=req.body;if(!name||!email||!password||password.length<6)return res.status(400).json({error:"กรอกข้อมูลให้ครบและรหัสผ่านอย่างน้อย 6 ตัวอักษร"});try{const h=await bcrypt.hash(password,10),r=db.prepare("INSERT INTO users(name,email,password) VALUES(?,?,?)").run(name,email.toLowerCase());db.prepare("UPDATE users SET password=? WHERE id=?").run(h,r.lastInsertRowid);req.session.userId=r.lastInsertRowid;res.json({user:me(req)})}catch(e){res.status(400).json({error:"อีเมลนี้มีบัญชีแล้ว"})}});
app.post("/api/login",async(req,res)=>{const u=db.prepare("SELECT * FROM users WHERE email=?").get((req.body.email||"").toLowerCase());if(!u||!(await bcrypt.compare(req.body.password||"",u.password)))return res.status(401).json({error:"อีเมลหรือรหัสผ่านไม่ถูกต้อง"});req.session.userId=u.id;res.json({user:me(req)})});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));

app.get("/api/users",auth,(req,res)=>{const q=(req.query.q||"").trim();res.json(db.prepare("SELECT id,name,email FROM users WHERE id!=? AND (name LIKE ? OR email LIKE ?) LIMIT 30").all(req.session.userId,"%"+q+"%","%"+q+"%"))});
app.post("/api/friends/:id",auth,(req,res)=>{const a=req.session.userId,b=Number(req.params.id);if(a===b)return res.status(400).json({error:"ไม่สามารถเพิ่มตัวเอง"});const tx=db.transaction(()=>{db.prepare("INSERT OR IGNORE INTO friendships(user_id,friend_id,status) VALUES(?,?,?)").run(a,b,"accepted");db.prepare("INSERT OR IGNORE INTO friendships(user_id,friend_id,status) VALUES(?,?,?)").run(b,a,"accepted")});tx();res.json({ok:true})});

app.get("/api/feed",auth,(req,res)=>{const uid=req.session.userId;const rows=db.prepare(`SELECT p.*,u.name,u.email,
(SELECT COUNT(*) FROM likes WHERE post_id=p.id) likes,
(SELECT COUNT(*) FROM comments WHERE post_id=p.id) comments,
(SELECT COUNT(*) FROM bookmarks WHERE post_id=p.id) bookmarks,
EXISTS(SELECT 1 FROM likes WHERE post_id=p.id AND user_id=?) liked,
EXISTS(SELECT 1 FROM bookmarks WHERE post_id=p.id AND user_id=?) saved
FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 100`).all(uid,uid).filter(p=>friends(uid,p.user_id));res.json(rows)});

app.post("/api/posts",auth,upload.single("media"),(req,res)=>{const f=req.file;const type=f?(f.mimetype.startsWith("image/")?"image":"video"):null;const url=f?"/uploads/"+f.filename:null;const r=db.prepare("INSERT INTO posts(user_id,text,media_type,media_url) VALUES(?,?,?,?)").run(req.session.userId,(req.body.text||"").trim(),type,url);res.json({id:r.lastInsertRowid})});
app.delete("/api/posts/:id",auth,(req,res)=>{const p=db.prepare("SELECT * FROM posts WHERE id=?").get(req.params.id);if(!p||p.user_id!==req.session.userId)return res.status(403).json({error:"ไม่มีสิทธิ์ลบโพสต์"});db.prepare("DELETE FROM likes WHERE post_id=?").run(p.id);db.prepare("DELETE FROM comments WHERE post_id=?").run(p.id);db.prepare("DELETE FROM bookmarks WHERE post_id=?").run(p.id);db.prepare("DELETE FROM posts WHERE id=?").run(p.id);res.json({ok:true})});
app.post("/api/posts/:id/like",auth,(req,res)=>{const id=Number(req.params.id),p=db.prepare("SELECT user_id FROM posts WHERE id=?").get(id);if(!p||!friends(req.session.userId,p.user_id))return res.status(404).json({error:"ไม่พบโพสต์"});const old=db.prepare("SELECT id FROM likes WHERE post_id=? AND user_id=?").get(id,req.session.userId);old?db.prepare("DELETE FROM likes WHERE id=?").run(old.id):db.prepare("INSERT INTO likes(post_id,user_id) VALUES(?,?)").run(id,req.session.userId);res.json({ok:true})});
app.post("/api/posts/:id/bookmark",auth,(req,res)=>{const id=Number(req.params.id),old=db.prepare("SELECT id FROM bookmarks WHERE post_id=? AND user_id=?").get(id,req.session.userId);old?db.prepare("DELETE FROM bookmarks WHERE id=?").run(old.id):db.prepare("INSERT INTO bookmarks(post_id,user_id) VALUES(?,?)").run(id,req.session.userId);res.json({ok:true})});
app.post("/api/posts/:id/comments",auth,(req,res)=>{const p=db.prepare("SELECT user_id FROM posts WHERE id=?").get(req.params.id),t=(req.body.text||"").trim();if(!p||!t||!friends(req.session.userId,p.user_id))return res.status(400).json({error:"ไม่สามารถแสดงความคิดเห็น"});db.prepare("INSERT INTO comments(post_id,user_id,text) VALUES(?,?,?)").run(req.params.id,req.session.userId,t);res.json({ok:true})});
app.get("/api/bookmarks",auth,(req,res)=>res.json(db.prepare(`SELECT p.*,u.name,u.email FROM bookmarks b JOIN posts p ON p.id=b.post_id JOIN users u ON u.id=p.user_id WHERE b.user_id=? ORDER BY b.id DESC`).all(req.session.userId)));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));

app.post("/api/follow/:id",auth,(req,res)=>{
 const target=Number(req.params.id); if(target===req.session.userId)return res.status(400).json({error:"ทำรายการกับตัวเองไม่ได้"});
 const old=db.prepare("SELECT id FROM follows WHERE follower_id=? AND following_id=?").get(req.session.userId,target);
 if(old) db.prepare("DELETE FROM follows WHERE id=?").run(old.id);
 else {db.prepare("INSERT OR IGNORE INTO follows(follower_id,following_id) VALUES(?,?)").run(req.session.userId,target);
 db.prepare("INSERT INTO notifications(user_id,type,actor_id) VALUES(?,?,?)").run(target,"follow",req.session.userId);}
 res.json({ok:true})
});
app.get("/api/notifications",auth,(req,res)=>{
 res.json(db.prepare(`SELECT n.*,u.name,u.email FROM notifications n JOIN users u ON u.id=n.actor_id WHERE n.user_id=? ORDER BY n.created_at DESC LIMIT 50`).all(req.session.userId))
});
app.post("/api/messages",auth,(req,res)=>{
 const to=Number(req.body.to), text=(req.body.text||"").trim();
 if(!to||!text)return res.status(400).json({error:"ข้อมูลไม่ครบ"});
 db.prepare("INSERT INTO messages(sender_id,receiver_id,text) VALUES(?,?,?)").run(req.session.userId,to,text);
 res.json({ok:true})
});
app.get("/api/messages/:id",auth,(req,res)=>{
 const id=Number(req.params.id);
 res.json(db.prepare(`SELECT m.*,u.name FROM messages m JOIN users u ON u.id=m.sender_id
 WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)
 ORDER BY m.created_at ASC`).all(req.session.userId,id,id,req.session.userId))
});
app.post("/api/reports",auth,(req,res)=>{
 const p=Number(req.body.post_id), reason=(req.body.reason||"").trim();
 if(!p||!reason)return res.status(400).json({error:"กรุณาระบุโพสต์และเหตุผล"});
 db.prepare("INSERT INTO reports(reporter_id,post_id,reason) VALUES(?,?,?)").run(req.session.userId,p,reason);
 res.json({ok:true})
});
function isAdmin(req){return !!(req.session.userId && db.prepare("SELECT 1 FROM admins WHERE user_id=?").get(req.session.userId))}
app.get("/api/admin/stats",auth,(req,res)=>{
 if(!isAdmin(req))return res.status(403).json({error:"เฉพาะ Admin"});
 res.json({
  users:db.prepare("SELECT COUNT(*) c FROM users").get().c,
  posts:db.prepare("SELECT COUNT(*) c FROM posts").get().c,
  reports:db.prepare("SELECT COUNT(*) c FROM reports WHERE status='open'").get().c,
  media:db.prepare("SELECT COUNT(*) c FROM posts WHERE media_url IS NOT NULL").get().c
 })
});
app.get("/api/admin/reports",auth,(req,res)=>{
 if(!isAdmin(req))return res.status(403).json({error:"เฉพาะ Admin"});
 res.json(db.prepare(`SELECT r.*,p.text,u.name reporter FROM reports r JOIN posts p ON p.id=r.post_id JOIN users u ON u.id=r.reporter_id ORDER BY r.created_at DESC LIMIT 100`).all())
});
app.post("/api/admin/reports/:id/close",auth,(req,res)=>{
 if(!isAdmin(req))return res.status(403).json({error:"เฉพาะ Admin"});
 db.prepare("UPDATE reports SET status='closed' WHERE id=?").run(req.params.id); res.json({ok:true})
});

app.listen(PORT,()=>console.log("ozi V2 running on http://localhost:"+PORT));
