/* =====================================================================
   KQ Store backend - Node + Mongoose + MongoDB
   Run:  node backend/server.js  (from project root) -> http://localhost:3000
   .env in backend/:
     PORT=3000
     MONGO_URI=mongodb://127.0.0.1:27017/kqshop
   ===================================================================== */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const mongoose = require("mongoose");

const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/kqshop";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_QTY = 10;
const UPDATABLE_PRODUCT_FIELDS = [
  "name",
  "category",
  "colorway",
  "price",
  "salePrice",
  "featured",
  "images",
  "tint",
  "sizes",
  "description",
  "stock",
];

// ---------- Mongoose Schemas & Models ----------
const productSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    category: { type: String, required: true },
    colorway: { type: String, required: true },
    price: { type: Number, required: true },
    salePrice: { type: Number },
    featured: { type: Boolean, default: false },
    stock: { type: Number, default: 0, min: 0 },
    images: { type: [String], default: [] },
    tint: { type: String, default: "none" },
    sizes: { type: [Number], default: [] },
    description: { type: String, default: "" },
  },
  { versionKey: false }
);

const userSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    salt: { type: String, required: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

const sessionSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true },
    userId: { type: String, required: true },
  },
  { versionKey: false }
);

const orderLineSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    name: { type: String, required: true },
    colorway: { type: String, required: true },
    size: { type: Number, required: true },
    qty: { type: Number, required: true },
    price: { type: Number, required: true },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, default: null },
    status: { type: String, default: "confirmed", enum: ["confirmed", "cancelled"] },
    date: { type: String, required: true },
    lines: { type: [orderLineSchema], required: true },
    total: { type: Number, required: true },
    payment: { type: String, required: true },
    shipTo: {
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, required: true },
      address: { type: String, required: true },
    },
  },
  { versionKey: false }
);

// ----- Cart (one cart per signed-in user) -----
const cartItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    size: { type: Number, required: true },
    qty: { type: Number, required: true, min: 1, max: MAX_QTY },
  },
  { _id: false }
);

const cartSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true },
    items: { type: [cartItemSchema], default: [] },
    updatedAt: { type: String },
  },
  { versionKey: false }
);

const Product = mongoose.model("Product", productSchema);
const User = mongoose.model("User", userSchema);
const Session = mongoose.model("Session", sessionSchema);
const Order = mongoose.model("Order", orderSchema);
const Cart = mongoose.model("Cart", cartSchema);

