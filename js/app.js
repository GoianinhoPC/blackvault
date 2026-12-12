/* BLACKVAULT — loja (vitrine pública) */
let BOOT = { settings: {}, categories: [], products: [], banners: [], faqs: [], reviews: [] };
let ME = null;
let ME_EXTRA = { wishlist: [], notifications: [], unread: 0 };
let cart = [];
let BOOT_LOADED = false;
let couponCode = "";
let couponPreview = null; // {discount_cents} validado no servidor
let activeCat = 0;
let favOnly = false;
let detailQty = 1;
let detailProduct = null;
let afterLogin = null;
let checkoutMethod = "pix"; // único método: Pix manual

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function money(cents) {
  const sym = (BOOT.settings.currency_symbol || "R$") + " ";
  return sym + (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
}
function settingsBool(key) { return String(BOOT.settings[key] || "0") === "1"; }

async function api(path, method = "GET", body = null) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (e && e.name === "AbortError") throw new Error("O servidor demorou para responder. Verifique se ele está rodando (reinicie com: python3 server.py) e tente de novo.");
    throw new Error("Não consegui falar com o servidor. Ele está rodando? Reinicie com: python3 server.py");
  }
  if (timer) clearTimeout(timer);
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data.error || ("Erro " + res.status));
  return data;
}

