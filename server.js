require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");
const QRCode = require("qrcode");
const crypto = require("crypto");
const path = require("path");

const required = ["JWT_SECRET", "XENDIT_SECRET_KEY", "XENDIT_CALLBACK_TOKEN", "ADMIN_EMAIL", "ADMIN_PASSWORD"];
for (const key of required) {
  if (!process.env[key] || process.env[key].includes("ganti_") || process.env[key].startsWith("GANTI_")) {
    console.warn(`[CONFIG] ${key} belum diisi dengan nilai asli.`);
  }
}
const app = express();
const dbPath = process.env.DB_PATH || "otokkrobux.sqlite";
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, robux INTEGER NOT NULL, price INTEGER NOT NULL,
 label TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
 roblox_username TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL,
 xendit_qr_id TEXT, qr_string TEXT, expires_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(product_id) REFERENCES products(id)
);
`);
const count = db.prepare("SELECT COUNT(*) n FROM products").get().n;
if (!count) {
  const insert = db.prepare("INSERT INTO products (robux,price,label) VALUES (?,?,?)");
  [[400,79000,"Starter"],[800,149000,"Populer"],[1700,299000,"Hemat"],[4500,749000,"Premium"],[10000,1499000,"Ultimate"]]
    .forEach(p => insert.run(...p));
}
(async () => {
  const email = (process.env.ADMIN_EMAIL || "").toLowerCase();
  const pass = process.env.ADMIN_PASSWORD || "";
  if (email && pass && !pass.startsWith("GANTI_") && pass.length >= 12) {
    const exists = db.prepare("SELECT id FROM users WHERE email=?").get(email);
    if (!exists) db.prepare("INSERT INTO users(email,password_hash,role) VALUES(?,?,?)")
      .run(email, await bcrypt.hash(pass, 12), "admin");
  }
})();

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

const sign = user => jwt.sign({ id:user.id, email:user.email, role:user.role }, process.env.JWT_SECRET, { expiresIn:"7d" });
function auth(req,res,next) {
  try {
    const token = req.cookies.ot_session;
    if (!token) return res.status(401).json({error:"Silakan login."});
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch { return res.status(401).json({error:"Sesi tidak valid. Silakan login ulang."}); }
}
function admin(req,res,next) {
  if (req.user?.role !== "admin") return res.status(403).json({error:"Akses admin diperlukan."});
  next();
}
const cookieOptions = {
  httpOnly:true, sameSite:"lax", secure:process.env.COOKIE_SECURE === "true",
  maxAge:7*24*60*60*1000, path:"/"
};
const money = n => Number.isInteger(n) && n > 0;
app.get("/api/health", (_req,res)=>res.json({ok:true,provider:"xendit-qris",mode:process.env.NODE_ENV || "development"}));
app.get("/api/products", (_req,res)=>res.json(db.prepare("SELECT id,robux,price,label FROM products WHERE active=1 ORDER BY price").all()));

app.post("/api/register", async (req,res)=>{
  const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length<10)
    return res.status(400).json({error:"Email tidak valid atau password kurang dari 10 karakter."});
  if (email === (process.env.ADMIN_EMAIL||"").toLowerCase())
    return res.status(400).json({error:"Email admin tidak dapat didaftarkan melalui halaman publik."});
  try {
    const hash=await bcrypt.hash(password,12);
    const info=db.prepare("INSERT INTO users(email,password_hash) VALUES(?,?)").run(email,hash);
    const user=db.prepare("SELECT id,email,role FROM users WHERE id=?").get(info.lastInsertRowid);
    res.cookie("ot_session",sign(user),cookieOptions).json({user});
  } catch { res.status(409).json({error:"Email sudah digunakan."}); }
});
app.post("/api/login", async (req,res)=>{
  const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
  const row=db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!row || !(await bcrypt.compare(password,row.password_hash))) return res.status(401).json({error:"Email atau password salah."});
  const user={id:row.id,email:row.email,role:row.role};
  res.cookie("ot_session",sign(user),cookieOptions).json({user});
});
app.post("/api/logout", (_req,res)=>res.clearCookie("ot_session",{httpOnly:true,sameSite:"lax",secure:process.env.COOKIE_SECURE==="true",path:"/"}).json({ok:true}));
app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));

// QRIS dynamic code: amount and product are always read from the server database.
app.post("/api/orders",auth,async (req,res)=>{
  try {
    const productId=Number(req.body.productId);
    const username=String(req.body.robloxUsername||"").trim();
    if (!Number.isInteger(productId) || !/^[A-Za-z0-9_]{3,20}$/.test(username))
      return res.status(400).json({error:"Pilih paket dan masukkan username Roblox yang valid (3–20 karakter)."});
    const product=db.prepare("SELECT * FROM products WHERE id=? AND active=1").get(productId);
    if (!product) return res.status(404).json({error:"Produk tidak ditemukan."});
    const orderId="OTK-"+crypto.randomBytes(7).toString("hex").toUpperCase();
    const referenceId=orderId;
    const payload={reference_id:referenceId,type:"DYNAMIC",currency:"IDR",amount:product.price,
      expires_at:new Date(Date.now()+30*60*1000).toISOString(),
      metadata:{store:"OTOKKROBUX",user_id:req.user.id,order_id:orderId}};
    const response=await fetch("https://api.xendit.co/qr_codes",{
      method:"POST",
      headers:{
        "Authorization":"Basic "+Buffer.from(process.env.XENDIT_SECRET_KEY+":").toString("base64"),
        "Content-Type":"application/json",
        "api-version":process.env.XENDIT_API_VERSION||"2022-07-31"
      },
      body:JSON.stringify(payload)
    });
    const data=await response.json();
    if (!response.ok) {
      console.error("Xendit create QR error",response.status,data);
      return res.status(502).json({error:"Penyedia QRIS gagal membuat kode. Periksa aktivasi QR Code dan API key Xendit."});
    }
    db.prepare(`INSERT INTO orders(id,user_id,product_id,roblox_username,amount,status,xendit_qr_id,qr_string,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(orderId,req.user.id,product.id,username,product.price,"PENDING",data.id,data.qr_string,data.expires_at||payload.expires_at);
    const qrDataUrl=await QRCode.toDataURL(data.qr_string,{width:280,margin:2});
    res.status(201).json({order:{id:orderId,robux:product.robux,amount:product.price,status:"PENDING",expiresAt:data.expires_at||payload.expires_at,qrDataUrl}});
  } catch(e) { console.error(e); res.status(500).json({error:"Tidak dapat membuat pesanan."}); }
});
app.get("/api/orders",auth,(req,res)=>{
  const rows=db.prepare(`SELECT o.id,o.roblox_username,o.amount,o.status,o.created_at,o.expires_at,p.robux
    FROM orders o JOIN products p ON p.id=o.product_id WHERE o.user_id=? ORDER BY o.created_at DESC`).all(req.user.id);
  res.json({orders:rows});
});