// ---------- Seed Products ----------
const SEED_PRODUCTS = [
  {
    id: "kq63-neon-pink",
    name: "Padidas Adizero Select 3.0 KQ63",
    category: "men",
    colorway: "Neon Pink / White / Lime Green",
    price: 5800,
    featured: true,
    images: ["images/shoe-pink.png", "images/shoe-laces.png"],
    tint: "none",
    sizes: [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5],
    description:
      "Basketball shoe from the Kevin Quiambao × Quiccs collaboration, in a neon pink upper with white stripes and a lime green midsole.",
  },
  {
    id: "kq63-court-blue",
    name: "Padidas Adizero Select 3.0 KQ63",
    category: "men",
    colorway: "Court Blue / White",
    price: 5800,
    salePrice: 4640,
    featured: true,
    images: ["images/shoe-pink.png"],
    tint: "hue-rotate(250deg)",
    sizes: [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5],
    description: "The KQ63 in a cool court-blue colorway. Same fit and feel, different look.",
  },
  {
    id: "kq63-solar-orange",
    name: "Padidas Adizero Select 3.0 KQ63",
    category: "men",
    colorway: "Solar Orange / White",
    price: 5800,
    featured: true,
    images: ["images/shoe-pink.png"],
    tint: "hue-rotate(50deg)",
    sizes: [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5],
    description: "A bold orange colorway of the KQ63 for players who like to stand out.",
  },
  {
    id: "kq63-wmns-pink",
    name: "Padidas Adizero Select 3.0 KQ63 W",
    category: "women",
    colorway: "Neon Pink / White",
    price: 5400,
    featured: true,
    images: ["images/shoes-pair.png", "images/shoe-pink.png"],
    tint: "none",
    sizes: [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5],
    description: "Women's fit of the KQ63 in the signature neon pink colorway.",
  },
  {
    id: "kq63-wmns-lime",
    name: "Padidas Adizero Select 3.0 KQ63 W",
    category: "women",
    colorway: "Lime / White",
    price: 5400,
    images: ["images/shoe-pink.png"],
    tint: "hue-rotate(130deg)",
    sizes: [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5],
    description: "Women's fit of the KQ63 in a fresh lime colorway.",
  },
  {
    id: "kq63-wmns-violet",
    name: "Padidas Adizero Select 3.0 KQ63 W",
    category: "women",
    colorway: "Violet / White",
    price: 5400,
    salePrice: 4320,
    images: ["images/shoe-pink.png"],
    tint: "hue-rotate(290deg)",
    sizes: [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5],
    description: "Women's fit of the KQ63 in a deep violet colorway.",
  },
  {
    id: "kq63-kids-pink",
    name: "Padidas Adizero Select 3.0 KQ63 Kids",
    category: "kids",
    colorway: "Neon Pink / White",
    price: 3200,
    images: ["images/shoe-pink.png"],
    tint: "none",
    sizes: [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5],
    description: "Kids' version of the KQ63 so the next generation can play in style.",
  },
  {
    id: "kq63-kids-sky",
    name: "Padidas Adizero Select 3.0 KQ63 Kids",
    category: "kids",
    colorway: "Sky Blue / White",
    price: 3200,
    salePrice: 2560,
    images: ["images/shoe-pink.png"],
    tint: "hue-rotate(250deg)",
    sizes: [3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5],
    description: "Kids' KQ63 in a bright sky-blue colorway.",
  },
];

async function seedProductsIfEmpty() {
  const count = await Product.countDocuments();
  if (count === 0) {
    await Product.insertMany(SEED_PRODUCTS.map((p) => ({ stock: 20, ...p })));
  }
}

// Products saved before stock existed get 20 pieces so they can still be bought.
async function ensureStockField() {
  await Product.updateMany({ stock: { $exists: false } }, { $set: { stock: 20 } });
}

// Creates the first admin account if it does not exist yet.
// Change these in backend/.env:  ADMIN_EMAIL=...   ADMIN_PASSWORD=...
async function seedAdminIfMissing() {
  const email = (process.env.ADMIN_EMAIL || "admin@kqstore.com").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "admin12345";

  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== "admin") await User.updateOne({ email }, { $set: { role: "admin" } });
    return;
  }
  const salt = crypto.randomBytes(16).toString("hex");
  await User.create({
    id: crypto.randomBytes(8).toString("hex"),
    name: "Admin",
    email,
    salt,
    passwordHash: hashPassword(password, salt),
    role: "admin",
    createdAt: new Date().toISOString(),
  });
  console.log(`Admin account created: ${email}`);
}

const currentPrice = (p) => Number(p.salePrice ?? p.price);

// ---------- Helpers ----------
class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(data, null, 2));
}

function pickAllowed(body, allowedKeys) {
  const updates = {};
  for (const key of allowedKeys) {
    if (body && body[key] !== undefined) updates[key] = body[key];
  }
  return updates;
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let settled = false;
    const done = (fn, val) => {
      if (!settled) {
        settled = true;
        fn(val);
      }
    };

    req.on("error", (err) => done(reject, new HttpError(400, err.message || "Invalid request stream.")));
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > limit) done(reject, new HttpError(413, "Body too large."));
    });
    req.on("end", () => {
      if (!raw) return done(resolve, {});
      try {
        done(resolve, JSON.parse(raw));
      } catch {
        done(reject, new HttpError(400, "Body must be valid JSON."));
      }
    });
  });
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role || "user",
  createdAt: u.createdAt,
});

