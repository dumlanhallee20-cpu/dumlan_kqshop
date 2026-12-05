/* =====================================================================
   admin.js  -  admin page: add products, remove products, remove accounts
   Uses api() and helpers from store.js. Only works for admin accounts.
   ===================================================================== */

const messageBox = $("#message");

// Adds a listener only if the element exists, so one missing piece of the page never stops the whole script
function on(selector, eventName, handler) {
  const el = $(selector);
  if (el) el.addEventListener(eventName, handler);
}

function showMessage(text, ok = true) {
  if (!messageBox) return alert(text);
  messageBox.textContent = text;
  messageBox.className = ok ? "ok" : "bad";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- Products ----------
let adminProducts = [];
let editingId = null; // null = adding a new product, otherwise the id being edited

function setSelect(select, value) {
  if (!Array.from(select.options).some((o) => o.value === value)) {
    select.add(new Option(value, value)); // keep unusual values (like a custom image) selectable
  }
  select.value = value;
}

function startEdit(id) {
  const p = adminProducts.find((x) => x.id === id);
  if (!p) return;
  editingId = id;
  const f = $("#product-form").elements;
  f.name.value = p.name;
  f.category.value = p.category;
  f.colorway.value = p.colorway;
  f.price.value = p.price;
  f.stock.value = p.stock ?? 0;
  f.salePrice.value = p.salePrice || "";
  f.sizes.value = p.sizes.join(", ");
  setSelect(f.image, p.images[0] || "images/shoe-pink.png");
  setSelect(f.tint, p.tint || "none");
  f.description.value = p.description || "";
  f.featured.checked = Boolean(p.featured);
  $("#form-title").textContent = "Edit product";
  $("#save-btn").textContent = "Save changes";
  $("#cancel-edit").hidden = false;
  $("#product-form").scrollIntoView({ behavior: "smooth" });
}

function stopEdit() {
  editingId = null;
  $("#product-form").reset();
  $("#form-title").textContent = "Add a product";
  $("#save-btn").textContent = "Add product";
  $("#cancel-edit").hidden = true;
  $("#photo-preview").innerHTML = "";
}
on("#cancel-edit", "click", stopEdit);

async function loadProducts() {
  const data = await api("/products");
  adminProducts = data.products;
  $("#product-rows").innerHTML = data.products
    .map(
      (p) => `
      <tr>
        <td><img src="${escapeHtml(p.images[0] || "")}" alt="" width="48" height="48" style="object-fit:cover;border-radius:6px;background:#eee;${p.tint && p.tint !== "none" ? "filter:" + escapeHtml(p.tint) : ""}" /></td>
        <td>${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.category)}</td>
        <td>${escapeHtml(p.colorway)}</td>
        <td>${formatPrice(currentPrice(p))}</td>
        <td${(p.stock ?? 0) === 0 ? ' style="color:#c00;font-weight:bold"' : ""}>${p.stock ?? 0}${(p.stock ?? 0) === 0 ? " (out)" : ""}</td>
        <td>
          <button class="edit" data-edit-product="${escapeHtml(p.id)}">Edit</button>
          <button class="danger" data-remove-product="${escapeHtml(p.id)}">Remove</button>
        </td>
      </tr>`
    )
    .join("");
}

on("#product-rows", "click", async (e) => {
  const editBtn = e.target.closest("[data-edit-product]");
  if (editBtn) return startEdit(editBtn.dataset.editProduct);

  const btn = e.target.closest("[data-remove-product]");
  if (!btn) return;
  if (!confirm("Remove this product from the store?")) return;
  try {
    await api("/products/" + encodeURIComponent(btn.dataset.removeProduct), { method: "DELETE" });
    showMessage("Product removed.");
    loadProducts();
  } catch (error) {
    showMessage(error.message, false);
  }
});

// ---------- Product pictures ----------
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read the picture."));
    reader.readAsDataURL(file);
  });
}