// Xendit QR Codes v2 callback. Verify callback token before changing an order.
app.post("/api/webhooks/xendit", (req,res)=>{
  const token=req.get("x-callback-token")||"";
  const expected=process.env.XENDIT_CALLBACK_TOKEN||"";
  const a=Buffer.from(token), b=Buffer.from(expected);
  if (!expected || a.length!==b.length || !crypto.timingSafeEqual(a,b)) return res.status(401).send("invalid callback token");
  const body=req.body||{};
  const reference=body.reference_id || body.data?.reference_id ||
    body.qr_code?.external_id || body.data?.qr_code?.external_id;
  const status=String(body.status||body.data?.status||"").toUpperCase();
  if (reference) {
    if (["COMPLETED","SUCCEEDED","PAID"].includes(status))
      db.prepare("UPDATE orders SET status='PAID' WHERE id=? AND status='PENDING'").run(reference);
    else if (["EXPIRED","FAILED"].includes(status))
      db.prepare("UPDATE orders SET status=? WHERE id=? AND status='PENDING'").run(status,reference);
  }
  res.status(200).json({received:true});
});

app.get("/api/admin/summary",auth,admin,(_req,res)=>{
  const summary=db.prepare(`SELECT COUNT(*) total,
    SUM(CASE WHEN status='PENDING' THEN 1 ELSE 0 END) pending,
    SUM(CASE WHEN status='PAID' THEN amount ELSE 0 END) revenue FROM orders`).get();
  const users=db.prepare("SELECT COUNT(*) n FROM users WHERE role='customer'").get().n;
  res.json({summary,users});
});
app.get("/api/admin/orders",auth,admin,(_req,res)=>{
  res.json({orders:db.prepare(`SELECT o.id,u.email,o.roblox_username,o.amount,o.status,o.created_at,p.robux
    FROM orders o JOIN users u ON u.id=o.user_id JOIN products p ON p.id=o.product_id ORDER BY o.created_at DESC LIMIT 300`).all()});
});
app.patch("/api/admin/products/:id",auth,admin,(req,res)=>{
  const price=Number(req.body.price), active=req.body.active===false?0:1;
  if (!money(price)) return res.status(400).json({error:"Harga tidak valid."});
  const info=db.prepare("UPDATE products SET price=?,active=? WHERE id=?").run(price,active,Number(req.params.id));
  res.json({updated:info.changes});
});
app.use("/api",(err,_req,res,_next)=>{console.error(err);res.status(500).json({error:"Kesalahan server."});});
const port=Number(process.env.PORT||3000);
app.listen(port, "0.0.0.0", ()=>console.log(`OTOKKROBUX PRO running on port ${port}; database=${dbPath}`));