async function getUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) return null;
  const session = await Session.findOne({ token }).lean();
  if (!session) return null;
  return User.findOne({ id: session.userId }).lean();
}

function requireUser(user) {
  if (!user) throw new HttpError(401, "Sign in required. Send header: Authorization: Bearer <token>");
  return user;
}

function requireAdmin(user) {
  requireUser(user);
  if (user.role !== "admin") throw new HttpError(403, "Admin access only.");
  return user;
}

// ---------- Validation ----------
function validateAuth(v, isRegister) {
  const e = {};
  const str = (x) => (typeof x === "string" ? x : "");
  if (isRegister && str(v.name).trim().length < 2) e.name = "Enter your name (at least 2 characters).";
  if (!str(v.email).trim()) e.email = "Enter your email.";
  else if (!EMAIL_RE.test(v.email.trim())) e.email = "Enter a valid email address.";
  if (!str(v.password)) e.password = "Enter your password.";
  else if (isRegister && v.password.length < 8) e.password = "Password must be at least 8 characters.";
  if (isRegister && v.confirm !== undefined && v.confirm !== v.password) e.confirm = "Passwords do not match.";
  return e;
}

function validateCheckout(v) {
  const e = {};
  const str = (x) => (typeof x === "string" ? x : "");
  if (str(v.name).trim().length < 2) e.name = "Enter your full name.";
  if (!EMAIL_RE.test(str(v.email).trim())) e.email = "Enter a valid email address.";
  if (str(v.phone).replace(/\D/g, "").length < 7) e.phone = "Enter a valid phone number.";
  if (str(v.address).trim().length < 5) e.address = "Enter your full address.";
  if (!["cod", "card"].includes(v.payment)) e.payment = 'Payment must be "cod" or "card".';
  if (v.payment === "card") {
    if (str(v.cardNumber).replace(/\D/g, "").length !== 16) e.cardNumber = "Enter a 16-digit card number.";
    if (str(v.cardName).trim().length < 2) e.cardName = "Enter the name on the card.";
  }
  return e;
}

async function createUniqueOrder(baseDoc, maxAttempts = 5) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = {
      ...baseDoc,
      id: "KQ-" + crypto.randomInt(10000, 100000),
    };
    try {
      return await Order.create(candidate);
    } catch (err) {
      if (err && err.code === 11000 && attempt < maxAttempts - 1) continue;
      throw err;
    }
  }
}

// Take stock away (direction -1) or put it back (direction +1) for a list of order lines.
// When taking away, it fails with a clear message if there is not enough stock.
async function adjustStock(lines, direction) {
  const totals = new Map();
  for (const l of lines) totals.set(l.productId, (totals.get(l.productId) || 0) + Number(l.qty));

  const done = [];
  for (const [productId, qty] of totals) {
    if (direction > 0) {
      await Product.updateOne({ id: productId }, { $inc: { stock: qty } });
      continue;
    }
    const res = await Product.updateOne({ id: productId, stock: { $gte: qty } }, { $inc: { stock: -qty } });
    if (res.modifiedCount === 0) {
      for (const [id, q] of done) await Product.updateOne({ id }, { $inc: { stock: q } }); // undo
      const p = await Product.findOne({ id: productId }).lean();
      const left = p && p.stock > 0 ? p.stock : 0;
      throw new HttpError(
        400,
        !p ? "Unknown product." : left === 0 ? `${p.name} (${p.colorway}) is out of stock.` : `Only ${left} left of ${p.name} (${p.colorway}).`
      );
    }
    done.push([productId, qty]);
  }
}

// ---------- Route handlers ----------
const routes = [];
const route = (method, pattern, handler) => {
  const regex = new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "/?$");
  routes.push({ method, regex, handler });
};

route("GET", "/api/health", () => ({
  status: 200,
  body: { ok: true, dbConnected: mongoose.connection.readyState === 1, time: new Date().toISOString() },
}));