function toast(msg, isErr) {
  const box = $("toasts");
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function stars(avg, count) {
  const full = Math.round(Number(avg || 0));
  return `<span class="stars">${"★".repeat(full)}${"☆".repeat(5 - full)} <span class="cnt">${avg ? Number(avg).toFixed(1) : "—"} (${count || 0})</span></span>`;
}
function discountPct(p) {
  if (!p.old_price_cents || p.old_price_cents <= p.price_cents) return 0;
  return Math.round((1 - p.price_cents / p.old_price_cents) * 100);
}
function stockLabel(p) {
  const thr = Number(BOOT.settings.low_stock_threshold || 3);
  if (p.stock <= 0) return `<span class="stock-out">● Esgotado</span>`;
  if (p.stock <= thr) return `<span class="stock-low">● Últimas ${p.stock} unidades</span>`;
  return `<span class="stock-ok">● Em estoque</span>`;
}
function deliveryLabel(p) {
  return p.delivery === "auto_code" ? "⚡ Entrega automática" : "🧑‍💻 Entrega assistida";
}
function mediaHtml(p, heightClass) {
  if (p.image_url) return `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">`;
  return `<span>${esc(p.emoji || "◆")}</span>`;
}
function mediaStyle(p) {
  return p.image_url ? "" : `background:linear-gradient(140deg,${esc(p.gradient || "#7c3aed,#111827")})`;
}
function prodById(id) { return BOOT.products.find((p) => p.id === Number(id)); }

/* ---------------- bootstrap / settings ---------------- */
async function loadBootstrap() {
  BOOT = await api("/api/public/bootstrap");
  BOOT_LOADED = true;
  pruneCart(true); // limpa itens de produtos apagados/desativados que ficaram no carrinho salvo
  const s = BOOT.settings;
  document.title = s.seo_title || document.title;
  const meta = $("meta-desc"); if (meta) meta.content = s.seo_desc || meta.content;
  document.documentElement.dataset.accent = s.accent_color || "violet";
  const name = s.store_name || "BLACKVAULT";
  $("logo-name").textContent = name;
  $("logo-name-foot").textContent = name;
  if (s.announcement_on === "1" && s.announcement_text) {
    const a = $("announce"); a.style.display = "block"; a.textContent = s.announcement_text;
  }
  $("hero-title").textContent = s.hero_title || "";
  $("hero-sub").textContent = s.hero_sub || "";
  $("foot-tagline").textContent = s.tagline || "";
  $("foot-copy").textContent = s.footer_text || "";
  $("foot-contact").innerHTML = `✉️ ${esc(s.support_email || "")}<br>📱 ${esc(s.support_whatsapp || "")}`;
  $("support-contacts").textContent = `${s.support_email || ""} • ${s.support_whatsapp || ""}`;
  document.title = s.seo_title || name;

  const autoCount = BOOT.products.filter((p) => p.delivery === "auto_code").length;
  const avgRating = BOOT.products.length ? (BOOT.products.reduce((a, p) => a + Number(p.rating_avg || 0), 0) / BOOT.products.length).toFixed(1) : "—";
  $("hero-stats").innerHTML = `
    <div class="chipstat"><b>${BOOT.products.length}</b> produtos digitais</div>
    <div class="chipstat"><b>${autoCount}</b> com entrega automática</div>
    <div class="chipstat"><b>★ ${avgRating}</b> avaliação média</div>
    <div class="chipstat"><b>24h</b> loja aberta</div>`;

  const feat = BOOT.products.find((p) => p.featured) || BOOT.products[0];
  if (feat) {
    $("hero-card").innerHTML = `
      <div class="card-media" style="border-radius:14px;${mediaStyle(feat)}">${mediaHtml(feat)}</div>
      <h3 style="margin-top:14px">${esc(feat.name)}</h3>
      <div class="price" style="text-align:center;margin:6px 0 12px">${money(feat.price_cents)}</div>
      <button class="btn primary block" onclick="openProduct(${feat.id})">Ver oferta</button>`;
  }

  const banner = (BOOT.banners || [])[0];
  $("banner-slot").innerHTML = banner ? `
    <div class="banner" style="background:linear-gradient(120deg,${esc(banner.gradient || "#7c3aed,#000")})">
      <div><h2>${esc(banner.title)}</h2><p>${esc(banner.subtitle)}</p></div>
      ${banner.cta_text ? `<button class="btn" onclick="bannerGo('${esc(banner.cta_link || "#produtos")}')">${esc(banner.cta_text)}</button>` : ""}
    </div>` : "";

  // categorias
  const pills = [`<button class="cat-pill ${activeCat === 0 && !favOnly ? "active" : ""}" onclick="setCat(0)">Todos</button>`];
  for (const c of BOOT.categories) {
    pills.push(`<button class="cat-pill ${activeCat === c.id && !favOnly ? "active" : ""}" onclick="setCat(${c.id})">${esc(c.icon || "")} ${esc(c.name)}</button>`);
  }
  $("cat-pills").innerHTML = pills.join("");

  const platforms = [...new Set(BOOT.products.map((p) => p.platform).filter(Boolean))];
  const fp = $("f-platform");
  const cur = fp.value;
  fp.innerHTML = `<option value="">Todas as plataformas</option>` + platforms.map((p) => `<option ${p === cur ? "selected" : ""}>${esc(p)}</option>`).join("");

  renderProducts();
  renderFaqs();
  checkMaintenance();
}
function bannerGo(link) {
  if (!link || link === "#produtos") { showView("loja"); setTimeout(() => $("produtos").scrollIntoView({ behavior: "smooth" }), 60); return; }
  if (link.startsWith("/")) { location.href = link; return; }
  showView("loja"); setTimeout(() => $("produtos").scrollIntoView({ behavior: "smooth" }), 60);
}
function checkMaintenance() {
  const on = settingsBool("maintenance_on") && !(ME && ME.role === "admin");
  $("maintenance").classList.toggle("on", on);
}
function setCat(id) { activeCat = id; favOnly = false; loadBootstrapCats(); renderProducts(); }
function loadBootstrapCats() {
  const pills = [`<button class="cat-pill ${activeCat === 0 ? "active" : ""}" onclick="setCat(0)">Todos</button>`];
  for (const c of BOOT.categories) pills.push(`<button class="cat-pill ${activeCat === c.id ? "active" : ""}" onclick="setCat(${c.id})">${esc(c.icon || "")} ${esc(c.name)}</button>`);
  $("cat-pills").innerHTML = pills.join("");
}
function showWishlist() {
  if (!ME) { requireLogin(() => showWishlist()); return; }
  favOnly = true; activeCat = 0; showView("loja"); renderProducts();
  $("grid-title").textContent = "Meus favoritos";
  setTimeout(() => $("produtos").scrollIntoView({ behavior: "smooth" }), 60);
}

/* ---------------- produtos ---------------- */
function filteredProducts() {
  const q = ($("search").value || "").toLowerCase();
  const type = $("f-type").value;
  const platform = $("f-platform").value;
  const sort = $("f-sort").value;
  const onlyOffers = $("f-offers").checked;
  let list = BOOT.products.filter((p) => {
    if (favOnly && !ME_EXTRA.wishlist.includes(p.id)) return false;
    if (activeCat && !favOnly && Number(p.category_id) !== Number(activeCat)) return false;
    if (type && p.type !== type) return false;
    if (platform && p.platform !== platform) return false;
    if (onlyOffers && discountPct(p) <= 0) return false;
    if (q && !(p.name + " " + p.platform + " " + p.type).toLowerCase().includes(q)) return false;
    return true;
  });
  if (sort === "price-asc") list.sort((a, b) => a.price_cents - b.price_cents);
  else if (sort === "price-desc") list.sort((a, b) => b.price_cents - a.price_cents);
  else if (sort === "rating") list.sort((a, b) => b.rating_avg - a.rating_avg);
  else if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
  else list.sort((a, b) => (b.featured - a.featured) || (b.id - a.id));
  return list;
}

function renderProducts() {
  const list = filteredProducts();
  const grid = $("product-grid");
  $("result-count").textContent = `${list.length} produto(s)`;
  if (!favOnly) {
    const cat = BOOT.categories.find((c) => c.id === Number(activeCat));
    $("grid-title").textContent = cat ? cat.name : "Catálogo";
  }
  if (!list.length) {
    grid.innerHTML = "";
    $("grid-empty").innerHTML = `<div class="empty"><div style="font-size:44px">🔎</div><h3 style="margin:10px 0">Nada encontrado</h3><p>Tente outra busca ou categoria.</p></div>`;
    return;
  }
  $("grid-empty").innerHTML = "";
  grid.innerHTML = list.map((p) => {
    const pct = discountPct(p);
    const wished = ME_EXTRA.wishlist.includes(p.id);
    const out = p.stock <= 0;
    return `<article class="card">
      <div class="card-media" style="${mediaStyle(p)}" onclick="openProduct(${p.id})" role="button" title="Ver detalhes">
        ${mediaHtml(p)}
        ${pct ? `<span class="discount">-${pct}%</span>` : ""}
        ${p.badge ? `<span class="tag-badge">${esc(p.badge)}</span>` : ""}
        <button class="heart ${wished ? "on" : ""}" onclick="event.stopPropagation();toggleWish(${p.id})" title="Favoritar">${wished ? "♥" : "♡"}</button>
      </div>
      <div class="card-body">
        <h3>${esc(p.name)}</h3>
        <div class="meta"><span>${esc(p.platform || "Digital")}</span><span>•</span><span>${esc(p.region || "Global")}</span><span>•</span><span>${deliveryLabel(p)}</span></div>
        <div>${stars(p.rating_avg, p.rating_count)}</div>
        <div>${stockLabel(p)}</div>
        <div class="price-row">
          ${p.old_price_cents > p.price_cents ? `<span class="old-price">${money(p.old_price_cents)}</span>` : ""}
          <div class="price">${money(p.price_cents)}</div>
          <div class="install">💠 Pix manual • liberação após confirmação</div>
        </div>
        <div class="card-actions">
          <button class="btn small grow" onclick="openProduct(${p.id})">Detalhes</button>
          <button class="btn small primary grow" ${out ? "disabled" : ""} onclick="addToCart(${p.id},1,true)">${out ? "Esgotado" : "🛒 Adicionar"}</button>
        </div>
      </div>
    </article>`;
  }).join("");
}

function toggleWish(id) {
  if (!ME) { requireLogin(() => toggleWish(id)); return; }
  api("/api/wishlist/toggle", "POST", { product_id: id }).then(async (r) => {
    await refreshMe();
    renderProducts();
    toast(r.added ? "Adicionado aos favoritos ❤️" : "Removido dos favoritos");
  }).catch((e) => toast(e.message, true));
}

/* ---------------- carrinho ---------------- */
function saveCart() { localStorage.setItem("bv_cart", JSON.stringify(cart)); }
// Remove do carrinho produtos que não existem mais na loja (apagados/desativados
// pelo admin) — era isso que gerava "Produto indisponível no carrinho" no checkout.
function pruneCart(showToast) {
  if (!BOOT_LOADED) return;
  const before = cart.length;
  cart = cart.filter((i) => prodById(i.product_id));
  if (cart.length !== before) {
    saveCart();
    if (showToast) toast("🛒 Removemos do carrinho itens que não estão mais disponíveis.");
  }
}
function loadCart() {
  try { cart = JSON.parse(localStorage.getItem("bv_cart") || "[]"); } catch (_) { cart = []; }
  couponCode = localStorage.getItem("bv_coupon") || "";
}
function cartCount() { return cart.reduce((a, i) => a + i.qty, 0); }
function cartSubtotal() { return cart.reduce((a, i) => { const p = prodById(i.product_id); return a + (p ? p.price_cents * i.qty : 0); }, 0); }

function addToCart(id, qty = 1, openDrawer = false) {
  const p = prodById(id);
  if (!p || p.stock <= 0) { toast("Produto esgotado.", true); return; }
  const found = cart.find((i) => i.product_id === id);
  const newQty = Math.min(p.stock, (found ? found.qty : 0) + qty);
  if (found) found.qty = newQty; else cart.push({ product_id: id, qty: newQty });
  saveCart(); renderCart();
  toast("Adicionado ao carrinho 🛒");
  if (openDrawer) openCart();
}
function setCartQty(id, qty) {
  const p = prodById(id);
  qty = Math.max(1, Math.min(p ? p.stock : 1, qty));
  cart = cart.map((i) => i.product_id === id ? { ...i, qty } : i);
  saveCart(); renderCart(); revalidateCoupon();
}
function removeFromCart(id) { cart = cart.filter((i) => i.product_id !== id); saveCart(); renderCart(); revalidateCoupon(); }

async function revalidateCoupon() {
  if (!couponCode || !settingsBool("coupons_enabled")) { couponPreview = null; renderCart(); return; }
  try {
    couponPreview = await api(`/api/coupons/validate?code=${encodeURIComponent(couponCode)}&subtotal=${cartSubtotal()}`);
  } catch (_) { couponPreview = null; }
  renderCart();
}
async function applyCoupon() {
  couponCode = ($("coupon-input").value || "").trim().toUpperCase();
  localStorage.setItem("bv_coupon", couponCode);
  if (!couponCode) { couponPreview = null; renderCart(); return; }
  try {
    couponPreview = await api(`/api/coupons/validate?code=${encodeURIComponent(couponCode)}&subtotal=${cartSubtotal()}`);
    toast(`Cupom aplicado: -${money(couponPreview.discount_cents)} 🎟️`);
  } catch (e) { couponPreview = null; toast(e.message, true); }
  renderCart();
}

function renderCart() {
  pruneCart(false);
  const dot = $("cart-dot");
  const n = cartCount();
  dot.style.display = n ? "grid" : "none"; dot.textContent = n;
  const mDot = $("m-cart-dot");
  if (mDot) { mDot.style.display = n ? "grid" : "none"; mDot.textContent = n; }
  const box = $("cart-items");
  if (!cart.length) {
    box.innerHTML = `<div class="empty"><div style="font-size:42px">🛒</div><h3 style="margin:10px 0">Carrinho vazio</h3><p>Adicione produtos digitais e eles aparecem aqui.</p></div>`;
  } else {
    box.innerHTML = cart.map((i) => {
      const p = prodById(i.product_id);
      if (!p) return "";
      return `<div class="cart-item">
        <div class="thumb" style="${mediaStyle(p)}">${p.image_url ? `<img src="${esc(p.image_url)}" style="width:100%;height:100%;object-fit:cover;border-radius:12px">` : esc(p.emoji || "◆")}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:800;font-size:14px">${esc(p.name)}</div>
          <div style="color:var(--muted);font-size:12.5px;margin:3px 0 8px">${deliveryLabel(p)} • ${esc(p.platform || "")}</div>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="qtybox"><button onclick="setCartQty(${p.id},${i.qty - 1})">−</button><span>${i.qty}</span><button onclick="setCartQty(${p.id},${i.qty + 1})">+</button></span>
            <b>${money(p.price_cents * i.qty)}</b>
          </div>
        </div>
        <button class="xbtn" onclick="removeFromCart(${p.id})" title="Remover">🗑</button>
      </div>`;
    }).join("");
  }
  const sub = cartSubtotal();
  const disc = couponPreview ? Math.min(sub, couponPreview.discount_cents) : 0;
  $("cart-totals").innerHTML = `
    <div class="total-row"><span>Subtotal</span><span>${money(sub)}</span></div>
    ${disc ? `<div class="total-row" style="color:var(--green)"><span>Cupom ${esc(couponCode)}</span><span>− ${money(disc)}</span></div>` : ""}
    <div class="total-row grand"><span>Total</span><span>${money(Math.max(0, sub - disc))}</span></div>`;
  $("btn-checkout").disabled = !cart.length;
  const ci = $("coupon-input"); if (ci && couponCode && !ci.value) ci.value = couponCode;
}
function openCart() { renderCart(); $("cart-drawer").classList.add("open"); $("scrim").classList.add("open"); }
function closeAll() {
  document.querySelectorAll(".overlay.open").forEach((o) => o.classList.remove("open"));
  $("cart-drawer").classList.remove("open"); $("scrim").classList.remove("open");
  const np = $("notif-panel"); if (np) np.classList.remove("open");
}
document.querySelectorAll(".overlay").forEach((o) => o.addEventListener("click", (e) => { if (e.target === o) closeAll(); }));

/* ---------------- produto (detalhe) ---------------- */
function openProduct(id) {
  const p = prodById(id);
  if (!p) return;
  detailProduct = p; detailQty = 1;
  const pct = discountPct(p);
  const cat = BOOT.categories.find((c) => c.id === Number(p.category_id));
  const reviews = BOOT.reviews.filter((r) => r.product_id === p.id);
  const wished = ME_EXTRA.wishlist.includes(p.id);
  $("product-detail").innerHTML = `
    <div class="modal-head"><h2>${esc(p.name)}</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body">
      <div class="frow" style="align-items:start">
        <div>
          <div class="card-media" style="border-radius:16px;height:260px;${mediaStyle(p)}">${mediaHtml(p)}${pct ? `<span class="discount">-${pct}%</span>` : ""}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <span class="chipstat">🎮 ${esc(p.platform || "Digital")}</span>
            <span class="chipstat">🌍 ${esc(p.region || "Global")}</span>
            <span class="chipstat">${deliveryLabel(p)}</span>
            ${p.has_download ? `<span class="chipstat">⬇ Download liberado após aprovação</span>` : ""}
            ${cat ? `<span class="chipstat">${esc(cat.icon || "")} ${esc(cat.name)}</span>` : ""}
          </div>
          <p style="color:var(--muted);line-height:1.65;margin-top:16px;font-size:14.5px">${esc(p.description || "")}</p>
        </div>
        <div>
          ${p.old_price_cents > p.price_cents ? `<span class="old-price">${money(p.old_price_cents)}</span>` : ""}
          <div class="price" style="font-size:34px">${money(p.price_cents)}</div>
          <div class="install">💠 Pagamento somente via Pix (manual)</div>
          <div style="margin:10px 0">${stars(p.rating_avg, p.rating_count)} &nbsp; ${stockLabel(p)}</div>
          <div class="field"><label>QUANTIDADE</label>
            <span class="qtybox"><button onclick="detailQty=Math.max(1,detailQty-1);document.getElementById('dq').textContent=detailQty">−</button><span id="dq">1</span><button onclick="detailQty=Math.min(${Math.max(1, p.stock)},detailQty+1);document.getElementById('dq').textContent=detailQty">+</button></span>
          </div>
          <div style="display:flex;gap:9px;flex-wrap:wrap">
            <button class="btn grow" style="flex:1" ${p.stock <= 0 ? "disabled" : ""} onclick="addToCart(${p.id},detailQty,false)">🛒 Adicionar</button>
            <button class="btn primary" style="flex:1" ${p.stock <= 0 ? "disabled" : ""} onclick="buyNow(${p.id})">${p.stock <= 0 ? "Esgotado" : "Comprar agora"}</button>
            <button class="btn" onclick="toggleWish(${p.id})">${wished ? "♥ Favorito" : "♡ Favoritar"}</button>
          </div>
          <div class="disc">🔒 Compra protegida: código com defeito é trocado ou reembolsado. Pagamento nesta instalação é simulado.</div>
        </div>
      </div>
      <h3 style="margin:24px 0 4px">Avaliações dos clientes</h3>
      ${settingsBool("reviews_enabled") ? `
        <div id="reviews-list">${reviews.length ? reviews.map((r) => `
          <div class="review"><span class="who">${esc(r.author || "Cliente")}</span> <span style="color:#facc15">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</span>
          <div style="font-weight:800;margin-top:2px">${esc(r.title || "")}</div><p>${esc(r.body || "")}</p></div>`).join("") : `<p style="color:var(--muted)">Nenhuma avaliação ainda. Seja o primeiro!</p>`}
        </div>
        ${ME ? `<form onsubmit="return submitReview(event,${p.id})" style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px">
          <div class="frow">
            <div class="field"><label>SUA NOTA</label><select id="rv-rating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></div>
            <div class="field"><label>TÍTULO</label><input id="rv-title" placeholder="Resumo da compra"></div>
          </div>
          <div class="field"><label>COMENTÁRIO</label><textarea id="rv-body" placeholder="Como foi a entrega?"></textarea></div>
          <button class="btn primary small" type="submit">Avaliar produto</button>
        </form>` : `<p style="color:var(--muted);margin-top:12px">Faça <a href="#" onclick="requireLogin(()=>openProduct(${p.id}));return false" style="color:var(--accent2);font-weight:800">login</a> para avaliar.</p>`}
      ` : `<p style="color:var(--muted)">Avaliações desativadas.</p>`}
    </div>`;
  $("modal-product").classList.add("open");
}
function buyNow(id) {
  const p = prodById(id);
  const found = cart.find((i) => i.product_id === id);
  if (found) found.qty = Math.min(p.stock, detailQty); else cart.push({ product_id: id, qty: detailQty });
  saveCart(); renderCart(); closeAll();
  if (!ME) { afterLogin = () => openCheckout(); openAuth("login"); return; }
  openCheckout();
}
async function submitReview(e, pid) {
  e.preventDefault();
  try {
    await api("/api/reviews", "POST", { product_id: pid, rating: Number($("rv-rating").value), title: $("rv-title").value, body: $("rv-body").value });
    toast("Avaliação publicada ⭐");
    await loadBootstrap();
    openProduct(pid);
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- auth ---------------- */
function requireLogin(cb) { afterLogin = cb || null; openAuth("login"); }
function openAuth(tab = "login") {
  closeAll(); // fecha drawer/scrim antes: modal sempre por cima e clicável
  $("auth-box").innerHTML = `
    <div class="modal-head"><h2>👤 Sua conta</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body">
      <div class="tabs">
        <button id="tab-login" onclick="openAuth('login')">Entrar</button>
        <button id="tab-register" onclick="openAuth('register')">Criar conta</button>
      </div>
      <div id="auth-form-slot"></div>
      <p class="disc">Login de demonstração cliente: <b>cliente@demo.gg</b> / <b>cliente123</b></p>
    </div>`;
  $("modal-auth").classList.add("open");
  document.querySelectorAll("#auth-box .tabs button").forEach((b) => b.classList.remove("active"));
  $(tab === "login" ? "tab-login" : "tab-register").classList.add("active");
  $("auth-form-slot").innerHTML = tab === "login" ? `
    <form onsubmit="return doLogin(event)">
      <div class="field"><label>E-MAIL</label><input id="au-email" type="email" required placeholder="voce@email.com"></div>
      <div class="field"><label>SENHA</label><input id="au-pass" type="password" required placeholder="Sua senha"></div>
      <button class="btn primary block" type="submit">Entrar</button>
    </form>` : `
    <form onsubmit="return doRegister(event)">
      <div class="field"><label>NOME</label><input id="au-name" required placeholder="Seu nome"></div>
      <div class="field"><label>E-MAIL</label><input id="au-email" type="email" required placeholder="voce@email.com"></div>
      <div class="field"><label>SENHA (6+ caracteres)</label><input id="au-pass" type="password" required minlength="6" placeholder="Crie uma senha"></div>
      <button class="btn primary block" type="submit">Criar conta grátis</button>
    </form>`;
  if (!settingsBool("registrations_open")) {
    const b = document.querySelector("#auth-form-slot button[type=submit]");
    if (b && tab === "register") { b.disabled = true; b.textContent = "Cadastros fechados"; }
  }
}
async function doLogin(e) {
  e.preventDefault();
  try {
    const r = await api("/api/auth/login", "POST", { email: $("au-email").value, password: $("au-pass").value });
    ME = r.user; await refreshMe(); closeAll(); renderUserArea(); checkMaintenance();
    toast(`Bem-vindo, ${ME.name}! 👋`);
    const cb = afterLogin; afterLogin = null; if (cb) cb();
  } catch (err) { toast(err.message, true); }
  return false;
}
async function doRegister(e) {
  e.preventDefault();
  try {
    const r = await api("/api/auth/register", "POST", { name: $("au-name").value, email: $("au-email").value, password: $("au-pass").value });
    ME = r.user; await refreshMe(); closeAll(); renderUserArea();
    toast("Conta criada com sucesso 🎉");
    const cb = afterLogin; afterLogin = null; if (cb) cb();
  } catch (err) { toast(err.message, true); }
  return false;
}
async function logout() {
  try { await api("/api/auth/logout", "POST", {}); } catch (_) {}
  ME = null; ME_EXTRA = { wishlist: [], notifications: [], unread: 0 };
  renderUserArea(); renderProducts(); closeAll();
  toast("Você saiu da conta.");
}
async function refreshMe() {
  try {
    const r = await api("/api/auth/me");
    ME = r.user;
    ME_EXTRA = { wishlist: r.wishlist || [], notifications: r.notifications || [], unread: r.unread || 0 };
  } catch (_) { ME = null; }
  renderUserArea();
}
function renderUserArea() {
  const area = $("user-area");
  $("btn-notif").style.display = ME ? "grid" : "none";
  $("btn-admin-link").style.display = ME && ME.role === "admin" ? "grid" : "none";
  const dot = $("notif-dot");
  dot.style.display = ME_EXTRA.unread ? "grid" : "none";
  dot.textContent = ME_EXTRA.unread;
  if (!ME) {
    area.innerHTML = `<button class="btn primary small" onclick="openAuth('login')">Entrar</button>`;
    return;
  }
  const initial = (ME.name || "?").trim().charAt(0).toUpperCase();
  area.innerHTML = `
    <span style="display:inline-flex;gap:6px;align-items:center">
      <button class="user-chip" onclick="openOrders()" title="Meus pedidos">
        <span class="avatar">${esc(initial)}</span><span>${esc(ME.name.split(" ")[0])}<br><small style="color:var(--accent2)">${ME.role === "admin" ? "Admin" : "Cliente"}</small></span>
      </button>
      <button class="icon-btn" onclick="logout()" title="Sair">⏻</button>
    </span>`;
  const tkName = $("tk-name"); if (tkName && !tkName.value) tkName.value = ME.name;
  const tkEmail = $("tk-email"); if (tkEmail && !tkEmail.value) tkEmail.value = ME.email;
}
function toggleNotifs(e) {
  if (e) e.stopPropagation();
  const panel = $("notif-panel");
  const open = panel.classList.toggle("open");
  if (!open) return;
  panel.innerHTML = `<div style="padding:14px 16px;font-weight:900;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><span>🔔 Notificações</span><button class="btn small ghost" onclick="markNotifsRead()">Marcar lidas</button></div>` +
    (ME_EXTRA.notifications.length ? ME_EXTRA.notifications.map((n) => `
      <div class="nitem ${n.is_read ? "" : "unread"}"><b style="font-size:13.5px">${esc(n.title)}</b><div style="color:var(--muted);font-size:13px;margin-top:3px">${esc(n.body)}</div><div style="color:var(--muted2);font-size:11.5px;margin-top:4px">${esc(n.created_at)}</div></div>`).join("")
      : `<div class="nitem" style="color:var(--muted)">Nenhuma notificação.</div>`);
}
async function markNotifsRead() {
  try { await api("/api/notifications/read"); } catch (_) {}
  await refreshMe(); toggleNotifs();
}
document.addEventListener("click", (e) => {
  const panel = $("notif-panel");
  if (panel && panel.classList.contains("open") && !panel.contains(e.target) && !$("btn-notif").contains(e.target)) panel.classList.remove("open");
});

/* ---------------- checkout (somente Pix manual) ---------------- */
function topOverlay(id) {
  const o = document.getElementById(id);
  if (o) o.scrollTop = 0;
}
function openCheckout() {
  if (!cart.length) { toast("Carrinho vazio.", true); return; }
  closeAll();
  if (!ME) { afterLogin = () => openCheckout(); openAuth("login"); return; }
  renderCheckout();
  $("modal-checkout").classList.add("open");
  topOverlay("modal-checkout");
}
function renderCheckout() {
  const sub = cartSubtotal();
  const disc = couponPreview ? Math.min(sub, couponPreview.discount_cents) : 0;
  $("checkout-box").innerHTML = `
    <div class="modal-head"><h2>💳 Finalizar compra</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body">
      <div class="frow" style="align-items:start">
        <div>
          <h3 style="margin-bottom:10px">Pagamento via Pix</h3>
          <div style="border:1px solid var(--accent);background:var(--accent-soft);border-radius:14px;padding:16px 18px;margin-bottom:16px;line-height:1.65;font-size:14px">
            💠 <b>Pix manual</b> — único método desta loja.<br>
            <span style="color:var(--muted)">Na próxima tela mostramos a <b style="color:#fff">chave Pix</b> e o código do pedido. Pague no seu banco, toque em <b style="color:#fff">“Já fiz o Pix”</b> e aguarde: o admin confirma o recebimento e libera seu produto (link de download + key) na hora.</span>
          </div>
          <label style="display:flex;gap:8px;font-size:13px;color:var(--muted);margin:6px 0 14px"><input type="checkbox" id="ck-terms" style="accent-color:var(--accent)"> Li e aceito os termos e a entrega digital após confirmação do Pix.</label>
          <button class="btn primary block" id="btn-pay" onclick="confirmPayment()">Continuar e ver o Pix • ${money(Math.max(0, sub - disc))}</button>
          <p class="disc">Nada é cobrado automaticamente: a entrega só acontece depois que o admin confirmar o Pix na conta da loja.</p>
        </div>
        <div class="order-card" style="margin:0">
          <h3 style="margin-bottom:10px">Resumo</h3>
          ${cart.map((i) => { const p = prodById(i.product_id); return p ? `<div style="display:flex;justify-content:space-between;font-size:13.5px;padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(p.name)} <small style="color:var(--muted2)">x${i.qty}</small></span><b>${money(p.price_cents * i.qty)}</b></div>` : ""; }).join("")}
          <div class="total-row" style="margin-top:10px"><span>Subtotal</span><span>${money(sub)}</span></div>
          ${disc ? `<div class="total-row" style="color:var(--green)"><span>Cupom ${esc(couponCode)}</span><span>− ${money(disc)}</span></div>` : ""}
          <div class="total-row grand" style="margin-top:8px"><span>Total</span><span>${money(Math.max(0, sub - disc))}</span></div>
          <div class="disc">Entrega para <b style="color:#fff">${esc(ME.email)}</b></div>
        </div>
      </div>
    </div>`;
}
async function confirmPayment() {
  const terms = $("ck-terms");
  if (!terms || !terms.checked) { toast("Aceite os termos para continuar.", true); return; }
  const btn = $("btn-pay");
  if (btn) { btn.disabled = true; btn.textContent = "Criando pedido..."; }
  try {
    const created = await api("/api/orders/checkout", "POST", { items: cart, coupon_code: couponCode, payment_method: "pix" });
    cart = []; couponCode = ""; couponPreview = null;
    localStorage.removeItem("bv_coupon"); saveCart();
    renderCart();
    renderPixWaiting(created.order);
  } catch (e) {
    if (/indisponível/i.test(e.message)) {
      try { await loadBootstrap(); } catch (_) {}
      toast("Atualizamos seu carrinho: removemos itens que saíram da loja. Confira e tente de novo.", true);
    } else {
      toast(e.message, true);
    }
    const b = $("btn-pay");
    if (b) { b.disabled = false; b.textContent = "Continuar e ver o Pix"; }
  }
}
function copyText(t) {
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast("Código copiado 📋"));
  else toast(t);
}
/* Pix MANUAL: cliente vê a chave, confirma que pagou e o pedido fica
   pendente até o admin confirmar no painel (aí sim entrega: link + key). */
function renderPixWaiting(order) {
  const confirmed = !!order.pix_confirmed;
  const pixKey = order.pix_key || BOOT.settings.pix_key || "";
  $("checkout-box").innerHTML = `
    <div class="modal-head"><h2>💠 Pague com Pix</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body">
      <p style="color:var(--muted);line-height:1.65">Pedido <b style="color:#fff">${esc(order.code)}</b> criado — total <b style="color:#fff">${money(order.total_cents)}</b>.</p>
      <div class="field" style="margin-top:16px"><label>CHAVE PIX DA LOJA</label>
        <div class="codebox" style="margin:0"><span>${esc(pixKey)}</span><button onclick="copyText('${esc(pixKey)}')">COPIAR</button></div></div>
      <div class="field"><label>CÓDIGO DE IDENTIFICAÇÃO DO PEDIDO</label>
        <div class="codebox" style="margin:0"><span>PIX-${esc(order.code)}</span><button onclick="copyText('PIX-${esc(order.code)}')">COPIAR</button></div></div>
      <ol style="color:var(--muted);line-height:1.7;margin:8px 0 18px 20px;font-size:14px">
        <li>Abra o app do seu banco e pague <b style="color:#fff">${money(order.total_cents)}</b> para a chave acima.</li>
        <li>Volte aqui e toque em <b style="color:#fff">“Já fiz o Pix”</b>.</li>
        <li>O admin confirma o recebimento no painel e seu produto é liberado com <b style="color:#fff">link de download + key</b>.</li>
      </ol>
      ${confirmed ? `
        <div style="background:#2a2206;border:1px solid #713f12;color:#fde68a;border-radius:13px;padding:15px 17px;font-weight:700;line-height:1.6">
          ⏳ Pagamento informado! Seu pedido está <b>pendente</b> aguardando a confirmação do admin.<br>
          <span style="font-weight:600;font-size:13px">Assim que for aprovado, você recebe uma notificação 🔔 e o link de download + sua key aparecem aqui e em Meus pedidos.</span>
        </div>` : `
        <button class="btn primary block" id="btn-i-paid" onclick="confirmPixPaid(${order.id})">✅ Já fiz o Pix — confirmar pagamento</button>`}
      <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
        <button class="btn" onclick="closeAll();openOrders()">Meus pedidos</button>
        <button class="btn ghost" onclick="closeAll();showView('loja')">Continuar comprando</button>
      </div>
    </div>`;
  $("modal-checkout").classList.add("open");
  topOverlay("modal-checkout");
}
async function confirmPixPaid(orderId) {
  const btn = $("btn-i-paid");
  if (btn) { btn.disabled = true; btn.textContent = "Registrando..."; }
  try {
    const r = await api(`/api/orders/${orderId}/pay`, "POST", { payment_method: "pix" });
    renderPixWaiting(r.order);
    toast("Pix informado! Aguardando confirmação do admin ⏳");
  } catch (e) {
    toast(e.message, true);
    const b = $("btn-i-paid");
    if (b) { b.disabled = false; b.textContent = "✅ Já fiz o Pix — confirmar pagamento"; }
  }
}
async function openPixOrder(orderId) {
  try {
    const r = await api("/api/orders/" + orderId);
    closeAll();
    renderPixWaiting(r.order);
  } catch (e) { toast(e.message, true); }
}

function statusLabel(s) {
  return { pending: "Aguardando pagamento", paid: "Pago", delivered: "Entregue", canceled: "Cancelado", refunded: "Reembolsado" }[s] || s;
}

/* ---------------- pedidos do cliente ---------------- */
async function openOrders() {
  if (!ME) { requireLogin(() => openOrders()); return; }
  closeAll();
  $("orders-box").innerHTML = `<div class="modal-head"><h2>📦 Meus pedidos</h2><button class="xbtn" onclick="closeAll()">✕</button></div><div class="modal-body">Carregando...</div>`;
  $("modal-orders").classList.add("open");
  try {
    const r = await api("/api/orders/my");
    const body = $("orders-box").querySelector(".modal-body");
    if (!r.orders.length) { body.innerHTML = `<div class="empty">Nenhum pedido ainda.</div>`; return; }
    body.innerHTML = r.orders.map((o) => `
      <div class="order-card">
        <div class="top"><b>${esc(o.code)}</b><span class="pill-status st-${esc(o.status)}">${esc(statusLabel(o.status))}</span></div>
        <div style="color:var(--muted2);font-size:12.5px;margin:6px 0">${esc(o.created_at)} • ${esc(o.payment_method)} • Total <b style="color:#fff">${money(o.total_cents)}</b>${o.discount_cents ? ` (economizou ${money(o.discount_cents)})` : ""}</div>
        ${o.items.map((it) => `
          <div style="border-top:1px solid var(--line);padding:10px 0">
            <div style="font-weight:700;font-size:14px">${esc(it.name)} <small style="color:var(--muted2)">x${it.qty}</small></div>
            ${it.download_url ? `<div class="codebox" style="border-color:var(--accent);background:var(--accent-soft)"><span>⬇️ <a href="${esc(it.download_url)}" target="_blank" rel="noopener" style="color:#fff;font-weight:800;text-decoration:underline">Baixar produto</a><br><small style="color:var(--muted)">${esc(it.download_url)}</small></span><button onclick="copyText('${esc(it.download_url)}')">COPIAR LINK</button></div>` : ""}
            ${(it.codes || []).map((c) => `<div class="codebox"><span>🔑 ${esc(c)}</span><button onclick="copyText('${esc(c)}')">COPIAR KEY</button></div>`).join("")}
          </div>`).join("")}
        ${o.status === "pending" && o.payment_method === "pix" && o.pix_confirmed ? `<p style="color:#fde68a;font-size:13px;margin-top:8px;font-weight:700">💠 Pix informado — aguardando confirmação do admin ⏳</p>` : ""}
        ${o.status === "pending" && o.payment_method === "pix" && !o.pix_confirmed ? `<button class="btn primary small" onclick="openPixOrder(${o.id})">💠 Ver Pix e pagar</button>` : ""}
        ${o.status === "pending" && o.payment_method !== "pix" ? `<button class="btn primary small" onclick="payExisting(${o.id})">Pagar agora</button>` : ""}
        ${o.delivery_note && o.status === "paid" ? `<p style="color:var(--amber);font-size:13px;margin-top:8px">⏳ ${esc(o.delivery_note)}</p>` : ""}
      </div>`).join("");
  } catch (e) { toast(e.message, true); }
}
async function payExisting(id) {
  try {
    const cur = await api("/api/orders/" + id);
    if (cur.order.payment_method === "pix") { openPixOrder(id); return; }
    const r = await api(`/api/orders/${id}/pay`, "POST", { payment_method: cur.order.payment_method });
    toast(r.order.status === "delivered" ? "Pagamento aprovado e entregue 🎉" : "Pagamento aprovado — aguardando entrega");
    openOrders();
  } catch (e) { toast(e.message, true); }
}

/* ---------------- fórum ---------------- */
let TOPICS = [];
function showView(name) {
  document.querySelectorAll("section.view").forEach((s) => s.classList.remove("active"));
  $("view-" + name).classList.add("active");
  document.querySelectorAll("[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === name));
  closeAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "forum") renderTopics();
  if (name === "faq") renderFaqs();
  if (name === "suporte") renderSupport();
}
async function renderTopics() {
  const box = $("topic-list");
  if (!settingsBool("forum_enabled")) { box.innerHTML = `<div class="empty">Fórum desativado pela loja.</div>`; return; }
  box.innerHTML = `<div class="empty">Carregando tópicos...</div>`;
  try {
    const r = await api("/api/forum/topics");
    TOPICS = r.topics || [];
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const q = ($("forum-search")?.value || "").toLowerCase();
  const list = TOPICS.filter((t) => !q || (t.title + " " + (t.body || "")).toLowerCase().includes(q));
  box.innerHTML = list.length ? list.map((t) => `
    <div class="topic-row" onclick="openTopic(${t.id})">
      <div>
        <h3>${t.pinned ? '<span class="pin">📌 FIXADO</span>' : ""}${t.locked ? '<span class="pin" style="background:#26262e;color:#c4c4ce">🔒 TRAVADO</span>' : ""}${esc(t.title)}</h3>
        <p>${esc((t.body || "").slice(0, 110))}...</p>
        <p style="font-size:12px">por <b style="color:var(--muted)">${esc(t.author)}</b> • ${esc(t.category || "Geral")} • ${esc(t.created_at || "")}</p>
      </div>
      <div class="topic-stats">💬 ${t.replies || 0}<br>👁 ${t.views || 0}</div>
    </div>`).join("") : `<div class="empty">Nenhum tópico encontrado. Crie o primeiro!</div>`;
}
function openTopicForm() {
  if (!ME) { requireLogin(() => openTopicForm()); return; }
  $("topic-box").innerHTML = `
    <div class="modal-head"><h2>✏️ Novo tópico</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body">
      <form onsubmit="return submitTopic(event)">
        <div class="frow">
          <div class="field"><label>TÍTULO</label><input id="tp-title" required placeholder="Título do tópico"></div>
          <div class="field"><label>CATEGORIA</label><select id="tp-cat"><option>Geral</option><option>Suporte</option><option>Promoções</option><option>Sugestões</option><option>Comunidade</option></select></div>
        </div>
        <div class="field"><label>MENSAGEM</label><textarea id="tp-body" required placeholder="Escreva sua mensagem..."></textarea></div>
        <button class="btn primary block" type="submit">Publicar tópico</button>
      </form>
    </div>`;
  $("modal-topic").classList.add("open");
}
async function submitTopic(e) {
  e.preventDefault();
  try {
    const r = await api("/api/forum/topics", "POST", { title: $("tp-title").value, body: $("tp-body").value, category: $("tp-cat").value });
    closeAll(); await renderTopics(); openTopic(r.id);
    toast("Tópico publicado 💬");
  } catch (err) { toast(err.message, true); }
  return false;
}
async function openTopic(id) {
  closeAll();
  $("topic-box").innerHTML = `<div class="modal-head"><h2>💬 Tópico</h2><button class="xbtn" onclick="closeAll()">✕</button></div><div class="modal-body">Carregando...</div>`;
  $("modal-topic").classList.add("open");
  try {
    const r = await api("/api/forum/topic/" + id);
    const t = r.topic;
    $("topic-box").innerHTML = `
      <div class="modal-head"><h2 style="font-size:17px">${esc(t.title)}</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
      <div class="modal-body">
        <div style="color:var(--muted2);font-size:12.5px;margin-bottom:10px">por <b style="color:#fff">${esc(t.author)}</b> • ${esc(t.category || "")} • ${esc(t.created_at || "")} • 👁 ${t.views || 0}</div>
        <p style="line-height:1.65;white-space:pre-wrap">${esc(t.body || "")}</p>
        <h3 style="margin:22px 0 6px">Respostas (${r.replies.length})</h3>
        ${r.replies.map((x) => `<div class="reply"><span class="who">${esc(x.author)}</span><span class="when">${esc(x.created_at || "")}</span><p style="margin-top:6px;line-height:1.6;color:var(--muted)">${esc(x.body)}</p></div>`).join("") || `<p style="color:var(--muted)">Nenhuma resposta ainda.</p>`}
        ${ME ? (t.locked && ME.role !== "admin" ? `<p style="color:var(--amber);margin-top:16px">🔒 Tópico travado pela moderação.</p>` : `
        <form onsubmit="return submitReply(event,${t.id})" style="margin-top:18px">
          <div class="field"><label>RESPONDER COMO ${esc(ME.name.toUpperCase())}</label><textarea id="rp-body" required placeholder="Escreva sua resposta..."></textarea></div>
          <button class="btn primary small" type="submit">Responder</button>
        </form>`) : `<p style="margin-top:14px;color:var(--muted)">Faça login para responder.</p>`}
      </div>`;
  } catch (err) { toast(err.message, true); closeAll(); }
}
async function submitReply(e, tid) {
  e.preventDefault();
  try {
    await api("/api/forum/reply/" + tid, "POST", { body: $("rp-body").value });
    openTopic(tid); renderTopics();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- suporte / faq / textos ---------------- */
function renderFaqs() {
  const html = (BOOT.faqs || []).map((f) => `<details class="faq-item"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("");
  const list = $("faq-list"); if (list) list.innerHTML = html || `<div class="empty">Nenhuma pergunta configurada.</div>`;
  const mini = $("faq-mini"); if (mini) mini.innerHTML = (BOOT.faqs || []).slice(0, 3).map((f) => `<details class="faq-item"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("");
}
function renderSupport() {
  if (ME) {
    const n = $("tk-name"), e = $("tk-email");
    if (n && !n.value) n.value = ME.name;
    if (e && !e.value) e.value = ME.email;
  }
  renderFaqs();
}
async function submitTicket(e) {
  e.preventDefault();
  try {
    await api("/api/tickets", "POST", { name: $("tk-name").value, email: $("tk-email").value, subject: $("tk-subject").value, body: $("tk-body").value });
    toast("Ticket enviado! Responderemos em breve 🎫");
    e.target.reset(); renderUserArea();
  } catch (err) { toast(err.message, true); }
  return false;
}
async function subscribeNews(e) {
  e.preventDefault();
  try {
    await api("/api/newsletter", "POST", { email: $("news-email").value });
    toast("Inscrição confirmada 📬");
    e.target.reset();
  } catch (err) { toast(err.message, true); }
  return false;
}
function openText(kind) {
  const s = BOOT.settings;
  const title = kind === "about" ? "Sobre nós" : "Termos e garantia";
  const body = kind === "about" ? s.about_text : s.terms_text;
  $("text-box").innerHTML = `
    <div class="modal-head"><h2>${title}</h2><button class="xbtn" onclick="closeAll()">✕</button></div>
    <div class="modal-body"><p style="white-space:pre-wrap;line-height:1.7;color:var(--muted)">${esc(body || "")}</p></div>`;
  $("modal-text").classList.add("open");
}

/* ---------------- init ---------------- */
$("search").addEventListener("input", () => { if (!document.getElementById("view-loja").classList.contains("active")) showView("loja"); renderProducts(); });
loadCart();
loadBootstrap().then(async () => {
  await refreshMe();
  renderCart();
  if (couponCode) revalidateCoupon();
  checkMaintenance();
}).catch((e) => {
  console.error("[BLACKVAULT] API indisponível:", e);
  toast("⚠️ Backend não conectado (API 404). Este site precisa do servidor Python rodando (python3 server.py) — hospedagem estática (Netlify) sozinha não roda login/compras/admin.", true);
});
