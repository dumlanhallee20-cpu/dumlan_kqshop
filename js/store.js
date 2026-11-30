/* =====================================================================
   store.js  -  helpers + "services" (products, accounts, bag, orders)
   Products, accounts, orders and the shopping bag are saved on the server
   (MongoDB). The bag is also kept in localStorage so it feels instant and
   works for guests before they sign in.
   ===================================================================== */

// ---------- Small helpers ----------
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const emit = (eventName) => document.dispatchEvent(new Event(eventName)); // tell the page something changed

// Always escape text that came from a user before putting it inside HTML
function escapeHtml(value) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (c) => map[c]);
}

const formatPrice = (n) => "₱" + Number(n).toLocaleString("en-PH");
const currentPrice = (product) => product.salePrice || product.price;

const CATEGORY_LABEL = {
  men: "Men's Basketball Shoes",
  women: "Women's Basketball Shoes",
  kids: "Kids' Basketball Shoes",
};

// ---------- localStorage wrappers (never crash if storage is blocked) ----------
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    /* storage full or blocked: ignore */
  }
}
function remove(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    /* ignore */
  }
}

// ---------- Backend connection ----------
// Change this if your server runs on another port (for example 3001)
const API_URL = "http://localhost:3000/api";
const TOKEN_KEY = "kq_token";

// An error that can point at one form field (for example "email")
class AuthError extends Error {
  constructor(message, field, errors) {
    super(message);
    this.field = field;
    this.errors = errors;
  }
}