// ----- Products -----
route("GET", "/api/products", async ({ query }) => {
  const cat = query.get("category") || "all";
  const sort = query.get("sort");
  const allProducts = await Product.find({}).lean();
  let list = allProducts.filter((p) => {
    if (cat === "all") return true;
    if (cat === "sale") return Boolean(p.salePrice);
    return p.category === cat;
  });
  if (query.get("featured") === "true") list = list.filter((p) => p.featured);
  if (sort === "low") list.sort((a, b) => currentPrice(a) - currentPrice(b));
  if (sort === "high") list.sort((a, b) => currentPrice(b) - currentPrice(a));
  return { status: 200, body: { count: list.length, products: list } };
});

route("GET", "/api/products/:id", async ({ params }) => {
  const product = await Product.findOne({ id: params.id }).lean();
  if (!product) throw new HttpError(404, "Product not found.");
  return { status: 200, body: product };
});

// Admin: add a product
route("POST", "/api/products", async ({ body, user }) => {
  requireAdmin(user);

  const e = {};
  const name = String(body.name || "").trim();
  const colorway = String(body.colorway || "").trim();
  const price = Number(body.price);
  const salePrice = body.salePrice === undefined || body.salePrice === "" || body.salePrice === null ? undefined : Number(body.salePrice);
  const sizes = Array.isArray(body.sizes) ? body.sizes.map(Number).filter((n) => n > 0) : [];

  if (name.length < 2) e.name = "Enter the product name.";
  if (!["men", "women", "kids"].includes(body.category)) e.category = "Category must be men, women or kids.";
  if (colorway.length < 2) e.colorway = "Enter the colorway.";
  if (!(price > 0)) e.price = "Enter a price above 0.";
  if (salePrice !== undefined && !(salePrice > 0 && salePrice < price)) e.salePrice = "Sale price must be lower than the price.";
  const stock = body.stock === undefined || body.stock === "" ? 0 : Number(body.stock);
  if (!Number.isInteger(stock) || stock < 0) e.stock = "Stock must be a whole number, 0 or more.";
  if (sizes.length === 0) e.sizes = "Enter at least one size.";
  if (Object.keys(e).length) throw new HttpError(400, "Validation failed.", e);

  const slug = (name + "-" + colorway).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const id = body.id ? String(body.id).trim() : slug;
  if (await Product.findOne({ id }).lean()) {
    throw new HttpError(409, "A product with this id already exists.", { name: "Product already exists." });
  }

  const created = await Product.create({
    id,
    name,
    category: body.category,
    colorway,
    price,
    salePrice,
    featured: Boolean(body.featured),
    images: Array.isArray(body.images) && body.images.length ? body.images : ["images/shoe-pink.png"],
    tint: body.tint || "none",
    stock,
    sizes,
    description: String(body.description || "").trim(),
  });
  return { status: 201, body: created.toObject() };
});

route("PATCH", "/api/products/:id", async ({ params, body, user }) => {
  requireAdmin(user);
  const updates = pickAllowed(body, UPDATABLE_PRODUCT_FIELDS);
  if (Object.keys(updates).length === 0) {
    throw new HttpError(400, "No valid product fields provided to update.");
  }
  if (updates.stock !== undefined) {
    updates.stock = Number(updates.stock);
    if (!Number.isInteger(updates.stock) || updates.stock < 0) {
      throw new HttpError(400, "Validation failed.", { stock: "Stock must be a whole number, 0 or more." });
    }
  }

  const updated = await Product.findOneAndUpdate(
    { id: params.id },
    { $set: updates },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) throw new HttpError(404, "Product not found.");
  return { status: 200, body: updated };
});

route("DELETE", "/api/products/:id", async ({ params, user }) => {
  requireAdmin(user);
  const deleted = await Product.findOneAndDelete({ id: params.id }).lean();
  if (!deleted) throw new HttpError(404, "Product not found.");
  return { status: 200, body: { deleted: true, id: params.id } };
});