// Sends each picture to the server, which saves it in the images folder. Returns the saved paths.
async function uploadImages(files) {
  const paths = [];
  for (const file of files) {
    if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name} is larger than 5 MB.`);
    const data = await fileToDataUrl(file);
    const res = await api("/admin/upload", { method: "POST", body: { filename: file.name, data } });
    paths.push(res.path);
  }
  return paths;
}

on("#photos", "change", (e) => {
  const box = $("#photo-preview");
  box.innerHTML = "";
  Array.from(e.target.files).forEach((file) => {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(file);
    img.width = 64;
    img.height = 64;
    img.style.cssText = "object-fit:cover;border-radius:6px";
    box.appendChild(img);
  });
});

on("#product-form", "submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements; // named form fields
  const form = e.target;
  $$("[data-err]").forEach((el) => (el.textContent = ""));

  const body = {
    name: f.name.value,
    category: f.category.value,
    colorway: f.colorway.value,
    price: f.price.value,
    stock: f.stock.value,
    salePrice: f.salePrice.value,
    sizes: f.sizes.value
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0),
    tint: f.tint.value,
    description: f.description.value,
    featured: f.featured.checked,
  };

  try {
    const files = Array.from(f.photos.files);
    if (files.length) body.images = await uploadImages(files);
    else if (!editingId) body.images = [f.image.value];
    // editing with no new picture: keep the pictures the product already has

    if (editingId) {
      body.price = Number(body.price);
      body.salePrice = body.salePrice === "" ? null : Number(body.salePrice); // empty = remove the sale
      await api("/products/" + encodeURIComponent(editingId), { method: "PATCH", body });
      showMessage("Product updated.");
      stopEdit();
    } else {
      await api("/products", { method: "POST", body });
      showMessage("Product added.");
      form.reset();
      $("#photo-preview").innerHTML = "";
    }
    loadProducts();
  } catch (error) {
    if (error.errors) {
      for (const [field, text] of Object.entries(error.errors)) {
        const slot = $(`[data-err="${field}"]`);
        if (slot) slot.textContent = text;
      }
    }
    showMessage(error.message, false);
  }
});

// ---------- Orders (checkout) ----------
async function loadOrders() {
  const data = await api("/admin/orders");
  $("#order-rows").innerHTML = data.orders.length
    ? data.orders
        .map((o) => {
          const items = o.lines.map((l) => `${escapeHtml(l.name)} (${escapeHtml(l.colorway)}, size ${l.size}) x${l.qty}`).join("<br>");
          const cancelled = o.status === "cancelled";
          return `
      <tr>
        <td>${escapeHtml(o.id)}<br><small>${new Date(o.date).toLocaleDateString("en-PH")}</small></td>
        <td>${escapeHtml(o.shipTo.name)}<br><small>${escapeHtml(o.shipTo.email)}<br>${escapeHtml(o.shipTo.address)}</small></td>
        <td><small>${items}</small></td>
        <td>${formatPrice(o.total)}</td>
        <td>${escapeHtml(o.payment)}</td>
        <td>${escapeHtml(o.status)}</td>
        <td>
          <button class="edit" data-order-status="${escapeHtml(o.id)}" data-status="${cancelled ? "confirmed" : "cancelled"}">${cancelled ? "Re-confirm" : "Cancel order"}</button>
          <button class="danger" data-remove-order="${escapeHtml(o.id)}">Remove</button>
        </td>
      </tr>`;
        })
        .join("")
    : '<tr><td colspan="7">No orders yet.</td></tr>';
}

on("#order-rows", "click", async (e) => {
  const statusBtn = e.target.closest("[data-order-status]");
  const removeBtn = e.target.closest("[data-remove-order]");
  try {
    if (statusBtn) {
      await api("/admin/orders/" + encodeURIComponent(statusBtn.dataset.orderStatus), {
        method: "PATCH",
        body: { status: statusBtn.dataset.status },
      });
      showMessage("Order updated.");
      loadOrders();
    } else if (removeBtn) {
      if (!confirm("Remove this order permanently?")) return;
      await api("/admin/orders/" + encodeURIComponent(removeBtn.dataset.removeOrder), { method: "DELETE" });
      showMessage("Order removed.");
      loadOrders();
    }
  } catch (error) {
    showMessage(error.message, false);
  }
});

// ---------- Accounts ----------
let adminUsers = [];

async function loadUsers() {
  const me = authService.getSession();
  const data = await api("/users");
  adminUsers = data.users;
  $("#user-rows").innerHTML = data.users
    .map((u) => {
      const canRemove = u.role !== "admin" && u.id !== me.id;
      return `
      <tr>
        <td>${escapeHtml(u.name)}</td>
        <td>${escapeHtml(u.email)}</td>
        <td>${escapeHtml(u.role)}</td>
        <td>${new Date(u.createdAt).toLocaleDateString("en-PH")}</td>
        <td>
          <button class="edit" data-edit-user="${escapeHtml(u.id)}">Edit</button>
          ${canRemove ? `<button class="danger" data-remove-user="${escapeHtml(u.id)}">Remove</button>` : ""}
        </td>
      </tr>`;
    })
    .join("");
}

on("#user-rows", "click", async (e) => {
  const editBtn = e.target.closest("[data-edit-user]");
  if (editBtn) {
    const u = adminUsers.find((x) => x.id === editBtn.dataset.editUser);
    if (!u) return;
    const name = prompt("Name:", u.name);
    if (name === null) return;
    const email = prompt("Email:", u.email);
    if (email === null) return;
    try {
      await api("/users/" + encodeURIComponent(u.id), { method: "PATCH", body: { name, email } });
      showMessage("Account updated.");
      loadUsers();
    } catch (error) {
      showMessage(error.message, false);
    }
    return;
  }

  const btn = e.target.closest("[data-remove-user]");
  if (!btn) return;
  if (!confirm("Remove this account? They will be signed out and their saved cart is deleted.")) return;
  try {
    await api("/users/" + encodeURIComponent(btn.dataset.removeUser), { method: "DELETE" });
    showMessage("Account removed.");
    loadUsers();
  } catch (error) {
    showMessage(error.message, false);
  }
});

on("#logout", "click", async (e) => {
  e.preventDefault();
  await authService.logout();
  location.href = "index.html";
});

// ---------- Start ----------
async function start() {
  const session = authService.getSession();
  let isAdmin = false;
  if (session) {
    try {
      const data = await api("/auth/me"); // ask the server, not the browser
      isAdmin = data.user.role === "admin";
    } catch (error) {
      isAdmin = false;
    }
  }
  if (!isAdmin) {
    $("#denied").hidden = false;
    return;
  }
  $("#panel").hidden = false;

  // Load each part on its own, so one failure does not hide the others
  const parts = { Products: loadProducts, Orders: loadOrders, Accounts: loadUsers };
  for (const [label, fn] of Object.entries(parts)) {
    try {
      await fn();
    } catch (error) {
      showMessage(`${label} could not load: ${error.message}`, false);
    }
  }
}

start().catch((error) => {
  const box = $("#denied");
  box.hidden = false;
  box.innerHTML = "<h2>The admin page could not start</h2><p>" + escapeHtml(error.message) + "</p>";
});