// Talks to the server. Sends the login token automatically.
async function api(path, options = {}) {
  const token = load(TOKEN_KEY, null);
  let res;
  try {
    res = await fetch(API_URL + path, {
      method: options.method || "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    throw new AuthError("Cannot reach the server. Is `node backend/server.js` running?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errors = data.errors || null;
    throw new AuthError(data.error || "Something went wrong.", errors ? Object.keys(errors)[0] : undefined, errors);
  }
  return data;
}

// ---------- Validation ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Each function returns an object like { email: "message" }. Empty object = all good.
function validateAuth(values, isRegister) {
  const errors = {};

  if (isRegister && values.name.trim().length < 2) {
    errors.name = "Enter your name (at least 2 characters).";
  }

  if (!values.email.trim()) errors.email = "Enter your email.";
  else if (!EMAIL_RE.test(values.email.trim())) errors.email = "Enter a valid email address.";

  if (!values.password) errors.password = "Enter your password.";
  else if (isRegister && values.password.length < 8) errors.password = "Password must be at least 8 characters.";

  if (isRegister) {
    if (!values.confirm) errors.confirm = "Confirm your password.";
    else if (values.confirm !== values.password) errors.confirm = "Passwords do not match.";
  }
  return errors;
}

function validateCheckout(v) {
  const errors = {};
  if (v.name.trim().length < 2) errors.name = "Enter your full name.";
  if (!EMAIL_RE.test(v.email.trim())) errors.email = "Enter a valid email address.";
  if (v.phone.replace(/\D/g, "").length < 7) errors.phone = "Enter a valid phone number.";
  if (v.address.trim().length < 5) errors.address = "Enter your full address.";
  if (v.payment === "card") {
    if (v.cardNumber.replace(/\D/g, "").length !== 16) errors.cardNumber = "Enter a 16-digit card number.";
    if (v.cardName.trim().length < 2) errors.cardName = "Enter the name on the card.";
  }
  return errors;
}

// ---------- Products ----------
// Starts with the sample list from data.js, then swaps in the real list from the server.
const PRODUCTS_KEY = "kq_products";
let productList = load(PRODUCTS_KEY, null) || SEED_PRODUCTS;

function getProducts() {
  return productList;
}

// pages.js waits for this before drawing the page. If the server is off, we keep the sample list.
const productsReady = api("/products")
  .then((data) => {
    productList = data.products;
    save(PRODUCTS_KEY, productList);
  })
  .catch(() => {});

function getProduct(id) {
  return getProducts().find((p) => p.id === id) || null;
}

// ---------- Accounts (login / register) ----------
const USERS_KEY = "kq_users";
const SESSION_KEY = "kq_session";

const wait = (ms = 500) => new Promise((resolve) => setTimeout(resolve, ms));

async function startSession(user, token) {
  const session = { id: user.id, name: user.name, email: user.email, role: user.role || "user", createdAt: user.createdAt };
  save(TOKEN_KEY, token);
  save(SESSION_KEY, session);
  emit("auth:changed");
  await cart.mergeAndLoad(); // send the guest bag to MongoDB and load the saved bag
  return session;
}

const authService = {
  getSession() {
    return load(SESSION_KEY, null);
  },

  async register({ name, email, password, confirm }) {
    const data = await api("/auth/register", { method: "POST", body: { name, email, password, confirm } });
    return startSession(data.user, data.token);
  },

  async login({ email, password }) {
    const data = await api("/auth/login", { method: "POST", body: { email, password } });
    return startSession(data.user, data.token);
  },

  async logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch (error) {
      /* even if the server is off, sign out here */
    }
    remove(TOKEN_KEY);
    remove(SESSION_KEY);
    remove(CART_KEY); // so the next person on this browser does not see this bag
    emit("cart:changed");
    emit("auth:changed");
  },
};

// ---------- Shopping bag ----------
const CART_KEY = "kq_cart";
const MAX_QTY = 10;

// The bag only saves { productId, size, qty }. Names and prices come from the product list.
// Every change is saved in localStorage (instant) and, if signed in, in MongoDB too.
const cart = {
  lines() {
    return load(CART_KEY, []);
  },
  items() {
    const products = getProducts();
    return this.lines()
      .map((line) => ({ ...line, product: products.find((p) => p.id === line.productId) }))
      .filter((line) => line.product);
  },
  count() {
    return this.items().reduce((sum, l) => sum + l.qty, 0);
  },
  subtotal() {
    return this.items().reduce((sum, l) => sum + currentPrice(l.product) * l.qty, 0);
  },
  _save(lines) {
    save(CART_KEY, lines);
    emit("cart:changed");
  },

  // true when someone is signed in (so we also save to MongoDB)
  _online() {
    return Boolean(load(TOKEN_KEY, null));
  },

  add(productId, size, qty = 1) {
    const lines = this.lines();
    const found = lines.find((l) => l.productId === productId && l.size === size);
    if (found) found.qty = Math.min(found.qty + qty, MAX_QTY);
    else lines.push({ productId, size, qty });
    this._save(lines);

    if (!this._online()) {
      alert("You are not signed in, so this cart is NOT saved to MongoDB.");
      return;
    }
    api("/cart", { method: "POST", body: { productId, size, qty } })
      .then(() => alert("Saved to MongoDB!"))
      .catch((e) => alert("NOT saved to MongoDB: " + e.message));
  },
  setQty(productId, size, qty) {
    if (qty <= 0) return this.remove(productId, size);
    const newQty = Math.min(qty, MAX_QTY);
    const lines = this.lines().map((l) =>
      l.productId === productId && l.size === size ? { ...l, qty: newQty } : l
    );
    this._save(lines);

    if (this._online()) {
      api(`/cart/${productId}/${size}`, { method: "PATCH", body: { qty: newQty } }).catch(() => {});
    }
  },
  remove(productId, size) {
    this._save(this.lines().filter((l) => !(l.productId === productId && l.size === size)));

    if (this._online()) {
      api(`/cart/${productId}/${size}`, { method: "DELETE" }).catch(() => {});
    }
  },
  clear() {
    this._save([]);
    if (this._online()) api("/cart", { method: "DELETE" }).catch(() => {});
  },

  // Load the saved bag from MongoDB into this browser
  async pull() {
    if (!this._online()) return;
    try {
      const data = await api("/cart");
      const local = this.lines();
      if (data.items.length === 0 && local.length > 0) {
        // MongoDB has nothing yet but this browser has a bag: upload it
        for (const l of local) {
          await api("/cart", { method: "POST", body: { productId: l.productId, size: l.size, qty: l.qty } });
        }
        return;
      }
      this._save(data.items.map((i) => ({ productId: i.productId, size: i.size, qty: i.qty })));
    } catch (error) {
      /* server off: keep the local bag */
    }
  },

  // Right after login: send the guest bag to MongoDB, then load the combined bag
  async mergeAndLoad() {
    if (!this._online()) return;
    for (const l of this.lines()) {
      try {
        await api("/cart", { method: "POST", body: { productId: l.productId, size: l.size, qty: l.qty } });
      } catch (error) {
        /* skip items the server rejects */
      }
    }
    await this.pull();
  },
};

// ---------- Orders ----------
// The server calculates prices and saves the order.
async function placeOrder(payload) {
  return api("/orders", { method: "POST", body: payload });
}
async function fetchMyOrders() {
  const data = await api("/orders");
  return data.orders;
}

// ---------- Start ----------
cart.pull(); // if signed in, load the saved bag from MongoDB when the page opens

// ---------- Admin link in the header ----------
// Shows an "Admin" link next to Logout, only when the signed-in account is an admin.
let askedRole = false;
function addAdminLink() {
  const session = authService.getSession();
  const existing = document.getElementById("admin-link");
  if (!session) {
    if (existing) existing.remove();
    return;
  }

  // Old sessions saved before roles existed: ask the server once
  if (session.role === undefined && !askedRole) {
    askedRole = true;
    api("/auth/me")
      .then((d) => {
        save(SESSION_KEY, { ...session, role: d.user.role || "user" });
        addAdminLink();
      })
      .catch(() => {});
    return;
  }

  if (session.role !== "admin") {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const logout = $$("header a, header button").find((el) => /^\s*logout\s*$/i.test(el.textContent));
  if (!logout) return;
  const link = document.createElement("a");
  link.id = "admin-link";
  link.href = "admin.html";
  link.textContent = "Admin";
  link.className = logout.className;
  link.style.marginRight = "12px";
  logout.parentNode.insertBefore(link, logout);
}

document.addEventListener("auth:changed", addAdminLink);
new MutationObserver(addAdminLink).observe(document.documentElement, { childList: true, subtree: true });
addAdminLink();