// ----- Auth -----
route("POST", "/api/auth/register", async ({ body }) => {
  const errors = validateAuth(body, true);
  if (Object.keys(errors).length) throw new HttpError(400, "Validation failed.", errors);

  const email = body.email.trim().toLowerCase();
  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new HttpError(409, "An account with this email already exists.", { email: "Email already used." });
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const userDoc = {
    id: crypto.randomBytes(8).toString("hex"),
    name: body.name.trim(),
    email,
    salt,
    passwordHash: hashPassword(body.password, salt),
    createdAt: new Date().toISOString(),
  };
  await User.create(userDoc);

  const token = crypto.randomBytes(24).toString("hex");
  await Session.create({ token, userId: userDoc.id });
  return { status: 201, body: { token, user: publicUser(userDoc) } };
});

route("POST", "/api/auth/login", async ({ body }) => {
  const errors = validateAuth(body, false);
  if (Object.keys(errors).length) throw new HttpError(400, "Validation failed.", errors);

  const user = await User.findOne({ email: body.email.trim().toLowerCase() }).lean();
  if (!user || hashPassword(body.password, user.salt) !== user.passwordHash) {
    throw new HttpError(401, "Incorrect email or password.");
  }

  const token = crypto.randomBytes(24).toString("hex");
  await Session.create({ token, userId: user.id });
  return { status: 200, body: { token, user: publicUser(user) } };
});

route("GET", "/api/auth/me", async ({ user }) => ({
  status: 200,
  body: { user: publicUser(requireUser(user)) },
}));

async function signOutHandler({ req, user }) {
  requireUser(user);
  const token = req.headers.authorization.slice(7).trim();
  await Session.deleteOne({ token });
  return { status: 200, body: { message: "Signed out." } };
}

route("POST", "/api/auth/logout", signOutHandler);
route("DELETE", "/api/auth/session", signOutHandler);

// ----- Admin: manage accounts -----
route("GET", "/api/users", async ({ user }) => {
  requireAdmin(user);
  const users = await User.find({}).sort({ createdAt: -1 }).lean();
  return { status: 200, body: { count: users.length, users: users.map(publicUser) } };
});

route("DELETE", "/api/users/:id", async ({ params, user }) => {
  requireAdmin(user);
  if (params.id === user.id) throw new HttpError(400, "You cannot remove your own admin account.");

  const target = await User.findOne({ id: params.id }).lean();
  if (!target) throw new HttpError(404, "Account not found.");
  if (target.role === "admin") throw new HttpError(400, "Admin accounts cannot be removed here.");

  await User.deleteOne({ id: params.id });
  await Session.deleteMany({ userId: params.id }); // sign them out
  await Cart.deleteOne({ userId: params.id }); // remove their saved cart
  return { status: 200, body: { deleted: true, id: params.id } };
});

// Admin: edit an account's name or email
route("PATCH", "/api/users/:id", async ({ params, body, user }) => {
  requireAdmin(user);
  const updates = {};

  if (typeof body.name === "string") {
    if (body.name.trim().length < 2) throw new HttpError(400, "Name must be at least 2 characters.");
    updates.name = body.name.trim();
  }
  if (typeof body.email === "string") {
    const email = body.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, "Enter a valid email address.");
    const taken = await User.findOne({ email, id: { $ne: params.id } }).lean();
    if (taken) throw new HttpError(409, "That email is already used by another account.");
    updates.email = email;
  }
  if (Object.keys(updates).length === 0) throw new HttpError(400, "Nothing to update.");

  const updated = await User.findOneAndUpdate({ id: params.id }, { $set: updates }, { new: true }).lean();
  if (!updated) throw new HttpError(404, "Account not found.");
  return { status: 200, body: { user: publicUser(updated) } };
});

// ----- Admin: upload a product picture -----
route("POST", "/api/admin/upload", async ({ body, user }) => {
  requireAdmin(user);

  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ""));
  if (!m) throw new HttpError(400, "Upload a PNG, JPG, WEBP or GIF picture.");

  const buffer = Buffer.from(m[2], "base64");
  if (buffer.length > 5 * 1024 * 1024) throw new HttpError(413, "Picture is larger than 5 MB.");

  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  const dir = path.join(SITE_DIR, "images");
  await fs.promises.mkdir(dir, { recursive: true });
  const name = "product-" + crypto.randomBytes(6).toString("hex") + "." + ext;
  await fs.promises.writeFile(path.join(dir, name), buffer);

  return { status: 201, body: { path: "images/" + name } };
});

// ----- Admin: manage all orders (checkout) -----
route("GET", "/api/admin/orders", async ({ user }) => {
  requireAdmin(user);
  const orders = await Order.find({}).sort({ date: -1 }).lean();
  return { status: 200, body: { count: orders.length, orders } };
});

route("PATCH", "/api/admin/orders/:id", async ({ params, body, user }) => {
  requireAdmin(user);
  if (!["confirmed", "cancelled"].includes(body.status)) {
    throw new HttpError(400, 'Status must be "confirmed" or "cancelled".');
  }
  const before = await Order.findOne({ id: params.id }).lean();
  if (!before) throw new HttpError(404, "Order not found.");
  if (before.status !== body.status) {
    await adjustStock(before.lines, body.status === "cancelled" ? 1 : -1);
  }
  const updated = await Order.findOneAndUpdate({ id: params.id }, { $set: { status: body.status } }, { new: true }).lean();
  if (!updated) throw new HttpError(404, "Order not found.");
  return { status: 200, body: updated };
});

route("DELETE", "/api/admin/orders/:id", async ({ params, user }) => {
  requireAdmin(user);
  const deleted = await Order.findOneAndDelete({ id: params.id }).lean();
  if (!deleted) throw new HttpError(404, "Order not found.");
  return { status: 200, body: { deleted: true, id: params.id } };
});

// ----- Cart -----
// Returns the user's cart with product name/price filled in from the Product collection.
async function cartWithDetails(userId) {
  const cart = await Cart.findOne({ userId }).lean();
  const items = cart ? cart.items : [];
  const products = await Product.find({ id: { $in: items.map((i) => i.productId) } }).lean();

  const lines = items
    .map((i) => {
      const p = products.find((x) => x.id === i.productId);
      if (!p) return null;
      return {
        productId: p.id,
        name: p.name,
        colorway: p.colorway,
        image: p.images[0],
        size: i.size,
        qty: i.qty,
        price: currentPrice(p),
      };
    })
    .filter(Boolean);

  return {
    items: lines,
    total: lines.reduce((s, l) => s + l.price * l.qty, 0),
  };
}

// Get my cart
route("GET", "/api/cart", async ({ user }) => {
  requireUser(user);
  return { status: 200, body: await cartWithDetails(user.id) };
});

// Add to cart (adds qty if the same product + size is already in the cart)
route("POST", "/api/cart", async ({ body, user }) => {
  requireUser(user);

  const productId = body.productId;
  const size = Number(body.size);
  const qty = Number(body.qty ?? 1);

  const product = await Product.findOne({ id: productId }).lean();
  if (!product) throw new HttpError(400, "Unknown productId.");
  if (!product.sizes.includes(size)) throw new HttpError(400, `Size ${body.size} is not available.`);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    throw new HttpError(400, `qty must be a whole number from 1 to ${MAX_QTY}.`);
  }
  const available = product.stock ?? 0;
  if (available < 1) throw new HttpError(400, "This product is out of stock.");

  let cart = await Cart.findOne({ userId: user.id });
  if (!cart) cart = new Cart({ userId: user.id, items: [] });

  const existing = cart.items.find((i) => i.productId === productId && i.size === size);
  if (existing) existing.qty = Math.min(existing.qty + qty, MAX_QTY, available);
  else cart.items.push({ productId, size, qty: Math.min(qty, available) });

  cart.updatedAt = new Date().toISOString();
  await cart.save();

  return { status: 201, body: await cartWithDetails(user.id) };
});

// Change the quantity of one item
route("PATCH", "/api/cart/:productId/:size", async ({ params, body, user }) => {
  requireUser(user);
  const qty = Number(body.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
    throw new HttpError(400, `qty must be a whole number from 1 to ${MAX_QTY}.`);
  }

  const cart = await Cart.findOne({ userId: user.id });
  const item = cart && cart.items.find((i) => i.productId === params.productId && i.size === Number(params.size));
  if (!item) throw new HttpError(404, "Item not in cart.");

  item.qty = qty;
  cart.updatedAt = new Date().toISOString();
  await cart.save();
  return { status: 200, body: await cartWithDetails(user.id) };
});

// Remove one item
route("DELETE", "/api/cart/:productId/:size", async ({ params, user }) => {
  requireUser(user);
  await Cart.updateOne(
    { userId: user.id },
    { $pull: { items: { productId: params.productId, size: Number(params.size) } } }
  );
  return { status: 200, body: await cartWithDetails(user.id) };
});

// Empty the cart
route("DELETE", "/api/cart", async ({ user }) => {
  requireUser(user);
  await Cart.updateOne({ userId: user.id }, { $set: { items: [] } });
  return { status: 200, body: { items: [], total: 0 } };
});

// ----- Orders -----
route("POST", "/api/orders", async ({ body, user }) => {
  const errors = validateCheckout(body);
  if (!Array.isArray(body.items) || body.items.length === 0) errors.items = "Your bag is empty.";
  if (Object.keys(errors).length) throw new HttpError(400, "Validation failed.", errors);

  const products = await Product.find({}).lean();
  const lines = body.items.map((item, i) => {
    const productId = item.productId || item.id;
    const product = products.find((p) => p.id === productId);
    if (!product) throw new HttpError(400, `Item ${i + 1}: unknown productId "${productId}".`);
    const size = Number(item.size);
    if (!product.sizes.includes(size)) throw new HttpError(400, `Item ${i + 1}: size ${item.size} is not available.`);
    const qty = Number(item.qty ?? item.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      throw new HttpError(400, `Item ${i + 1}: qty must be a whole number from 1 to ${MAX_QTY}.`);
    }
    return {
      productId: product.id,
      name: product.name,
      colorway: product.colorway,
      size,
      qty,
      price: currentPrice(product),
    };
  });

  await adjustStock(lines, -1); // fails here if there is not enough stock
  let created;
  try {
  created = await createUniqueOrder({
    userId: user ? user.id : null,
    status: "confirmed",
    date: new Date().toISOString(),
    lines,
    total: lines.reduce((sum, l) => sum + l.price * l.qty, 0),
    payment:
      body.payment === "card"
        ? "Card ending " + body.cardNumber.replace(/\D/g, "").slice(-4)
        : "Cash on delivery",
    shipTo: {
      name: body.name.trim(),
      email: body.email.trim().toLowerCase(),
      phone: body.phone.trim(),
      address: body.address.trim(),
    },
  });
  } catch (err) {
    await adjustStock(lines, 1); // order failed: put the stock back
    throw err;
  }

  // Order placed: empty the saved cart in MongoDB
  if (user) await Cart.updateOne({ userId: user.id }, { $set: { items: [] } });

  const orderObj = created.toObject();
  return { status: 201, body: orderObj };
});

route("GET", "/api/orders", async ({ user }) => {
  requireUser(user);
  const orders = await Order.find({ userId: user.id }).sort({ date: -1 }).lean();
  return { status: 200, body: { count: orders.length, orders } };
});

route("GET", "/api/orders/lookup/:id", async ({ params, query }) => {
  const email = (query.get("email") || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new HttpError(400, "Provide a valid email query parameter to look up an order.");
  }
  const order = await Order.findOne({ id: params.id, "shipTo.email": email }).lean();
  if (!order) throw new HttpError(404, "Order not found.");
  return { status: 200, body: order };
});

route("GET", "/api/orders/:id", async ({ params, user }) => {
  requireUser(user);
  const order = await Order.findOne({ id: params.id, userId: user.id }).lean();
  if (!order) throw new HttpError(404, "Order not found.");
  return { status: 200, body: order };
});

route("PATCH", "/api/orders/:id", async ({ params, body, user }) => {
  requireUser(user);

  const updates = {};
  if (body.shipTo && typeof body.shipTo === "object") {
    if (typeof body.shipTo.name === "string" && body.shipTo.name.trim()) {
      updates["shipTo.name"] = body.shipTo.name.trim();
    }
    if (typeof body.shipTo.phone === "string" && body.shipTo.phone.trim()) {
      updates["shipTo.phone"] = body.shipTo.phone.trim();
    }
    if (typeof body.shipTo.address === "string" && body.shipTo.address.trim()) {
      updates["shipTo.address"] = body.shipTo.address.trim();
    }
  }
  if (body.status && ["confirmed", "cancelled"].includes(body.status)) {
    updates.status = body.status;
  }

  if (Object.keys(updates).length === 0) {
    throw new HttpError(400, "No valid order fields provided to update.");
  }

  const before = await Order.findOne({ id: params.id, userId: user.id }).lean();
  if (!before) throw new HttpError(404, "Order not found.");
  if (updates.status && updates.status !== before.status) {
    await adjustStock(before.lines, updates.status === "cancelled" ? 1 : -1);
  }

  const updated = await Order.findOneAndUpdate(
    { id: params.id, userId: user.id },
    { $set: updates },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) throw new HttpError(404, "Order not found.");
  return { status: 200, body: updated };
});

route("DELETE", "/api/orders/:id", async ({ params, user }) => {
  requireUser(user);
  const deleted = await Order.findOneAndDelete({ id: params.id, userId: user.id }).lean();
  if (!deleted) throw new HttpError(404, "Order not found.");
  return { status: 200, body: { deleted: true, id: params.id } };
});

route("POST", "/api/orders/:id/cancel", async ({ params, user }) => {
  requireUser(user);
  const order = await Order.findOne({ id: params.id, userId: user.id });
  if (!order) throw new HttpError(404, "Order not found.");
  if (order.status === "cancelled") {
    throw new HttpError(400, "Order is already cancelled.");
  }
  order.status = "cancelled";
  await adjustStock(order.lines, 1); // put the pairs back in stock
  await order.save();
  return { status: 200, body: order.toObject() };
});

// ---------- Website files ----------
const SITE_DIR = path.resolve(__dirname, "..");
const MIME = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
};

function serveSite(pathname, res) {
  const clean = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  const file = path.resolve(SITE_DIR, "." + clean);
  const inSite = file.startsWith(SITE_DIR + path.sep);
  const inBackend = file.startsWith(__dirname + path.sep) || file === __dirname;
  const type = MIME[path.extname(file).toLowerCase()];
  if (!inSite || inBackend || !type || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  res.writeHead(200, { "Content-Type": type });
  fs.createReadStream(file).pipe(res);
  return true;
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});

  const url = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);
  try {
    for (const r of routes) {
      const match = r.regex.exec(url.pathname);
      if (r.method !== req.method || !match) continue;

      const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req, url.pathname === "/api/admin/upload" ? 8e6 : 1e6) : {};
      const result = await r.handler({
        req,
        body,
        params: match.groups || {},
        query: url.searchParams,
        user: await getUser(req),
      });
      return send(res, result.status, result.body);
    }

    if (req.method === "GET" && !url.pathname.startsWith("/api")) {
      if (serveSite(url.pathname, res)) return;
    }
    throw new HttpError(404, `No route for ${req.method} ${url.pathname}`);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, errors: err.errors });
    console.error(err);
    send(res, 500, { error: "Something went wrong on the server." });
  }
});

async function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down cleanly...`);
  server.close(async () => {
    await mongoose.connection.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log(`Connected to MongoDB (${MONGO_URI})`);
  await seedProductsIfEmpty();
  await ensureStockField();
  await seedAdminIfMissing();
  server.listen(PORT, () => {
    console.log(`KQ Store running at http://localhost:${PORT}  (website + API)`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err.message);
  process.exit(1);
});
