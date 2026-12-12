/* BLACKVAULT — Painel Admin */
let ME = null;
let CUR = "R$";
let DATA = { products: [], categories: [], orders: [], users: [], coupons: [], reviews: [], banners: [], faqs: [], topics: [], tickets: [], subscribers: [], audit: [] };
let confirmCb = null;
let keysFilterProduct = 0;
let secHours = 24, secEvType = "", secEvQ = "", secAccCls = "", secAccQ = "";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function money(cents) { return CUR + " " + (Number(cents || 0) / 100).toFixed(2).replace(".", ","); }
function toCents(v) { return Math.round(parseFloat(String(v || "0").replace(",", ".")) * 100) || 0; }
function toReais(cents) { return (Number(cents || 0) / 100).toFixed(2); }
function toast(msg, isErr) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  $("toasts").appendChild(el);
  setTimeout(() => el.remove(), 3400);
}
async function api(path, method = "GET", body = null) {
  const res = await fetch(path, {
    method, credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data.error || ("Erro " + res.status));
  return data;
}
function fmtAddrAdmin(a) {
  if (!a) return "";
  const cep = a.cep ? String(a.cep).replace(/(\d{5})(\d{3})/, "$1-$2") : "";
  return [a.street + (a.number ? ", " + a.number : ""), a.complement || "", a.district || "", (a.city || "") + "/" + (a.uf || ""), cep ? "CEP " + cep : ""].filter(Boolean).join(" - ");
}
function shipLabelAdmin(m) {
  return { pac: "PAC Econômico", sedex: "SEDEX Expresso", transportadora: "Transportadora" }[m] || (m || "");
}
function statusPill(s) {
  const label = { pending: "Pendente", paid: "Pago", shipped: "Enviado 🚚", delivered: "Entregue", canceled: "Cancelado", refunded: "Reembolsado" }[s] || s;
  return `<span class="pill-status st-${esc(s)}">${esc(label)}</span>`;
}
function openModal(html) { $("admin-modal-box").innerHTML = html; $("admin-modal").classList.add("open"); }
function closeModal() { $("admin-modal").classList.remove("open"); }
$("admin-modal").addEventListener("click", (e) => { if (e.target === $("admin-modal")) closeModal(); });
function confirmModal(msg, cb) {
  confirmCb = cb;
  openModal(`<div class="modal-head"><h2>Confirmar</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
    <div class="modal-body"><p style="color:var(--muted);line-height:1.6">${esc(msg)}</p>
    <div style="display:flex;gap:10px;margin-top:18px"><button class="btn danger" style="flex:1" onclick="doConfirm()">Sim, confirmar</button><button class="btn" style="flex:1" onclick="closeModal()">Voltar</button></div></div>`);
}
function doConfirm() { const cb = confirmCb; confirmCb = null; closeModal(); if (cb) cb(); }

/* ---------------- navegação ---------------- */
const NAV = [
  { group: "GERAL", items: [
    ["dashboard", "📊", "Dashboard", "Visão geral e KPIs"],
  ]},
  { group: "CATÁLOGO", items: [
    ["products", "🛍️", "Produtos", "Criar, editar e ativar"],
    ["categories", "🗂️", "Categorias", "Organização da loja"],
    ["keys", "🔑", "Códigos & Estoque", "Chaves Steam e gift cards"],
  ]},
  { group: "VENDAS", items: [
    ["orders", "📦", "Pedidos", "Entrega, cancelamento e reembolso"],
    ["coupons", "🎟️", "Cupons", "Descontos e validade"],
    ["reports", "📈", "Relatórios", "Top produtos e exportações"],
  ]},
  { group: "CLIENTES", items: [
    ["users", "👥", "Usuários", "Clientes, saldos e acessos"],
    ["reviews", "⭐", "Avaliações", "Moderação de comentários"],
    ["newsletter", "📬", "Newsletter & Avisos", "E-mails e broadcast"],
  ]},
  { group: "CONTEÚDO", items: [
    ["banners", "🖼️", "Banners", "Faixas promocionais"],
    ["faqs", "❓", "FAQ", "Perguntas frequentes"],
    ["forum", "💬", "Fórum", "Moderação da comunidade"],
    ["tickets", "🎫", "Suporte", "Tickets dos clientes"],
  ]},
  { group: "SEGURANÇA", items: [
    ["security", "🛡️", "Segurança & Logs", "Ataques, acessos e mitigação"],
  ]},
  { group: "SISTEMA", items: [
    ["settings", "⚙️", "Configurações", "Loja, pagamentos e tema"],
    ["account", "🔐", "Minha conta", "Senha e segurança"],
    ["audit", "🧾", "Auditoria", "Registro de ações admin"],
    ["system", "🗄️", "Backup & Sistema", "SQLite, exports e restore"],
  ]},
];
const TITLES = {};
NAV.forEach((g) => g.items.forEach(([id, icon, title, sub]) => { TITLES[id] = { icon, title, sub }; }));

function renderNav() {
  $("side-nav").innerHTML = NAV.map((g) => `
    <div class="side-group">${g.group}</div>
    ${g.items.map(([id, icon, title]) => `
      <button class="side-btn" data-sec="${id}" onclick="showSection('${id}')">${icon} ${title}<span class="cnt" id="cnt-${id}" style="display:none"></span></button>`).join("")}
  `).join("");
}
function setBadge(sec, n) {
  const el = document.getElementById("cnt-" + sec);
  if (!el) return;
  el.style.display = n > 0 ? "" : "none";
  el.textContent = n;
}
const LOADERS = {};
function showSection(id) {
  document.querySelectorAll(".admin-view").forEach((v) => v.classList.remove("active"));
  $("view-" + id).classList.add("active");
  document.querySelectorAll(".side-btn").forEach((b) => b.classList.toggle("active", b.dataset.sec === id));
  const t = TITLES[id] || { title: id, sub: "" };
  $("page-title").textContent = t.icon + " " + t.title;
  $("page-sub").textContent = t.sub || "";
  closeModal();
  if (LOADERS[id]) LOADERS[id]().catch((e) => toast(e.message, true));
}

/* ---------------- login / sessão ---------------- */
async function bootAdmin() {
  renderNav();
  try {
    const me = await api("/api/auth/me");
    if (me.user && me.user.role === "admin") { ME = me.user; return enterApp(); }
  } catch (_) {}
  $("admin-login").style.display = "grid";
}
async function doAdminLogin(e) {
  e.preventDefault();
  try {
    const r = await api("/api/auth/login", "POST", { email: $("lg-email").value, password: $("lg-pass").value });
    if (r.user.role !== "admin") {
      await api("/api/auth/logout", "POST", {});
      toast("Esta conta não tem permissão de administrador.", true);
      return false;
    }
    ME = r.user;
    enterApp();
    toast("Bem-vindo ao painel, " + ME.name + " 👋");
  } catch (err) { toast(err.message, true); }
  return false;
}
async function enterApp() {
  $("admin-login").style.display = "none";
  $("admin-app").style.display = "flex";
  $("admin-chip").innerHTML = `<span class="avatar">${esc((ME.name || "A").charAt(0).toUpperCase())}</span><span>${esc(ME.name)}<br><small style="color:var(--accent2)">ADMIN</small></span>`;
  try {
    const s = await api("/api/admin/settings");
    CUR = s.settings.currency_symbol || "R$";
    document.documentElement.dataset.accent = s.settings.accent_color || "violet";
    if (String(s.settings.default_admin_notice) === "1") {
      $("warn-slot").innerHTML = `<div class="warnbar">⚠️ Você ainda usa a senha padrão (admin123). Troque já em <b>Minha conta</b> — qualquer pessoa com acesso a esta rede pode entrar no painel.</div>`;
    } else $("warn-slot").innerHTML = "";
  } catch (_) {}
  showSection("dashboard");
}
async function adminLogout() {
  try { await api("/api/auth/logout", "POST", {}); } catch (_) {}
  location.reload();
}

/* ---------------- dashboard ---------------- */
LOADERS.dashboard = async () => {
  const d = await api("/api/admin/dashboard");
  setBadge("tickets", d.tickets_open || 0);
  setBadge("orders", d.status_counts?.pending || 0);
  setBadge("reviews", d.reviews_pending || 0);
  setBadge("keys", d.low_stock?.length || 0);
  const max = Math.max(1, ...d.chart14.map((c) => c.revenue_cents));
  const box = $("view-dashboard");
  box.innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="lbl">Receita hoje</div><div class="val">${money(d.revenue_today_cents)}</div><div class="sub2">${d.orders_today} pedido(s) hoje</div></div>
      <div class="kpi"><div class="lbl">Receita no mês</div><div class="val">${money(d.revenue_month_cents)}</div><div class="sub2">Total geral: ${money(d.revenue_total_cents)}</div></div>
      <div class="kpi"><div class="lbl">Pedidos</div><div class="val">${d.orders_total}</div><div class="sub2">Pendentes: ${d.status_counts?.pending || 0}</div></div>
      <div class="kpi"><div class="lbl">Clientes</div><div class="val">${d.users_total}</div><div class="sub2">+${d.users_today} hoje</div></div>
      <div class="kpi"><div class="lbl">Produtos ativos</div><div class="val">${d.products_active}</div><div class="sub2">${d.keys_available} códigos em estoque</div></div>
      <div class="kpi"><div class="lbl">Tickets abertos</div><div class="val">${d.tickets_open}</div><div class="sub2">${d.keys_sold} códigos vendidos</div></div>
    </div>
    <div class="grid2">
      <div class="panel"><h3>Receita — últimos 14 dias</h3>
        <div class="chart">${d.chart14.map((c) => `<div class="bar-col"><div class="bar" style="height:${Math.max(3, Math.round(c.revenue_cents / max * 120))}px" title="${esc(c.day)}: ${money(c.revenue_cents)}"></div><div class="bl">${esc(c.day)}</div></div>`).join("")}</div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">${Object.entries(d.status_counts || {}).map(([s, n]) => `${statusPill(s)} <b style="margin-right:8px">${n}</b>`).join("")}</div>
      </div>
      <div class="panel"><h3>⚠️ Estoque baixo / esgotado</h3>
        ${d.low_stock?.length ? d.low_stock.map((p) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)"><span>${esc(p.name)}</span><span><b style="color:${p.stock <= 0 ? "var(--red)" : "var(--amber)"}">${p.stock} un.</b> <button class="mini-btn" onclick="gotoKeys(${p.id})">Repor</button></span></div>`).join("") : `<p style="color:var(--muted)">Nenhum produto com estoque baixo. ✅</p>`}
        <h3 style="margin-top:20px">🏆 Produtos mais vendidos</h3>
        ${d.top_products?.length ? d.top_products.map((p, i) => `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:13.5px"><span>${i + 1}. ${esc(p.produto || "Produto removido")}</span><span><b>${p.qtd}x</b> • ${money(p.receita)}</span></div>`).join("") : `<p style="color:var(--muted)">Nenhuma venda registrada ainda.</p>`}
      </div>
    </div>
    <div class="panel"><div class="panel-head"><h3>Pedidos recentes</h3><button class="mini-btn" onclick="showSection('orders')">Ver todos</button></div>
      <div class="tblwrap"><table><thead><tr><th>Código</th><th>Data</th><th>Total</th><th>Pagamento</th><th>Status</th><th></th></tr></thead>
      <tbody>${d.recent_orders.map((o) => `<tr><td class="mono">${esc(o.code)}</td><td>${esc(o.created_at)}</td><td><b>${money(o.total_cents)}</b></td><td>${esc(o.payment_method)}</td><td>${statusPill(o.status)}</td><td><button class="mini-btn" onclick="openOrderById(${o.id})">Detalhes</button></td></tr>`).join("") || `<tr><td colspan="6" class="empty-small">Nenhum pedido ainda.</td></tr>`}</tbody></table></div>
    </div>`;
  DATA.recent = d.recent_orders;
};
function gotoKeys(pid) { keysFilterProduct = pid; showSection("keys"); }

/* ---------------- produtos ---------------- */
LOADERS.products = async () => {
  const r = await api("/api/admin/products");
  DATA.products = r.products;
  const catName = (id) => (DATA.categories.find((c) => c.id === Number(id)) || {}).name || "—";
  if (!DATA.categories.length) { try { DATA.categories = (await api("/api/admin/categories")).categories; } catch (_) {} }
  $("view-products").innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>Produtos (${DATA.products.length})</h3>
        <span style="display:flex;gap:8px;flex-wrap:wrap"><input class="search-in" id="prod-search" placeholder="Buscar produto...">
        <button class="btn primary small" onclick="openProductForm()">+ Novo produto</button></span></div>
      <div class="tblwrap"><table><thead><tr><th>Produto</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Entrega</th><th>Ativo</th><th>Ações</th></tr></thead>
      <tbody id="prod-rows"></tbody></table></div>
    </div>`;
  const renderRows = () => {
    const q = ($("prod-search").value || "").toLowerCase();
    const list = DATA.products.filter((p) => !q || p.name.toLowerCase().includes(q));
    $("prod-rows").innerHTML = list.map((p) => `<tr>
      <td><b>${esc(p.emoji || "◆")}</b> ${esc(p.name)}${p.featured ? " ⭐" : ""}${p.download_url ? " ⬇️" : ""}<br><small style="color:var(--muted2)">${esc(p.platform || "")} • ${esc(p.type)}${p.download_url ? " • com download" : ""}</small></td>
      <td>${esc(catName(p.category_id))}</td><td><b>${money(p.price_cents)}</b>${p.old_price_cents > p.price_cents ? `<br><small style="color:var(--muted2)"><s>${money(p.old_price_cents)}</s></small>` : ""}</td>
      <td>${p.stock <= 0 ? `<b style="color:var(--red)">Esgotado</b>` : p.stock <= 3 ? `<b style="color:var(--amber)">${p.stock}</b>` : p.stock}</td>
      <td>${p.delivery === "auto_code" ? "⚡ Automática" : "🧑‍💻 Assistida"}</td>
      <td>${p.active ? "✅" : "⛔"}</td>
      <td><div class="acts">
        <button class="mini-btn" onclick="openProductForm(${p.id})">Editar</button>
        <button class="mini-btn" onclick="gotoKeys(${p.id})">Códigos</button>
        <button class="mini-btn ${p.active ? "warn" : "ok"}" onclick="toggleProductActive(${p.id})">${p.active ? "Desativar" : "Ativar"}</button>
        <button class="mini-btn danger" onclick="askDeleteProduct(${p.id})">Apagar</button>
      </div></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum produto.</td></tr>`;
  };
  $("prod-search").addEventListener("input", renderRows);
  renderRows();
};
async function toggleProductActive(id) {
  const p = DATA.products.find((x) => x.id === id);
  await api("/api/admin/products/" + id, "PUT", { active: p.active ? 0 : 1 });
  toast(p.active ? "Produto desativado" : "Produto ativado");
  LOADERS.products();
}
function askDeleteProduct(id) {
  const p = DATA.products.find((x) => x.id === id);
  confirmModal(`Apagar definitivamente "${p.name}"? Os códigos e avaliações dele também serão apagados.`, async () => {
    await api("/api/admin/products/" + id, "DELETE");
    toast("Produto apagado."); LOADERS.products();
  });
}
function openProductForm(id) {
  const p = id ? DATA.products.find((x) => x.id === id) : null;
  const cats = DATA.categories.map((c) => `<option value="${c.id}" ${p && Number(p.category_id) === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  openModal(`<div class="modal-head"><h2>${p ? "Editar produto" : "Novo produto"}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveProduct(event,${p ? p.id : "null"})">
    <div class="field"><label>NOME *</label><input id="pf-name" required value="${esc(p?.name || "")}" placeholder="Ex.: Faca Lendária Noir"></div>
    <div class="frow">
      <div class="field"><label>SLUG (vazio = automático)</label><input id="pf-slug" value="${esc(p?.slug || "")}" placeholder="auto"></div>
      <div class="field"><label>CATEGORIA</label><select id="pf-cat">${cats || '<option value="0">Sem categoria</option>'}</select></div>
    </div>
    <div class="frow">
      <div class="field"><label>TIPO</label><select id="pf-type">
        ${["skin", "steam_code", "gift_card", "subscription", "gems", "software", "other"].map((t) => `<option value="${t}" ${p?.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="field"><label>PLATAFORMA</label><input id="pf-platform" value="${esc(p?.platform || "")}" placeholder="Steam, Xbox, PSN..."></div>
    </div>
    <div class="frow">
      <div class="field"><label>REGIÃO</label><input id="pf-region" value="${esc(p?.region || "Global")}"></div>
      <div class="field"><label>ENTREGA</label><select id="pf-delivery">
        <option value="physical" ${p?.delivery === "physical" ? "selected" : ""}>🚚 Peça física (envio após Pix)</option>
        <option value="auto_code" ${p?.delivery === "auto_code" ? "selected" : ""}>⚡ Automática (código digital)</option>
        <option value="manual" ${p?.delivery === "manual" ? "selected" : ""}>🧑‍💻 Assistida (estoque manual)</option></select></div>
    </div>
    <div class="frow">
      <div class="field"><label>PREÇO (${CUR}) *</label><input id="pf-price" required inputmode="decimal" value="${p ? toReais(p.price_cents) : ""}" placeholder="49.90"></div>
      <div class="field"><label>PREÇO ANTIGO (opcional)</label><input id="pf-old" inputmode="decimal" value="${p?.old_price_cents ? toReais(p.old_price_cents) : ""}" placeholder="99.90"></div>
    </div>
    <div class="frow">
      <div class="field"><label>ESTOQUE MANUAL (entrega assistida)</label><input id="pf-stock" type="number" min="0" value="${p?.manual_stock ?? 0}"></div>
      <div class="field"><label>EMOJI / ÍCONE</label><input id="pf-emoji" value="${esc(p?.emoji || "◆")}"></div>
    </div>
    <div class="field"><label>URL DA IMAGEM (opcional — substitui o emoji)</label><input id="pf-image" value="${esc(p?.image_url || "")}" placeholder="https://..."></div>
    <div class="field"><label>⬇ LINK DE DOWNLOAD DO PRODUTO (liberado ao cliente após você aprovar o Pix)</label><input id="pf-download" value="${esc(p?.download_url || "")}" placeholder="https://drive... / mediafire... (fica visível só no pedido entregue)"></div>
    <div class="frow">
      <div class="field"><label>SKU</label><input id="pf-sku" value="${esc(p?.sku || "")}" placeholder="Ex.: FR-12345"></div>
      <div class="field"><label>CÓDIGO OEM</label><input id="pf-oem" value="${esc(p?.oem || "")}" placeholder="Ex.: 45020-K01-900"></div>
    </div>
    <div class="frow">
      <div class="field"><label>FABRICANTE / MARCA DA PEÇA</label><input id="pf-brand" value="${esc(p?.brand || "")}" placeholder="Bosch, TRW, Nakata..."></div>
      <div class="field"><label>CONDIÇÃO</label><select id="pf-condition">
        ${["nova", "original", "usada", "recondicionada"].map((c) => `<option value="${c}" ${p?.condition === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
    </div>
    <div class="frow">
      <div class="field"><label>GARANTIA (meses)</label><input id="pf-warranty" type="number" min="0" value="${p?.warranty_months ?? 3}"></div>
      <div class="field"><label>PESO (kg, p/ frete)</label><input id="pf-weight" inputmode="decimal" value="${p?.weight_kg ?? ""}" placeholder="Ex.: 1.5 (vazio = 1kg)"></div>
    </div>
    <div class="frow">
      <div class="field"><label>TIPO DE VEÍCULO</label><select id="pf-vtype">
        <option value="ambos" ${p?.vehicle_type === "ambos" || !p ? "selected" : ""}>🔧 Carro e moto (universal)</option>
        <option value="carro" ${p?.vehicle_type === "carro" ? "selected" : ""}>🚗 Somente carro</option>
        <option value="moto" ${p?.vehicle_type === "moto" ? "selected" : ""}>🏍️ Somente moto</option></select></div>
      <div class="field"><label>INSTALAÇÃO (nota)</label><input id="pf-install" value="${esc(p?.install_note || "")}" placeholder="Ex.: exige elevador • 30 min"></div>
    </div>
    <div class="field"><label>COMPATIBILIDADE (JSON — lista de veículos)</label>
      <textarea id="pf-compat" placeholder='[{"make":"Honda","model":"CG 160 Titan","year_from":2022,"year_to":2026}]'>${esc(p?.compatibility ? JSON.stringify(p.compatibility) : "")}</textarea>
      <small style="color:var(--muted2)">Vazio = universal. Formato: make, model, year_from, year_to (engine opcional).</small></div>
    <div class="frow">
      <div class="field"><label>GRADIENTE DO CARD (cores CSS)</label><input id="pf-grad" value="${esc(p?.gradient || "#7c3aed,#111827")}" placeholder="#7c3aed,#111827"></div>
      <div class="field"><label>SELO (badge)</label><input id="pf-badge" value="${esc(p?.badge || "")}" placeholder="TOP, -50%, NOVO..."></div>
    </div>
    <div class="field"><label>DESCRIÇÃO</label><textarea id="pf-desc">${esc(p?.description || "")}</textarea></div>
    <div style="display:flex;gap:22px;margin-bottom:16px;flex-wrap:wrap">
      <label style="font-weight:700;font-size:13.5px"><input type="checkbox" id="pf-featured" ${p?.featured ? "checked" : ""} style="accent-color:var(--accent)"> ⭐ Destaque</label>
      <label style="font-weight:700;font-size:13.5px"><input type="checkbox" id="pf-active" ${!p || p.active ? "checked" : ""} style="accent-color:var(--accent)"> ✅ Ativo na loja</label>
    </div>
    <button class="btn primary block" type="submit">${p ? "Salvar alterações" : "Criar produto"}</button>
  </form></div>`);
}
async function saveProduct(e, id) {
  e.preventDefault();
  const compatRaw = $("pf-compat").value.trim();
  if (compatRaw) {
    try {
      const parsed = JSON.parse(compatRaw);
      if (!Array.isArray(parsed)) throw new Error("não é lista");
    } catch (_) {
      toast("Compatibilidade inválida: use uma lista JSON válida (ex.: [{\"make\":\"Honda\",\"model\":\"CG 160 Titan\",\"year_from\":2022,\"year_to\":2026}]).", true);
      return false;
    }
  }
  const body = {
    name: $("pf-name").value, slug: $("pf-slug").value.trim(),
    category_id: Number($("pf-cat").value || 0), type: $("pf-type").value,
    platform: $("pf-platform").value, region: $("pf-region").value,
    delivery: $("pf-delivery").value, price_cents: toCents($("pf-price").value),
    old_price_cents: toCents($("pf-old").value), manual_stock: Number($("pf-stock").value || 0),
    emoji: $("pf-emoji").value, image_url: $("pf-image").value, download_url: $("pf-download").value, gradient: $("pf-grad").value,
    badge: $("pf-badge").value, description: $("pf-desc").value,
    sku: $("pf-sku").value, oem: $("pf-oem").value, brand: $("pf-brand").value,
    condition: $("pf-condition").value, warranty_months: Number($("pf-warranty").value || 3),
    weight_kg: parseFloat(String($("pf-weight").value || "0").replace(",", ".")) || 0,
    vehicle_type: $("pf-vtype").value, compatibility: compatRaw, install_note: $("pf-install").value,
    featured: $("pf-featured").checked ? 1 : 0, active: $("pf-active").checked ? 1 : 0,
  };
  try {
    if (id) await api("/api/admin/products/" + id, "PUT", body);
    else await api("/api/admin/products", "POST", body);
    closeModal(); toast("Produto salvo ✅"); LOADERS.products();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- categorias ---------------- */
LOADERS.categories = async () => {
  const r = await api("/api/admin/categories");
  DATA.categories = r.categories;
  $("view-categories").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Categorias (${r.categories.length})</h3><button class="btn primary small" onclick="openCategoryForm()">+ Nova categoria</button></div>
    <div class="tblwrap"><table><thead><tr><th>Ícone</th><th>Nome</th><th>Slug</th><th>Cor</th><th>Ordem</th><th>Ativa</th><th>Ações</th></tr></thead>
    <tbody>${r.categories.map((c) => `<tr><td style="font-size:20px">${esc(c.icon || "◆")}</td><td><b>${esc(c.name)}</b></td><td class="mono">${esc(c.slug)}</td>
      <td><span style="display:inline-block;width:16px;height:16px;border-radius:5px;background:${esc(c.color)};vertical-align:middle"></span> ${esc(c.color)}</td>
      <td>${c.sort}</td><td>${c.active ? "✅" : "⛔"}</td>
      <td><div class="acts"><button class="mini-btn" onclick="openCategoryForm(${c.id})">Editar</button>
      <button class="mini-btn danger" onclick="askDeleteCategory(${c.id})">Apagar</button></div></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhuma categoria.</td></tr>`}</tbody></table></div></div>`;
};
function askDeleteCategory(id) {
  confirmModal("Apagar esta categoria? Produtos nela ficarão sem categoria.", async () => {
    await api("/api/admin/categories/" + id, "DELETE"); toast("Categoria apagada."); LOADERS.categories();
  });
}
function openCategoryForm(id) {
  const c = id ? DATA.categories.find((x) => x.id === id) : null;
  openModal(`<div class="modal-head"><h2>${c ? "Editar categoria" : "Nova categoria"}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveCategory(event,${c ? c.id : "null"})">
    <div class="frow"><div class="field"><label>NOME *</label><input id="ct-name" required value="${esc(c?.name || "")}"></div>
    <div class="field"><label>SLUG</label><input id="ct-slug" value="${esc(c?.slug || "")}" placeholder="auto"></div></div>
    <div class="frow"><div class="field"><label>ÍCONE (emoji)</label><input id="ct-icon" value="${esc(c?.icon || "◆")}"></div>
    <div class="field"><label>COR</label><input id="ct-color" type="color" value="${esc(c?.color || "#7c3aed")}" style="height:44px;padding:4px"></div></div>
    <div class="frow"><div class="field"><label>ORDEM</label><input id="ct-sort" type="number" value="${c?.sort ?? 0}"></div>
    <div class="field"><label>ATIVA?</label><select id="ct-active"><option value="1" ${c?.active !== 0 ? "selected" : ""}>Sim</option><option value="0" ${c?.active === 0 ? "selected" : ""}>Não</option></select></div></div>
    <button class="btn primary block" type="submit">Salvar</button></form></div>`);
}
async function saveCategory(e, id) {
  e.preventDefault();
  const body = { name: $("ct-name").value, slug: $("ct-slug").value.trim(), icon: $("ct-icon").value, color: $("ct-color").value, sort: Number($("ct-sort").value || 0), active: Number($("ct-active").value) };
  try {
    if (id) await api("/api/admin/categories/" + id, "PUT", body); else await api("/api/admin/categories", "POST", body);
    closeModal(); toast("Categoria salva ✅"); LOADERS.categories();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- códigos / estoque ---------------- */
LOADERS.keys = async () => {
  if (!DATA.products.length) { try { DATA.products = (await api("/api/admin/products")).products; } catch (_) {} }
  const r = await api("/api/admin/keys?product_id=" + (keysFilterProduct || 0));
  const avail = r.keys.filter((k) => k.status === "available").length;
  const sold = r.keys.filter((k) => k.status === "sold").length;
  $("view-keys").innerHTML = `
    <div class="panel"><h3>Adicionar códigos (um por linha)</h3>
      <div class="frow" style="align-items:start">
        <div class="field"><label>PRODUTO (ENTREGA AUTOMÁTICA)</label>
          <select id="keys-product">${DATA.products.filter((p) => p.delivery === "auto_code").map((p) => `<option value="${p.id}" ${keysFilterProduct === p.id ? "selected" : ""}>${esc(p.name)} (${p.stock} em estoque)</option>`).join("") || `<option value="0">Nenhum produto automático</option>`}</select></div>
        <div class="field"><label>CÓDIGOS</label><textarea id="keys-text" placeholder="XXXXX-XXXXX-XXXXX&#10;YYYYY-YYYYY-YYYYY"></textarea></div>
      </div>
      <button class="btn primary" onclick="addKeys()">Adicionar códigos</button>
      <span style="color:var(--muted);font-size:13px;margin-left:10px">Duplicados são ignorados.</span>
    </div>
    <div class="panel"><div class="panel-head"><h3>Estoque de códigos <small style="color:var(--muted)">(${avail} disponíveis • ${sold} vendidos)</small></h3>
      <span style="display:flex;gap:8px;flex-wrap:wrap">
        <select class="search-in" id="keys-filter" onchange="keysFilterProduct=Number(this.value);LOADERS.keys()"><option value="0">Todos os produtos</option>
        ${DATA.products.map((p) => `<option value="${p.id}" ${keysFilterProduct === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
      </span></div>
      <div class="tblwrap"><table><thead><tr><th>Código</th><th>Produto</th><th>Status</th><th>Pedido</th><th>Adicionado</th><th></th></tr></thead>
      <tbody>${r.keys.map((k) => `<tr><td class="mono">${esc(k.code)}</td><td>${esc(k.product_name || ("#" + k.product_id))}</td>
        <td>${k.status === "available" ? `<span class="pill-status st-delivered">Disponível</span>` : `<span class="pill-status st-paid">Vendido</span>`}</td>
        <td>${k.order_id ? "#" + k.order_id : "—"}</td><td>${esc(k.created_at)}</td>
        <td>${k.status === "available" ? `<button class="mini-btn danger" onclick="deleteKey(${k.id})">Apagar</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="empty-small">Nenhum código cadastrado.</td></tr>`}</tbody></table></div>
    </div>`;
};
async function addKeys() {
  const pid = Number($("keys-product").value);
  const codes = $("keys-text").value.trim();
  if (!pid) { toast("Selecione um produto automático.", true); return; }
  if (!codes) { toast("Cole os códigos (um por linha).", true); return; }
  try {
    const r = await api("/api/admin/keys", "POST", { product_id: pid, codes });
    toast(`${r.added} código(s) adicionado(s) 🔑`);
    LOADERS.keys();
  } catch (e) { toast(e.message, true); }
}
async function deleteKey(id) {
  confirmModal("Apagar este código não vendido?", async () => {
    await api("/api/admin/keys/" + id, "DELETE"); toast("Código apagado."); LOADERS.keys();
  });
}

/* ---------------- pedidos ---------------- */
LOADERS.orders = async () => {
  const _sel = $("view-orders").dataset.status || "";
  const r = await api("/api/admin/orders" + (_sel ? "?status=" + encodeURIComponent(_sel) : ""));
  DATA.orders = r.orders;
  $("view-orders").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Pedidos (${r.orders.length})</h3>
      <span style="display:flex;gap:8px;flex-wrap:wrap">
        <input class="search-in" id="ord-search" placeholder="Buscar código/e-mail...">
        <select class="search-in" id="ord-status" onchange="document.getElementById('view-orders').dataset.status=this.value;LOADERS.orders()">
          <option value="">Todos os status</option>
          ${["pending", "paid", "shipped", "delivered", "canceled", "refunded"].map((s) => `<option value="${s}" ${_sel === s ? "selected" : ""}>${{ pending: "Pendente", paid: "Pago", shipped: "Enviado 🚚", delivered: "Entregue", canceled: "Cancelado", refunded: "Reembolsado" }[s]}</option>`).join("")}
        </select>
      </span></div>
      <div class="tblwrap"><table><thead><tr><th>Código</th><th>Data</th><th>Cliente</th><th>Itens</th><th>Total</th><th>Pagamento</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody id="ord-rows"></tbody></table></div></div>`;
  const render = () => {
    const q = ($("ord-search").value || "").toLowerCase();
    const list = DATA.orders.filter((o) => !q || o.code.toLowerCase().includes(q) || (o.email || "").toLowerCase().includes(q));
    $("ord-rows").innerHTML = list.map((o) => `<tr>
      <td class="mono"><b>${esc(o.code)}</b></td><td>${esc(o.created_at)}</td><td>${esc(o.email)}<br><small style="color:var(--muted2)">user #${o.user_id}</small></td>
      <td>${o.items.map((i) => `${esc(i.name)} x${i.qty}`).join("<br>")}</td><td><b>${money(o.total_cents)}</b></td><td>${esc(o.payment_method)}</td>
      <td>${statusPill(o.status)}${o.payment_method === "pix" && o.status === "pending" && o.pix_confirmed ? `<br><span class="pill-status st-paid" style="display:inline-block;margin-top:5px">💠 Pix informado</span>` : ""}</td>
      <td><div class="acts"><button class="mini-btn" onclick="openOrderById(${o.id})">Detalhes</button>
      ${o.status === "pending" && o.payment_method === "pix" && o.pix_confirmed ? `<button class="mini-btn ok" onclick="orderAction(${o.id},'confirm_pix')">💠 Confirmar Pix</button>` : ""}
      ${o.status === "pending" && o.payment_method === "pix" && !o.pix_confirmed ? `<button class="mini-btn warn" onclick="openOrderById(${o.id})">⏳ Aguardando Pix</button>` : ""}
      ${(o.status === "paid") ? `<button class="mini-btn ok" onclick="orderAction(${o.id},'deliver')">Entregar</button>` : ""}</div></td></tr>`).join("") || `<tr><td colspan="8" class="empty-small">Nenhum pedido.</td></tr>`;
  };
  $("ord-search").addEventListener("input", render);
  render();
};
function allOrdersCache() { return [...(DATA.orders || []), ...(DATA.recent || [])]; }
function openOrderById(id) {
  const o = allOrdersCache().find((x) => x.id === id);
  if (!o) { toast("Recarregue a lista de pedidos.", true); return; }
  openModal(`<div class="modal-head"><h2>📦 Pedido ${esc(o.code)}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body">
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
      ${statusPill(o.status)}<span style="color:var(--muted);font-size:13px">${esc(o.created_at)} • ${esc(o.email)} • ${esc(o.payment_method)}</span>
    </div>
    ${o.items.map((i) => `<div style="border:1px solid var(--line);border-radius:12px;padding:13px;margin-bottom:10px">
      <b>${esc(i.name)}</b> <small style="color:var(--muted2)">x${i.qty} • ${money(i.price_cents * i.qty)}</small>
      ${i.download_url ? `<div class="codebox" style="border-color:var(--accent);background:var(--accent-soft)"><span>⬇️ <a href="${esc(i.download_url)}" target="_blank" rel="noopener" style="color:#fff;font-weight:800;text-decoration:underline">Baixar produto</a><br><small style="color:var(--muted)">${esc(i.download_url)}</small></span></div>` : ""}
      ${(i.codes || []).map((c) => `<div class="codebox"><span>🔑 ${esc(c)}</span></div>`).join("")}
    </div>`).join("")}
    <div class="total-row"><span>Subtotal</span><span>${money(o.subtotal_cents)}</span></div>
    ${o.discount_cents ? `<div class="total-row" style="color:var(--green)"><span>Cupom ${esc(o.coupon_code)}</span><span>− ${money(o.discount_cents)}</span></div>` : ""}
    <div class="total-row grand"><span>Total</span><span>${money(o.total_cents)}</span></div>
    ${o.address ? `<div style="border:1px solid var(--line);border-radius:12px;padding:13px;margin-top:12px;line-height:1.65;font-size:13.5px">📍 <b>Entrega:</b> ${esc(fmtAddrAdmin(o.address))}<br>🚚 ${esc(shipLabelAdmin(o.shipping_method))} • ${o.shipping_cents ? money(o.shipping_cents) : "GRÁTIS"}${o.tracking_code ? ` • Rastreio: <span class="mono">${esc(o.tracking_code)}</span>` : ""}</div>` : ""}
    ${o.delivery_note ? `<p style="color:var(--amber);font-size:13px;margin-top:10px">⏳ ${esc(o.delivery_note)}</p>` : ""}
    ${o.payment_method === "pix" && o.status === "pending" ? `
    <div style="border:1px solid var(--line2);background:var(--accent-soft);border-radius:13px;padding:15px 17px;margin-top:14px;line-height:1.6">
      <b>💠 Pagamento Pix ${o.pix_confirmed ? "informado pelo cliente ✅" : "(cliente ainda não confirmou o envio)"}</b><br>
      <small style="color:var(--muted)">Confira o valor de <b style="color:#fff">${money(o.total_cents)}</b> na sua conta pela chave <span class="mono">${esc(o.pix_key || "")}</span> e pelo código <span class="mono">PIX-${esc(o.code)}</span> antes de confirmar.</small><br>
      <button class="btn primary small" style="margin-top:10px" onclick="orderAction(${o.id},'confirm_pix')">✅ Confirmar Pix e entregar agora</button>
    </div>` : ""}
    ${o.status === "paid" ? `
    <div style="border:1px solid var(--line2);background:var(--panel2);border-radius:13px;padding:15px 17px;margin-top:14px">
      <b>🚚 Enviar pedido</b>
      <div class="field" style="margin-top:10px"><label>CÓDIGO DE RASTREIO</label><input id="ord-tracking" placeholder="Ex.: BR123456789BR"></div>
      <button class="btn primary small" onclick="orderAction(${o.id},'ship')">Marcar como enviado</button>
      <span style="color:var(--muted2);font-size:12.5px;margin-left:8px">O cliente recebe notificação com o rastreio.</span>
    </div>` : ""}
    ${o.status === "shipped" ? `<div style="margin-top:14px"><button class="btn primary small" onclick="orderAction(${o.id},'mark_delivered')">✅ Marcar como entregue</button></div>` : ""}
    <div class="field" style="margin-top:16px"><label>OBSERVAÇÃO INTERNA</label><textarea id="ord-note">${esc(o.admin_note || "")}</textarea></div>
    <div class="frow">
      <div class="field"><label>MUDAR STATUS</label><select id="ord-status-sel">
        ${["pending", "paid", "shipped", "delivered", "canceled", "refunded"].map((s) => `<option value="${s}" ${o.status === s ? "selected" : ""}>${{ pending: "Pendente", paid: "Pago", shipped: "Enviado 🚚", delivered: "Entregue", canceled: "Cancelado", refunded: "Reembolsado" }[s]}</option>`).join("")}</select></div>
      <div class="field"><label>&nbsp;</label><button class="btn block" onclick="orderAction(${o.id},'status')">Salvar status/obs.</button></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
      <button class="btn primary small" onclick="orderAction(${o.id},'deliver')">⚡ Entregar agora (códigos/estoque)</button>
      <button class="btn small" onclick="orderAction(${o.id},'cancel')">Cancelar pedido</button>
      <button class="btn danger small" onclick="orderAction(${o.id},'refund')">Reembolsar</button>
    </div>
    <p class="disc">Cancelar/reembolsar devolve códigos vendidos ao estoque, restaura estoque manual, saldo e uso do cupom.</p>
  </div>`);
}
async function orderAction(id, action) {
  const body = { action };
  if (action === "status") {
    body.status = $("ord-status-sel").value;
    body.admin_note = $("ord-note").value;
  }
  if (action === "deliver" || action === "cancel" || action === "refund" || action === "confirm_pix") {
    const noteEl = $("ord-note"); if (noteEl) body.admin_note = noteEl.value;
  }
  if (action === "ship") {
    body.tracking_code = ($("ord-tracking")?.value || "").trim();
    if (!body.tracking_code) { toast("Informe o código de rastreio.", true); return; }
  }
  try {
    const r = await api("/api/admin/orders/" + id, "POST", body);
    toast(action === "confirm_pix" ? (r.delivered ? "Pix confirmado e pedido entregue ⚡" : "Pix confirmado — faltam códigos/estoque p/ entregar") : action === "deliver" ? (r.delivered ? "Pedido entregue ⚡" : "Entrega parcial — faltam códigos/estoque") : "Pedido atualizado ✅");
    closeModal();
    // atualiza caches visíveis
    const upd = (arr) => arr && arr.forEach((x) => { if (x.id === id && r.order) Object.assign(x, r.order); });
    upd(DATA.orders); upd(DATA.recent);
    if ($("view-orders").classList.contains("active")) LOADERS.orders();
    if ($("view-dashboard").classList.contains("active")) LOADERS.dashboard();
  } catch (e) { toast(e.message, true); }
}

/* ---------------- cupons ---------------- */
LOADERS.coupons = async () => {
  const r = await api("/api/admin/coupons");
  DATA.coupons = r.coupons;
  $("view-coupons").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Cupons (${r.coupons.length})</h3><button class="btn primary small" onclick="openCouponForm()">+ Novo cupom</button></div>
    <div class="tblwrap"><table><thead><tr><th>Código</th><th>Desconto</th><th>Mínimo</th><th>Usos</th><th>Validade</th><th>Ativo</th><th>Ações</th></tr></thead>
    <tbody>${r.coupons.map((c) => `<tr><td class="mono"><b>${esc(c.code)}</b></td>
      <td>${c.discount_type === "percent" ? c.value + "%" : money(c.value)}</td><td>${money(c.min_cents)}</td>
      <td>${c.used_count}${c.max_uses ? " / " + c.max_uses : " / ∞"}</td><td>${esc(c.expires_at || "—")}</td><td>${c.active ? "✅" : "⛔"}</td>
      <td><div class="acts"><button class="mini-btn" onclick="openCouponForm(${c.id})">Editar</button>
      <button class="mini-btn ${c.active ? "warn" : "ok"}" onclick="toggleCoupon(${c.id})">${c.active ? "Desativar" : "Ativar"}</button>
      <button class="mini-btn danger" onclick="askDeleteCoupon(${c.id})">Apagar</button></div></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum cupom.</td></tr>`}</tbody></table></div></div>`;
};
async function toggleCoupon(id) {
  const c = DATA.coupons.find((x) => x.id === id);
  await api("/api/admin/coupons/" + id, "PUT", { active: c.active ? 0 : 1 });
  LOADERS.coupons();
}
function askDeleteCoupon(id) {
  confirmModal("Apagar este cupom?", async () => { await api("/api/admin/coupons/" + id, "DELETE"); toast("Cupom apagado."); LOADERS.coupons(); });
}
function openCouponForm(id) {
  const c = id ? DATA.coupons.find((x) => x.id === id) : null;
  openModal(`<div class="modal-head"><h2>${c ? "Editar cupom" : "Novo cupom"}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveCoupon(event,${c ? c.id : "null"})">
    <div class="frow"><div class="field"><label>CÓDIGO *</label><input id="cp-code" required value="${esc(c?.code || "")}" placeholder="VAULT10"></div>
    <div class="field"><label>TIPO</label><select id="cp-type" onchange="document.getElementById('cp-value-lbl').textContent=this.value==='percent'?'VALOR (% OFF)':'VALOR (${CUR})'">
      <option value="percent" ${c?.discount_type === "percent" ? "selected" : ""}>Percentual %</option>
      <option value="fixed" ${c?.discount_type === "fixed" ? "selected" : ""}>Valor fixo</option></select></div></div>
    <div class="frow"><div class="field"><label id="cp-value-lbl">VALOR</label><input id="cp-value" required inputmode="decimal" value="${c ? (c.discount_type === "percent" ? c.value : toReais(c.value)) : ""}"></div>
    <div class="field"><label>COMPRA MÍNIMA (${CUR})</label><input id="cp-min" inputmode="decimal" value="${c ? toReais(c.min_cents) : "0.00"}"></div></div>
    <div class="frow"><div class="field"><label>USOS MÁXIMOS (0 = ilimitado)</label><input id="cp-max" type="number" min="0" value="${c?.max_uses ?? 0}"></div>
    <div class="field"><label>VALIDADE (aaaa-mm-dd, vazio = sem prazo)</label><input id="cp-exp" value="${esc(c?.expires_at || "")}" placeholder="2026-12-31"></div></div>
    <label style="font-weight:700;font-size:13.5px;display:block;margin-bottom:16px"><input type="checkbox" id="cp-active" ${!c || c.active ? "checked" : ""} style="accent-color:var(--accent)"> Cupom ativo</label>
    <button class="btn primary block" type="submit">Salvar cupom</button></form></div>`);
}
async function saveCoupon(e, id) {
  e.preventDefault();
  const type = $("cp-type").value;
  const body = {
    code: $("cp-code").value.trim().toUpperCase(), discount_type: type,
    value: type === "percent" ? Math.round(parseFloat($("cp-value").value) || 0) : toCents($("cp-value").value),
    min_cents: toCents($("cp-min").value), max_uses: Number($("cp-max").value || 0),
    expires_at: $("cp-exp").value.trim(), active: $("cp-active").checked ? 1 : 0,
  };
  try {
    if (id) await api("/api/admin/coupons/" + id, "PUT", body); else await api("/api/admin/coupons", "POST", body);
    closeModal(); toast("Cupom salvo 🎟️"); LOADERS.coupons();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- usuários ---------------- */
LOADERS.users = async () => {
  const r = await api("/api/admin/users");
  DATA.users = r.users;
  $("view-users").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Usuários (${r.users.length})</h3>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><input class="search-in" id="usr-search" placeholder="Buscar nome/e-mail...">
      <button class="btn primary small" onclick="openUserForm()">+ Novo usuário</button></span></div>
      <div class="tblwrap"><table><thead><tr><th>Usuário</th><th>Tipo</th><th>Pedidos</th><th>Gasto</th><th>Status</th><th>Entrou em</th><th>Ações</th></tr></thead>
      <tbody id="usr-rows"></tbody></table></div></div>`;
  const render = () => {
    const q = ($("usr-search").value || "").toLowerCase();
    const list = DATA.users.filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    $("usr-rows").innerHTML = list.map((u) => `<tr>
      <td><b>${esc(u.name)}</b><br><small style="color:var(--muted2)">${esc(u.email)}</small></td>
      <td>${u.role === "admin" ? `<span class="pill-status st-paid">ADMIN</span>` : "Cliente"}</td>
      <td>${u.orders_count}</td><td>${money(u.spent_cents)}</td>
      <td>${u.banned ? `<span style="color:var(--red);font-weight:800">🚫 Banido</span>` : `<span style="color:var(--green);font-weight:800">Ativo</span>`}</td>
      <td>${esc(u.created_at)}</td>
      <td><div class="acts">
        <button class="mini-btn" onclick="userAction(${u.id},'role')">${u.role === "admin" ? "Virar cliente" : "Virar admin"}</button>
        <button class="mini-btn ${u.banned ? "ok" : "warn"}" onclick="userAction(${u.id},'ban')">${u.banned ? "Desbanir" : "Banir"}</button>
        <button class="mini-btn danger" onclick="askDeleteUser(${u.id})">Apagar</button>
      </div></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum usuário.</td></tr>`;
  };
  $("usr-search").addEventListener("input", render);
  render();
};
async function userAction(uid, action, extra) {
  const u = DATA.users.find((x) => x.id === uid);
  const body = { action, ...(extra || {}) };
  if (action === "role") body.role = u.role === "admin" ? "customer" : "admin";
  if (action === "ban") body.banned = u.banned ? 0 : 1;
  try {
    await api("/api/admin/users/" + uid, "POST", body);
    toast("Usuário atualizado ✅"); LOADERS.users();
  } catch (e) { toast(e.message, true); }
}
function askDeleteUser(uid) {
  const u = DATA.users.find((x) => x.id === uid);
  confirmModal(`Apagar o usuário "${u.name}" (${u.email})? Pedidos dele ficam no histórico sem dono vinculado.`, async () => {
    await api("/api/admin/users/" + uid, "POST", { action: "delete" }); toast("Usuário apagado."); LOADERS.users();
  });
}
function openBalance(uid) {
  const u = DATA.users.find((x) => x.id === uid);
  openModal(`<div class="modal-head"><h2>🪙 Saldo de ${esc(u.name)}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><p style="color:var(--muted);margin-bottom:14px">Saldo atual: <b style="color:#fff">${money(u.balance_cents)}</b></p>
  <form onsubmit="return saveBalance(event,${uid})">
    <div class="frow"><div class="field"><label>OPERAÇÃO</label><select id="bl-op"><option value="add">Adicionar +</option><option value="sub">Remover −</option></select></div>
    <div class="field"><label>VALOR (${CUR})</label><input id="bl-val" required inputmode="decimal" placeholder="10.00"></div></div>
    <button class="btn primary block" type="submit">Aplicar</button></form></div>`);
}
async function saveBalance(e, uid) {
  e.preventDefault();
  const delta = toCents($("bl-val").value) * ($("bl-op").value === "add" ? 1 : -1);
  await userAction(uid, "balance", { delta_cents: delta });
  closeModal();
  return false;
}
function openUserForm() {
  openModal(`<div class="modal-head"><h2>Novo usuário</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveUser(event)">
    <div class="field"><label>NOME *</label><input id="nu-name" required></div>
    <div class="field"><label>E-MAIL *</label><input id="nu-email" type="email" required></div>
    <div class="frow"><div class="field"><label>SENHA * (6+)</label><input id="nu-pass" type="password" required minlength="6"></div>
    <div class="field"><label>TIPO</label><select id="nu-role"><option value="customer">Cliente</option><option value="admin">Administrador</option></select></div></div>
    <button class="btn primary block" type="submit">Criar usuário</button></form></div>`);
}
async function saveUser(e) {
  e.preventDefault();
  try {
    await api("/api/admin/users", "POST", { name: $("nu-name").value, email: $("nu-email").value, password: $("nu-pass").value, role: $("nu-role").value });
    closeModal(); toast("Usuário criado ✅"); LOADERS.users();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- avaliações ---------------- */
LOADERS.reviews = async () => {
  const r = await api("/api/admin/reviews");
  DATA.reviews = r.reviews;
  $("view-reviews").innerHTML = `
    <div class="panel"><h3>Avaliações (${r.reviews.length})</h3>
    <div class="tblwrap"><table><thead><tr><th>Produto</th><th>Autor</th><th>Nota</th><th>Comentário</th><th>Status</th><th>Ações</th></tr></thead>
    <tbody>${r.reviews.map((x) => `<tr><td>${esc(x.product_name || ("#" + x.product_id))}</td><td>${esc(x.author)}</td>
      <td style="color:#facc15">${"★".repeat(x.rating)}${"☆".repeat(5 - x.rating)}</td>
      <td><b>${esc(x.title || "")}</b><br><small style="color:var(--muted)">${esc(x.body || "")}</small></td>
      <td>${x.status === "visible" ? `<span class="pill-status st-delivered">Visível</span>` : `<span class="pill-status st-canceled">Oculta</span>`}</td>
      <td><div class="acts"><button class="mini-btn" onclick="reviewStatus(${x.id},'${x.status === "visible" ? "hidden" : "visible"}')">${x.status === "visible" ? "Ocultar" : "Aprovar"}</button>
      <button class="mini-btn danger" onclick="deleteReview(${x.id})">Apagar</button></div></td></tr>`).join("") || `<tr><td colspan="6" class="empty-small">Nenhuma avaliação.</td></tr>`}</tbody></table></div></div>`;
};
async function reviewStatus(id, status) { await api("/api/admin/reviews/" + id, "POST", { status }); LOADERS.reviews(); }
async function deleteReview(id) {
  confirmModal("Apagar esta avaliação?", async () => { await api("/api/admin/reviews/" + id, "DELETE"); toast("Avaliação apagada."); LOADERS.reviews(); });
}

/* ---------------- banners / faq ---------------- */
LOADERS.banners = async () => {
  const r = await api("/api/admin/banners");
  DATA.banners = r.banners;
  $("view-banners").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Banners (${r.banners.length})</h3><button class="btn primary small" onclick="openBannerForm()">+ Novo banner</button></div>
    <div class="tblwrap"><table><thead><tr><th>Título</th><th>Subtítulo</th><th>Link</th><th>Ordem</th><th>Ativo</th><th>Ações</th></tr></thead>
    <tbody>${r.banners.map((b) => `<tr><td><b>${esc(b.title)}</b></td><td>${esc(b.subtitle)}</td><td class="mono">${esc(b.cta_link)}</td><td>${b.sort}</td><td>${b.active ? "✅" : "⛔"}</td>
      <td><div class="acts"><button class="mini-btn" onclick="openBannerForm(${b.id})">Editar</button><button class="mini-btn danger" onclick="askDeleteBanner(${b.id})">Apagar</button></div></td></tr>`).join("") || `<tr><td colspan="6" class="empty-small">Nenhum banner.</td></tr>`}</tbody></table></div>
    <p class="disc">A loja exibe o primeiro banner ativo logo abaixo do hero.</p></div>`;
};
function askDeleteBanner(id) { confirmModal("Apagar este banner?", async () => { await api("/api/admin/banners/" + id, "DELETE"); LOADERS.banners(); }); }
function openBannerForm(id) {
  const b = id ? DATA.banners.find((x) => x.id === id) : null;
  openModal(`<div class="modal-head"><h2>${b ? "Editar banner" : "Novo banner"}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveBanner(event,${b ? b.id : "null"})">
    <div class="field"><label>TÍTULO</label><input id="bn-title" value="${esc(b?.title || "")}"></div>
    <div class="field"><label>SUBTÍTULO</label><input id="bn-sub" value="${esc(b?.subtitle || "")}"></div>
    <div class="frow"><div class="field"><label>TEXTO DO BOTÃO</label><input id="bn-cta" value="${esc(b?.cta_text || "")}"></div>
    <div class="field"><label>LINK DO BOTÃO</label><input id="bn-link" value="${esc(b?.cta_link || "#produtos")}" placeholder="#produtos ou /algo"></div></div>
    <div class="frow"><div class="field"><label>GRADIENTE</label><input id="bn-grad" value="${esc(b?.gradient || "#7c3aed,#000000")}"></div>
    <div class="field"><label>ORDEM</label><input id="bn-sort" type="number" value="${b?.sort ?? 0}"></div></div>
    <div class="field"><label>URL DA IMAGEM (opcional)</label><input id="bn-image" value="${esc(b?.image_url || "")}"></div>
    <label style="font-weight:700;font-size:13.5px;display:block;margin-bottom:16px"><input type="checkbox" id="bn-active" ${!b || b.active ? "checked" : ""} style="accent-color:var(--accent)"> Banner ativo</label>
    <button class="btn primary block" type="submit">Salvar</button></form></div>`);
}
async function saveBanner(e, id) {
  e.preventDefault();
  const body = { title: $("bn-title").value, subtitle: $("bn-sub").value, cta_text: $("bn-cta").value, cta_link: $("bn-link").value, gradient: $("bn-grad").value, sort: Number($("bn-sort").value || 0), image_url: $("bn-image").value, active: $("bn-active").checked ? 1 : 0 };
  try {
    if (id) await api("/api/admin/banners/" + id, "PUT", body); else await api("/api/admin/banners", "POST", body);
    closeModal(); toast("Banner salvo ✅"); LOADERS.banners();
  } catch (err) { toast(err.message, true); }
  return false;
}

LOADERS.faqs = async () => {
  const r = await api("/api/admin/faqs");
  DATA.faqs = r.faqs;
  $("view-faqs").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Perguntas frequentes (${r.faqs.length})</h3><button class="btn primary small" onclick="openFaqForm()">+ Nova pergunta</button></div>
    ${r.faqs.map((f) => `<div style="border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><b>${esc(f.question)}</b><span>${f.active ? "✅" : "⛔"} <button class="mini-btn" onclick="openFaqForm(${f.id})">Editar</button> <button class="mini-btn danger" onclick="askDeleteFaq(${f.id})">Apagar</button></span></div>
      <p style="color:var(--muted);margin-top:7px;font-size:13.5px;line-height:1.55">${esc(f.answer)}</p></div>`).join("") || `<div class="empty-small">Nenhuma FAQ.</div>`}</div>`;
};
function askDeleteFaq(id) { confirmModal("Apagar esta pergunta?", async () => { await api("/api/admin/faqs/" + id, "DELETE"); LOADERS.faqs(); }); }
function openFaqForm(id) {
  const f = id ? DATA.faqs.find((x) => x.id === id) : null;
  openModal(`<div class="modal-head"><h2>${f ? "Editar FAQ" : "Nova pergunta"}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body"><form onsubmit="return saveFaq(event,${f ? f.id : "null"})">
    <div class="field"><label>PERGUNTA *</label><input id="fq-q" required value="${esc(f?.question || "")}"></div>
    <div class="field"><label>RESPOSTA</label><textarea id="fq-a">${esc(f?.answer || "")}</textarea></div>
    <div class="frow"><div class="field"><label>ORDEM</label><input id="fq-sort" type="number" value="${f?.sort ?? 0}"></div>
    <div class="field"><label>ATIVA?</label><select id="fq-active"><option value="1" ${f?.active !== 0 ? "selected" : ""}>Sim</option><option value="0" ${f?.active === 0 ? "selected" : ""}>Não</option></select></div></div>
    <button class="btn primary block" type="submit">Salvar</button></form></div>`);
}
async function saveFaq(e, id) {
  e.preventDefault();
  const body = { question: $("fq-q").value, answer: $("fq-a").value, sort: Number($("fq-sort").value || 0), active: Number($("fq-active").value) };
  try {
    if (id) await api("/api/admin/faqs/" + id, "PUT", body); else await api("/api/admin/faqs", "POST", body);
    closeModal(); toast("FAQ salva ✅"); LOADERS.faqs();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- fórum (moderação) ---------------- */
LOADERS.forum = async () => {
  const r = await api("/api/admin/topics");
  DATA.topics = r.topics;
  $("view-forum").innerHTML = `
    <div class="panel"><h3>Tópicos do fórum (${r.topics.length})</h3>
    <div class="tblwrap"><table><thead><tr><th>Título</th><th>Autor</th><th>Respostas</th><th>Views</th><th>Fixado</th><th>Travado</th><th>Ações</th></tr></thead>
    <tbody>${r.topics.map((t) => `<tr><td><b>${esc(t.title)}</b><br><small style="color:var(--muted2)">${esc(t.category)} • ${esc(t.created_at)}</small></td>
      <td>${esc(t.author)}</td><td>${t.replies}</td><td>${t.views}</td><td>${t.pinned ? "📌" : "—"}</td><td>${t.locked ? "🔒" : "—"}</td>
      <td><div class="acts">
        <button class="mini-btn" onclick="openAdminTopic(${t.id})">Ler</button>
        <button class="mini-btn" onclick="topicMod(${t.id},'pinned')">${t.pinned ? "Desfixar" : "Fixar"}</button>
        <button class="mini-btn warn" onclick="topicMod(${t.id},'locked')">${t.locked ? "Destravar" : "Travar"}</button>
        <button class="mini-btn danger" onclick="askDeleteTopic(${t.id})">Apagar</button>
      </div></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum tópico.</td></tr>`}</tbody></table></div></div>`;
};
async function topicMod(id, field) {
  const t = DATA.topics.find((x) => x.id === id);
  const body = {}; body[field] = t[field] ? 0 : 1;
  await api("/api/admin/topics/" + id, "PUT", body);
  toast("Tópico atualizado"); LOADERS.forum();
}
function askDeleteTopic(id) {
  confirmModal("Apagar este tópico e todas as respostas?", async () => { await api("/api/admin/topics/" + id, "DELETE"); toast("Tópico apagado."); LOADERS.forum(); });
}
async function openAdminTopic(id) {
  try {
    const r = await api("/api/forum/topic/" + id);
    const t = r.topic;
    openModal(`<div class="modal-head"><h2 style="font-size:16px">${esc(t.title)}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <p style="color:var(--muted);line-height:1.65;white-space:pre-wrap">${esc(t.body || "")}</p>
      <h3 style="margin:18px 0 8px">Respostas (${r.replies.length})</h3>
      ${(r.replies || []).map((x) => `<div class="reply" style="background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:8px">
        <b style="font-size:13px">${esc(x.author)}</b> <span style="color:var(--muted2);font-size:12px">${esc(x.created_at)}</span>
        <p style="color:var(--muted);margin-top:5px;line-height:1.55">${esc(x.body)}</p>
        <button class="mini-btn danger" style="margin-top:8px" onclick="deleteReply(${x.id},${t.id})">Apagar resposta</button></div>`).join("") || `<p style="color:var(--muted)">Sem respostas.</p>`}
    </div>`);
  } catch (e) { toast(e.message, true); }
}
async function deleteReply(rid, tid) {
  confirmModal("Apagar esta resposta?", async () => {
    await api("/api/admin/replies/" + rid, "DELETE");
    toast("Resposta apagada."); openAdminTopic(tid); LOADERS.forum();
  });
}

/* ---------------- tickets ---------------- */
LOADERS.tickets = async () => {
  const r = await api("/api/admin/tickets");
  DATA.tickets = r.tickets;
  const stTxt = { open: "Aberto", answered: "Respondido", closed: "Fechado" };
  $("view-tickets").innerHTML = `
    <div class="panel"><div class="panel-head"><h3>Tickets de suporte (${r.tickets.length})</h3>
      <select class="search-in" id="tk-filter" onchange="renderTicketRows()"><option value="">Todos</option><option value="open">Abertos</option><option value="answered">Respondidos</option><option value="closed">Fechados</option></select></div>
      <div class="tblwrap"><table><thead><tr><th>Assunto</th><th>Cliente</th><th>Quando</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody id="tk-rows"></tbody></table></div></div>`;
  window.renderTicketRows = () => {
    const f = $("tk-filter").value;
    const list = DATA.tickets.filter((t) => !f || t.status === f);
    $("tk-rows").innerHTML = list.map((t) => `<tr${t.status === "open" ? ' style="background:rgba(245,158,11,.05)"' : ""}>
      <td><b>${esc(t.subject)}</b></td><td>${esc(t.name)}<br><small style="color:var(--muted2)">${esc(t.email)}</small></td><td>${esc(t.created_at)}</td>
      <td><span class="pill-status ${t.status === "open" ? "st-pending" : t.status === "answered" ? "st-paid" : "st-canceled"}">${stTxt[t.status] || t.status}</span></td>
      <td><div class="acts"><button class="mini-btn" onclick="openTicket(${t.id})">Responder</button>
      <button class="mini-btn danger" onclick="askDeleteTicket(${t.id})">Apagar</button></div></td></tr>`).join("") || `<tr><td colspan="5" class="empty-small">Nenhum ticket.</td></tr>`;
  };
  renderTicketRows();
};
function openTicket(id) {
  const t = DATA.tickets.find((x) => x.id === id);
  openModal(`<div class="modal-head"><h2 style="font-size:16px">🎫 ${esc(t.subject)}</h2><button class="xbtn" onclick="closeModal()">✕</button></div>
  <div class="modal-body">
    <p style="color:var(--muted2);font-size:12.5px">${esc(t.name)} • ${esc(t.email)} • ${esc(t.created_at)}</p>
    <p style="line-height:1.65;margin:12px 0;white-space:pre-wrap">${esc(t.body)}</p>
    ${t.admin_reply ? `<div style="background:var(--accent-soft);border:1px solid var(--line2);border-radius:12px;padding:13px;margin-bottom:14px"><b style="font-size:12.5px">Resposta atual:</b><p style="color:var(--muted);margin-top:5px;line-height:1.55">${esc(t.admin_reply)}</p></div>` : ""}
    <form onsubmit="return saveTicketReply(event,${t.id})">
      <div class="field"><label>SUA RESPOSTA</label><textarea id="tk-reply" required placeholder="Escreva a resposta ao cliente..."></textarea></div>
      <div class="field"><label>STATUS</label><select id="tk-status"><option value="answered">Respondido</option><option value="open">Reabrir/Aberto</option><option value="closed">Fechar ticket</option></select></div>
      <button class="btn primary block" type="submit">Enviar resposta</button>
    </form>
  </div>`);
}
async function saveTicketReply(e, id) {
  e.preventDefault();
  try {
    await api("/api/admin/tickets/" + id, "POST", { status: $("tk-status").value, admin_reply: $("tk-reply").value });
    closeModal(); toast("Resposta enviada 🎫"); LOADERS.tickets();
  } catch (err) { toast(err.message, true); }
  return false;
}
function askDeleteTicket(id) { confirmModal("Apagar este ticket?", async () => { await api("/api/admin/tickets/" + id, "DELETE"); LOADERS.tickets(); }); }

/* ---------------- newsletter / broadcast ---------------- */
LOADERS.newsletter = async () => {
  const r = await api("/api/admin/newsletter");
  DATA.subscribers = r.subscribers;
  $("view-newsletter").innerHTML = `
    <div class="panel"><h3>📢 Broadcast para clientes</h3>
      <form onsubmit="return sendBroadcast(event)">
        <div class="field"><label>TÍTULO</label><input id="bc-title" value="Novidade na loja"></div>
        <div class="field"><label>MENSAGEM</label><textarea id="bc-body" required placeholder="Ex.: cupom novo, promoção relâmpago..."></textarea></div>
        <button class="btn primary" type="submit">Enviar para todos os usuários</button>
        <span style="color:var(--muted2);font-size:12.5px;margin-left:8px">Aparece no sino de notificações da loja.</span>
      </form></div>
    <div class="panel"><div class="panel-head"><h3>Assinantes (${r.subscribers.length})</h3>
      <a class="mini-btn" href="/api/admin/export/newsletter.csv" onclick="return exportCsv(event,'newsletter.csv')">⬇ Exportar CSV</a></div>
      <div class="tblwrap"><table><thead><tr><th>E-mail</th><th>Desde</th><th>Status</th><th></th></tr></thead>
      <tbody>${r.subscribers.map((s) => `<tr><td>${esc(s.email)}</td><td>${esc(s.created_at)}</td><td>${s.active ? "✅ Ativo" : "⛔"}</td>
        <td><button class="mini-btn danger" onclick="askDeleteSub(${s.id})">Remover</button></td></tr>`).join("") || `<tr><td colspan="4" class="empty-small">Nenhum assinante.</td></tr>`}</tbody></table></div></div>`;
};
async function sendBroadcast(e) {
  e.preventDefault();
  try {
    const r = await api("/api/admin/broadcast", "POST", { title: $("bc-title").value, body: $("bc-body").value });
    toast(`Broadcast enviado para ${r.sent} usuário(s) 📢`); e.target.reset();
  } catch (err) { toast(err.message, true); }
  return false;
}
function askDeleteSub(id) { confirmModal("Remover este assinante?", async () => { await api("/api/admin/newsletter/" + id, "DELETE"); LOADERS.newsletter(); }); }
async function exportCsv(ev, kind) {
  ev.preventDefault();
  try {
    const res = await fetch("/api/admin/export/" + kind, { credentials: "same-origin" });
    if (!res.ok) throw new Error("Falha ao exportar");
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = kind.replace(".csv", "") + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  } catch (e) { toast(e.message, true); }
}

/* ---------------- relatórios ---------------- */
LOADERS.reports = async () => {
  const [dash, prods, ordersR] = await Promise.all([
    api("/api/admin/dashboard"),
    api("/api/admin/products"),
    api("/api/admin/orders"),
  ]);
  const catRevenue = {};
  const prodCat = {};
  prods.products.forEach((p) => { prodCat[p.id] = p.category_id; });
  const catName = (id) => { const c = (DATA.categories.find((x) => x.id === Number(id)) || {}); return c.name || ("Categoria #" + id); };
  if (!DATA.categories.length) { try { DATA.categories = (await api("/api/admin/categories")).categories; } catch (_) {} }
  for (const o of ordersR.orders) {
    if (!["paid", "delivered"].includes(o.status)) continue;
    for (const it of o.items) {
      const cid = prodCat[it.product_id] || 0;
      catRevenue[cid] = (catRevenue[cid] || 0) + it.price_cents * it.qty;
    }
  }
  $("view-reports").innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="lbl">Receita total</div><div class="val">${money(dash.revenue_total_cents)}</div><div class="sub2">pedidos pagos/entregues/refundados</div></div>
      <div class="kpi"><div class="lbl">Este mês</div><div class="val">${money(dash.revenue_month_cents)}</div><div class="sub2">hoje: ${money(dash.revenue_today_cents)}</div></div>
      <div class="kpi"><div class="lbl">Ticket médio</div><div class="val">${dash.orders_total ? money(Math.round(dash.revenue_total_cents / Math.max(1, dash.orders_total))) : money(0)}</div><div class="sub2">por pedido</div></div>
    </div>
    <div class="grid2">
      <div class="panel"><h3>🏆 Top produtos (receita)</h3>
        ${dash.top_products?.length ? dash.top_products.map((p, i) => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><span>${i + 1}. ${esc(p.produto || "—")}</span><span><b>${p.qtd}x</b> • ${money(p.receita)}</span></div>`).join("") : `<p style="color:var(--muted)">Sem vendas ainda.</p>`}</div>
      <div class="panel"><h3>Receita por categoria</h3>
        ${Object.keys(catRevenue).length ? Object.entries(catRevenue).sort((a, b) => b[1] - a[1]).map(([cid, v]) => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><span>${esc(catName(cid))}</span><b>${money(v)}</b></div>`).join("") : `<p style="color:var(--muted)">Sem vendas ainda.</p>`}
        <h3 style="margin-top:20px">Pedidos por status</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${Object.entries(dash.status_counts || {}).map(([s, n]) => `${statusPill(s)} <b style="margin-right:8px">${n}</b>`).join("") || "—"}</div>
      </div>
    </div>
    <div class="panel"><h3>Exportar dados (CSV)</h3>
      <div style="display:flex;gap:9px;flex-wrap:wrap">
        <button class="btn small" onclick="exportCsv(event,'orders.csv')">⬇ Pedidos</button>
        <button class="btn small" onclick="exportCsv(event,'products.csv')">⬇ Produtos</button>
        <button class="btn small" onclick="exportCsv(event,'customers.csv')">⬇ Clientes</button>
      </div>
      <p class="disc">Abra no Excel/Sheets. Valores monetários exportados em reais (ex.: 49.90).</p>
    </div>`;
};

/* ---------------- configurações ---------------- */
LOADERS.settings = async () => {
  const r = await api("/api/admin/settings");
  const s = r.settings;
  const tgl = (key, label, desc) => `
    <div class="switch-row"><div><b style="font-size:14px">${label}</b><div class="desc">${desc}</div></div>
    <input type="checkbox" class="tgl" data-set="${key}" ${String(s[key]) === "1" ? "checked" : ""}></div>`;
  const txt = (key, label, type = "text") => `<div class="field"><label>${label}</label><input type="${type}" data-set="${key}" value="${esc(s[key] || "")}"></div>`;
  const area = (key, label) => `<div class="field"><label>${label}</label><textarea data-set="${key}">${esc(s[key] || "")}</textarea></div>`;
  $("view-settings").innerHTML = `
    <form onsubmit="return saveSettings(event)">
    <div class="grid2" style="align-items:start">
      <div>
        <div class="panel"><h3>🏪 Identidade da loja</h3>
          ${txt("store_name", "NOME DA LOJA")}${txt("tagline", "SLOGAN CURTO")}
          ${area("hero_title", "TÍTULO PRINCIPAL (HERO)")}
          ${area("hero_sub", "SUBTÍTULO DO HERO")}
          <div class="frow"><div class="field"><label>SÍMBOLO DA MOEDA</label>
            <select data-set="currency_symbol">${["R$", "US$", "€"].map((c) => `<option ${s.currency_symbol === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="field"><label>COR DESTAQUE (tema)</label>
            <select data-set="accent_color">${Object.entries({ violet: "Roxo", emerald: "Esmeralda", amber: "Âmbar", crimson: "Vermelho", cyan: "Ciano" }).map(([v, l]) => `<option value="${v}" ${s.accent_color === v ? "selected" : ""}>${l}</option>`).join("")}</select></div></div>
          ${area("footer_text", "TEXTO DO RODAPÉ")}
        </div>
        <div class="panel"><h3>📢 Faixa de anúncios</h3>
          ${txt("announcement_text", "TEXTO DA FAIXA SUPERIOR")}
          ${tgl("announcement_on", "Mostrar faixa de anúncios", "Barra colorida no topo da loja")}
        </div>
        <div class="panel"><h3>🔍 SEO</h3>
          ${txt("seo_title", "TÍTULO (aba do navegador)")}${area("seo_desc", "DESCRIÇÃO (Google)")}
        </div>
      </div>
      <div>
        <div class="panel"><h3>🔌 Funcionamento</h3>
          ${tgl("store_open", "Loja aberta para compras", "Desligado bloqueia o checkout")}
          ${tgl("maintenance_on", "🔧 Modo manutenção", "Visitantes veem a tela de manutenção (admin continua entrando)")}
          ${tgl("registrations_open", "Cadastros abertos", "Permite criar novas contas de cliente")}
          ${tgl("coupons_enabled", "Cupons ativos", "Cupons funcionam no checkout")}
          ${tgl("reviews_enabled", "Avaliações ativas", "Clientes podem avaliar produtos")}
          ${tgl("forum_enabled", "Fórum ativo", "Comunidade visível na loja")}
        </div>
        <div class="panel"><h3>💠 Pagamento — Pix manual (único método)</h3>
          <p style="color:var(--muted);font-size:13.5px;line-height:1.6;margin-bottom:14px">O cliente vê a chave, paga no banco dele e clica em <b style="color:#fff">“Já fiz o Pix”</b>. O pedido fica <b style="color:#fff">pendente</b> até você clicar em <b style="color:#fff">Confirmar Pix</b> em Pedidos — só então o produto (download + key) é liberado.</p>
          ${txt("pix_key", "CHAVE PIX DA LOJA (exibida ao cliente)")}
          <h3 style="margin:18px 0 12px;font-size:15px">🚚 Frete (simulado por UF/peso)</h3>
          <div class="frow">
            <div class="field"><label>UF DE ORIGEM (sua loja)</label><input data-set="store_uf" maxlength="2" value="${esc(s.store_uf || "SP")}" style="text-transform:uppercase"></div>
            <div class="field"><label>FRETE GRÁTIS ACIMA DE (${esc(s.currency_symbol || "R$")})</label><input data-set="ship_free_above_cents" data-money="1" value="${toReais(s.ship_free_above_cents || 29900)}"></div>
          </div>
          <div class="frow">
            <div class="field"><label>BASE PAC (${esc(s.currency_symbol || "R$")})</label><input data-set="ship_pac_base_cents" data-money="1" value="${toReais(s.ship_pac_base_cents || 1490)}"></div>
            <div class="field"><label>BASE SEDEX (${esc(s.currency_symbol || "R$")})</label><input data-set="ship_sedex_base_cents" data-money="1" value="${toReais(s.ship_sedex_base_cents || 2490)}"></div>
          </div>
          <div class="field"><label>BASE TRANSPORTADORA (${esc(s.currency_symbol || "R$")})</label><input data-set="ship_truck_base_cents" data-money="1" value="${toReais(s.ship_truck_base_cents || 1990)}"></div>
          <p class="disc">Preço final = (base + peso×kg) × fator de distância por UF. PAC grátis acima do valor definido (sem o valor do frete, só subtotal de peças).</p>
          <div class="field"><label>PEDIDO MÍNIMO (${esc(s.currency_symbol || "R$")})</label><input data-set="min_checkout_cents" data-money="1" value="${toReais(s.min_checkout_cents || 0)}"></div>
          <div class="field"><label>ALERTA DE ESTOQUE BAIXO (unidades)</label><input type="number" data-set="low_stock_threshold" value="${esc(s.low_stock_threshold || 3)}"></div>
        </div>
        <div class="panel"><h3>☎️ Contato e páginas</h3>
          ${txt("support_email", "E-MAIL DE SUPORTE")}${txt("support_whatsapp", "WHATSAPP DE SUPORTE")}
          ${area("about_text", "TEXTO: SOBRE NÓS")}
          ${area("terms_text", "TEXTO: TERMOS E GARANTIA")}
        </div>
      </div>
    </div>
    <button class="btn primary" type="submit" style="min-width:220px">💾 Salvar todas as configurações</button>
    </form>`;
};
async function saveSettings(e) {
  e.preventDefault();
  const body = {};
  document.querySelectorAll("#view-settings [data-set]").forEach((el) => {
    const key = el.dataset.set;
    if (el.type === "checkbox") body[key] = el.checked ? "1" : "0";
    else if (el.dataset.money) body[key] = String(toCents(el.value));
    else body[key] = el.value;
  });
  try {
    await api("/api/admin/settings", "POST", body);
    CUR = body.currency_symbol || CUR;
    document.documentElement.dataset.accent = body.accent_color || "violet";
    toast("Configurações salvas ✅ (a loja reflete na próxima abertura)");
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- minha conta ---------------- */
LOADERS.account = async () => {
  $("view-account").innerHTML = `
    <div class="grid2" style="align-items:start">
      <div class="panel"><h3>👤 Dados do admin</h3>
        <p style="color:var(--muted);line-height:1.7">Nome: <b style="color:#fff">${esc(ME.name)}</b><br>E-mail: <b style="color:#fff">${esc(ME.email)}</b><br>Tipo: <span class="pill-status st-paid">ADMINISTRADOR</span></p>
        <div style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap">
          <button class="btn small" onclick="showSection('users')">Gerenciar usuários/admins</button>
          <button class="btn small ghost" onclick="location.href='/'" >Ir para a loja</button>
        </div></div>
      <div class="panel"><h3>🔑 Trocar senha</h3>
        <p style="color:var(--muted);font-size:13px;margin-bottom:14px">Use uma senha forte e diferente da padrão (admin123).</p>
        <form onsubmit="return changePass(event)">
          <div class="field"><label>SENHA ATUAL</label><input id="pw-cur" type="password" required></div>
          <div class="field"><label>NOVA SENHA (6+)</label><input id="pw-new" type="password" required minlength="6"></div>
          <button class="btn primary block" type="submit">Alterar senha</button>
        </form></div>
    </div>`;
};
async function changePass(e) {
  e.preventDefault();
  try {
    await api("/api/auth/change-password", "POST", { current: $("pw-cur").value, new_password: $("pw-new").value });
    $("warn-slot").innerHTML = "";
    toast("Senha alterada com sucesso 🔐");
    e.target.reset();
  } catch (err) { toast(err.message, true); }
  return false;
}

/* ---------------- auditoria ---------------- */
LOADERS.audit = async () => {
  const r = await api("/api/admin/audit");
  $("view-audit").innerHTML = `
    <div class="panel"><h3>Registro de ações do administrador</h3>
    <div class="tblwrap"><table><thead><tr><th>Quando</th><th>Admin</th><th>Ação</th><th>Detalhes</th></tr></thead>
    <tbody>${r.audit.map((a) => `<tr><td>${esc(a.created_at)}</td><td>#${a.admin_id}</td><td class="mono">${esc(a.action)}</td><td>${esc(a.details)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty-small">Nenhum registro ainda.</td></tr>`}</tbody></table></div></div>`;
};

/* ---------------- sistema / backup ---------------- */
LOADERS.system = async () => {
  const s = await api("/api/admin/system");
  const kb = Math.round((s.db_size_bytes || 0) / 1024 * 10) / 10;
  const up = Math.floor(s.uptime_seconds / 60);
  $("view-system").innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="lbl">Servidor</div><div class="val" style="font-size:19px">${esc(s.host)}:${esc(s.port)}</div><div class="sub2">Python ${esc(s.python)} • no ar há ${up} min</div></div>
      <div class="kpi"><div class="lbl">Banco SQLite</div><div class="val" style="font-size:19px">${kb} KB</div><div class="sub2 mono" style="word-break:break-all">${esc(s.db_path)}</div></div>
      <div class="kpi"><div class="lbl">Loja</div><div class="val" style="font-size:19px">${esc(s.store_name)}</div><div class="sub2">database.db + server.py</div></div>
    </div>
    <div class="grid2" style="align-items:start">
      <div class="panel"><h3>🗄️ Backup do banco</h3>
        <p style="color:var(--muted);font-size:13.5px;line-height:1.6;margin-bottom:14px">Baixe uma cópia completa (produtos, pedidos, usuários, códigos) ou restaure um backup anterior. Restaurar substitui o banco atual — faça backup antes.</p>
        <div style="display:flex;gap:9px;flex-wrap:wrap">
          <a class="btn primary small" href="/api/admin/backup" download="blackvault-backup.db">⬇ Baixar backup (.db)</a>
          <label class="btn small" style="cursor:pointer">⬆ Restaurar backup<input type="file" id="restore-file" accept=".db" style="display:none" onchange="restoreBackup(this)"></label>
        </div>
        <p class="disc">O download usa a API de backup do SQLite (cópia consistente mesmo com a loja no ar).</p>
      </div>
      <div class="panel"><h3>🛠️ Ferramentas</h3>
        <div style="display:flex;gap:9px;flex-wrap:wrap">
          <button class="btn small" onclick="exportCsv(event,'orders.csv')">⬇ Pedidos CSV</button>
          <button class="btn small" onclick="exportCsv(event,'products.csv')">⬇ Produtos CSV</button>
          <button class="btn small" onclick="exportCsv(event,'customers.csv')">⬇ Clientes CSV</button>
          <button class="btn small" onclick="seedDemo()"> popular dados demo</button>
        </div>
        <p class="disc">Único arquivo de dados: <span class="mono">database.db</span> nesta pasta. Apagar ele recria a loja do zero (admin/admin123 padrão).</p>
      </div>
    </div>`;
};
async function restoreBackup(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  confirmModal("Restaurar este backup? O banco atual será substituído e todos serão deslogados.", async () => {
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch("/api/admin/backup/restore", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: buf });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Falha ao restaurar");
      toast("Backup restaurado. Faça login novamente.");
      setTimeout(() => location.reload(), 900);
    } catch (e) { toast(e.message, true); }
  });
  input.value = "";
}
async function seedDemo() {
  try { await api("/api/admin/seed-demo", "POST", {}); toast("Dados demo verificados ✅"); } catch (e) { toast(e.message, true); }
}

/* ---------------- segurança & logs ---------------- */
const SEC_TYPE_LABELS = {
  failed_login: "🔐 Login falho",
  bruteforce_block: "💥 Força bruta (limite)",
  auto_block_bruteforce: "🤖 Bloqueio automático",
  auto_block_scanner: "🤖 Bloqueio scanner",
  sqli_attempt: "💉 SQL Injection",
  xss_attempt: "🧨 XSS",
  path_traversal: "🧭 Path Traversal",
  scanner_probe: "📡 Scanner/Probe",
  rate_limit: "🚦 Rate limit",
  blocked_attempt: "⛔ Acesso bloqueado",
  suspicious_method: "❓ Método incomum",
  admin_block: "🛡️ IP bloqueado (admin)",
  mass_assignment: "🧩 Mass Assignment",
  parameter_tampering: "🎛️ Parameter Tampering",
  malicious_file_upload: "📎 Upload Malicioso",
  web_shell_upload: "🐚 Web Shell Upload",
  imagetragick_attempt: "🖼️ ImageTragick",
  insecure_deserialization: "📦 Desserialização Insegura",
  race_condition: "🏁 Race Condition",
  memory_exhaustion: "🧠 Memory Exhaustion",
  cache_poisoning: "☠️ Cache Poisoning",
  web_cache_deception: "🎭 Web Cache Deception",
  subdomain_takeover: "🌐 Subdomain Takeover",
  click_fraud: "👆 Click Fraud",
  web_scraping_abuse: "🕷️ Scraping Abuse",
  bot_attack: "🤖 Bot Attack",
  malware_injection: "🦠 Malware Injection",
  supply_chain_tamper: "📦 Supply Chain (arquivo alterado)",
  auto_block_scraping: "🤖 Bloqueio anti-scraping",
  auto_block_tampering: "🤖 Bloqueio anti-tampering",
  zero_day_probe: "🆕 Anomalia/Zero-Day",
};
const SEC_COVERAGE = [
  ["Mass Assignment", "st-delivered", "Bloqueio/log", "Campos privilegiados (role, saldo, total…) são ignorados; preço/total recalculados no servidor"],
  ["Parameter Tampering", "st-delivered", "Bloqueio/log", "Parâmetros sensíveis na URL ignorados; pedido de outro usuário retorna 404"],
  ["File Upload Vulnerability", "st-delivered", "Bloqueio 415", "A loja não aceita upload multipart em nenhuma rota comum"],
  ["Malicious File Upload", "st-delivered", "Bloqueio 415", "Uploads inesperados rejeitados e registrados"],
  ["Web Shell Upload", "st-delivered", "Bloqueio 415", "Extensões .php/.exe/.sh/.jsp… rejeitadas; nenhum endpoint executa arquivo enviado"],
  ["Malware Injection", "st-delivered", "Bloqueio 400", "MZ/ELF e payloads (<?php, shell_exec, powershell…) rejeitados"],
  ["ImageTragick Attack", "st-delivered", "Bloqueio 415", "Sem ImageMagick no servidor; SVG/XML com entidade (XXE) rejeitado; imagem só por URL http(s)"],
  ["Insecure Deserialization", "st-delivered", "Bloqueio 400", "Só JSON é aceito; marcadores pickle/Java/PHP rejeitados"],
  ["Race Condition", "st-delivered", "Mitigado no código", "Claim atômico de keys/estoque/cupom (UPDATE condicional) + detector de rajadas"],
  ["TOCTOU", "st-delivered", "Mitigado no código", "Mesmo claim atômico acima — checar e usar acontece numa única operação"],
  ["Memory Exhaustion", "st-delivered", "Bloqueio 413", "Teto de 2MB por requisição (64MB só no restore), corpo drenado sem guardar"],
  ["Cache Poisoning", "st-paid", "Headers + log", "Cache-Control: no-store em tudo; headers de proxy spoofados logados"],
  ["Web Cache Deception", "st-paid", "Headers + log", "API sempre no-store; sufixo .css/.js em rota de API logado"],
  ["Web Cache Poisoning", "st-paid", "Headers + log", "Idem cache poisoning (X-Forwarded-Host/URL) + CSP/nosniff"],
  ["Click Fraud", "st-paid", "Detecção + processo", "Rajadas de POST logadas; entrega de Pix só após admin confirmar (fraude não recebe)"],
  ["Web Scraping Abuse", "st-delivered", "Rate-limit/bloqueio", "Contador por IP com bloqueio automático configurável"],
  ["Bot Attack", "st-paid", "Detecção", "User-Agent de bot/scraper logado + limites de requisição"],
  ["Supply Chain Attack", "st-delivered", "Verificação", "Zero dependências (só stdlib) + baseline SHA-256 com alerta de adulteração"],
  ["Subdomain Takeover", "st-pending", "Monitoramento", "Host inesperado logado; exige conferência de CNAMEs órfãos no provedor DNS"],
  ["Man-in-the-Middle (MITM)", "st-pending", "Headers + guia", "HSTS/CSP ativos; em produção pública use HTTPS com certificado (proxy reverso)"],
  ["Zero-Day Exploitation", "st-paid", "Anomalia + log", "URL gigante/null-byte/rajadas logados; correção é atualizar o server.py e bloquear o IP"],
];
function sevPill(sev) {
  const map = { info: "Info", warn: "Alerta", high: "Alto", critical: "Crítico" };
  return `<span class="sev sev-${esc(sev || "info")}">${map[sev] || esc(sev || "")}</span>`;
}
function accessStatusPill(st) {
  const cls = st >= 500 ? "st5" : st >= 400 ? "st4" : st >= 300 ? "st-redir" : "st-ok2";
  return `<span class="sev ${cls}">${st || "—"}</span>`;
}

LOADERS.security = async () => {
  const qsEv = new URLSearchParams({ hours: secHours });
  if (secEvType) qsEv.set("type", secEvType);
  if (secEvQ) qsEv.set("q", secEvQ);
  const qsAc = new URLSearchParams({ hours: secHours });
  if (secAccCls) qsAc.set("cls", secAccCls);
  if (secAccQ) qsAc.set("q", secAccQ);
  const [ov, ev, ac, bl, se, ig] = await Promise.all([
    api(`/api/admin/security/overview?hours=${secHours}`),
    api(`/api/admin/security/events?${qsEv}`),
    api(`/api/admin/security/access?${qsAc}`),
    api("/api/admin/security/blocked"),
    api("/api/admin/security/sessions"),
    api("/api/admin/security/integrity"),
  ]);
  const s = ov.settings || {};
  const blockedSet = new Set((bl.blocked || []).map((b) => b.ip));
  const maxHour = Math.max(1, ...(ov.hourly || []).map((h) => h.count));
  const chk = (v) => String(v) === "1" ? "checked" : "";

  $("view-security").innerHTML = `
    <div class="warnbar" style="background:#0d1526;border-color:#1e3a5f;color:#bfdbfe">
      🛡️ Tudo que acontece no site fica registrado aqui: acessos, logins falhos, tentativas de invasão (SQLi, XSS, scanners, força bruta) e ações do admin.
      Sessão de admin logada <b>nunca é bloqueada pelo próprio IP</b> — você não se tranca pra fora. Bloqueie IPs suspeitos direto na linha do evento.
    </div>
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:16px;align-items:center">
      <div style="display:flex;gap:7px;flex-wrap:wrap">
        ${[[24, "Últimas 24h"], [168, "7 dias"], [720, "30 dias"]].map(([h, l]) => `<button class="mini-btn ${secHours === h ? "ok" : ""}" onclick="secHours=${h};LOADERS.security()">${l}</button>`).join("")}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn small" onclick="exportCsv(event,'security-events.csv')">⬇ Eventos CSV</button>
        <button class="btn small" onclick="exportCsv(event,'security-access.csv')">⬇ Acessos CSV</button>
        <button class="btn small danger" onclick="purgeLogs()">🧹 Limpar logs > 30 dias</button>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="lbl">Requisições</div><div class="val">${ov.total_requests || 0}</div><div class="sub2">no período • ${ov.error_requests || 0} com erro</div></div>
      <div class="kpi"><div class="lbl">IPs únicos</div><div class="val">${ov.unique_ips || 0}</div><div class="sub2">visitando o site</div></div>
      <div class="kpi"><div class="lbl">Tentativas bloqueadas</div><div class="val">${ov.blocked_attempts || 0}</div><div class="sub2">IPs na lista: ${(bl.blocked || []).length}</div></div>
      <div class="kpi"><div class="lbl">Logins falhos</div><div class="val">${ov.failed_logins || 0}</div><div class="sub2">possível força bruta</div></div>
      <div class="kpi"><div class="lbl">Eventos críticos</div><div class="val" style="color:${(ov.critical_events || 0) > 0 ? "var(--red)" : ""}">${ov.critical_events || 0}</div><div class="sub2">SQLi, scanners, bloqueios</div></div>
    </div>

    <div class="grid2" style="align-items:start">
      <div class="panel"><h3>📈 Requisições por hora (24h)</h3>
        <div class="chart">${(ov.hourly || []).map((h) => `<div class="bar-col"><div class="bar" style="height:${Math.max(3, Math.round(h.count / maxHour * 120))}px" title="${esc(h.label)} — ${h.count} req"></div><div class="bl">${esc(h.label.slice(0, 2))}h</div></div>`).join("")}</div>
        <h3 style="margin-top:20px">🌐 IPs mais ativos</h3>
        ${(ov.top_ips || []).map((t) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px">
          <span class="mono">${esc(t.ip)}</span>
          <span>${t.c} req <small style="color:var(--muted2)">(${t.erros || 0} erros • ${esc((t.last || "").slice(5, 16))})</small>
          ${blockedSet.has(t.ip) ? `<span class="sev sev-critical">BLOQUEADO</span>` : `<button class="mini-btn danger" onclick="blockIp('${esc(t.ip)}','Bloqueado pelo admin na tela de segurança')">Bloquear</button>`}</span></div>`).join("") || `<p style="color:var(--muted)">Sem acessos no período.</p>`}
        <h3 style="margin-top:20px">🧾 Ações recentes do admin</h3>
        ${(ov.audit_recent || []).map((a) => `<div style="padding:7px 0;border-bottom:1px solid var(--line);font-size:12.5px"><span class="mono">${esc(a.action)}</span> <span style="color:var(--muted2)">${esc(a.details)}</span><br><small style="color:var(--muted2)">${esc(a.created_at)}</small></div>`).join("") || `<p style="color:var(--muted)">Nenhuma ação ainda.</p>`}
      </div>

      <div>
        <div class="panel"><h3>🛡️ Mitigações automáticas</h3>
          <form onsubmit="return saveSecSettings(event)">
            <div class="switch-row"><div><b style="font-size:14px">Limite de requisições (rate-limit)</b><div class="desc">Máx. de chamadas de API por IP por minuto → HTTP 429</div></div>
              <span style="display:flex;gap:8px;align-items:center"><input type="number" id="sec-rate-min" min="10" max="10000" value="${esc(s.sec_rate_per_min || 120)}" style="width:84px;background:#050506;border:1px solid var(--line);border-radius:9px;color:#fff;padding:8px"><input type="checkbox" class="tgl" id="sec-rate-enabled" ${chk(s.sec_rate_enabled)}></span></div>
            <div class="switch-row"><div><b style="font-size:14px">Bloquear força bruta</b><div class="desc">Bloqueia o IP após</div></div>
              <span style="display:flex;gap:6px;align-items:center"><input type="number" id="sec-login-max" min="3" max="100" value="${esc(s.sec_login_max_attempts || 5)}" style="width:64px;background:#050506;border:1px solid var(--line);border-radius:9px;color:#fff;padding:8px"><small style="color:var(--muted)">falhas em</small><input type="number" id="sec-login-win" min="1" max="1440" value="${esc(s.sec_login_window_min || 10)}" style="width:64px;background:#050506;border:1px solid var(--line);border-radius:9px;color:#fff;padding:8px"><small style="color:var(--muted)">min</small><input type="checkbox" class="tgl" id="sec-auto-block" ${chk(s.sec_auto_block)}></span></div>
            <div class="switch-row"><div><b style="font-size:14px">Bloquear scanners automaticamente</b><div class="desc">10+ sondas (.env, wp-admin, traversal…) em 1h = bloqueio do IP</div></div>
              <input type="checkbox" class="tgl" id="sec-block-scanners" ${chk(s.sec_block_scanners)}></div>
            <div class="switch-row"><div><b style="font-size:14px">Bloquear scraping/bots</b><div class="desc">80+ leituras de catálogo/min = bloqueio do IP</div></div>
              <input type="checkbox" class="tgl" id="sec-block-scraping" ${chk(s.sec_block_scraping ?? "1")}></div>
            <div class="switch-row"><div><b style="font-size:14px">Bloquear Mass Assignment/Tampering</b><div class="desc">10+ tentativas de adulterar parâmetros em 1h = bloqueio do IP</div></div>
              <input type="checkbox" class="tgl" id="sec-block-massassign" ${chk(s.sec_block_massassign ?? "1")}></div>
            <div class="field" style="margin-top:12px"><label>HOSTS PERMITIDOS (separados por vírgula — outros geram alerta de subdomain)</label>
              <input id="sec-allowed-hosts" value="${esc(s.sec_allowed_hosts || "localhost,127.0.0.1")}" placeholder="localhost,127.0.0.1,seusite.com.br"></div>
            <button class="btn primary small" type="submit" style="margin-top:14px">💾 Salvar mitigações</button>
          </form>
          <div style="border-top:1px solid var(--line);margin-top:18px;padding-top:16px">
            <h3 style="margin-bottom:12px">🚫 Bloquear IP manualmente</h3>
            <form onsubmit="return blockIpForm(event)" style="display:flex;gap:8px;flex-wrap:wrap">
              <input id="bk-ip" required placeholder="Ex.: 187.44.12.9" class="search-in" style="flex:1;min-width:160px">
              <input id="bk-reason" placeholder="Motivo (opcional)" class="search-in" style="flex:1;min-width:160px">
              <button class="btn danger small" type="submit">Bloquear</button>
            </form>
            <h3 style="margin-top:20px;margin-bottom:10px">IPs bloqueados (${(bl.blocked || []).length})</h3>
            ${(bl.blocked || []).map((b) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px">
              <span><span class="mono"><b>${esc(b.ip)}</b></span> <small style="color:var(--muted)">${esc(b.reason)} • desde ${esc(b.created_at)}</small></span>
              <button class="mini-btn ok" onclick="unblockIp('${esc(b.ip)}')">Desbloquear</button></div>`).join("") || `<p style="color:var(--muted)">Nenhum IP bloqueado.</p>`}
          </div>
        </div>

        <div class="panel"><h3>📦 Integridade dos arquivos (Supply Chain)</h3>
          <p style="color:var(--muted);font-size:13px;line-height:1.6">Baseline SHA-256 dos arquivos do site: qualquer alteração fora do esperado (ex.: alguém editando o server.py no disco) vira evento crítico.</p>
          <div style="margin:12px 0">
            ${ig.has_baseline ? `<p style="font-size:13px">${ig.mismatches.length ? `<span style="color:var(--red);font-weight:900">⚠️ ALTERADO: ${esc(ig.mismatches.join(", "))}</span>` : `<span style="color:var(--green);font-weight:800">✅ Nenhuma alteração desde a baseline (${esc(ig.baseline_at)})</span>`}</p>` : `<p style="color:var(--amber);font-size:13px;font-weight:700">Nenhuma baseline ainda — gere uma para detectar adulteração.</p>`}
            ${(ig.files || []).map((f) => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:5px 0;border-bottom:1px solid var(--line)"><span class="mono">${esc(f.name)}</span><span>${!f.has_baseline ? `<small style="color:var(--muted2)">sem registro</small>` : f.ok ? `<span style="color:var(--green)">✅ íntegro</span>` : `<span style="color:var(--red)">⚠️ ALTERADO</span>`}</span></div>`).join("")}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn small" onclick="generateBaseline()">📸 Gerar/atualizar baseline</button>
            <button class="btn small ghost" onclick="LOADERS.security()">🔄 Verificar agora</button>
          </div>
        </div>

        <div class="panel"><h3>🔑 Sessões ativas (${(se.sessions || []).length})</h3>
          <div class="tblwrap" style="max-height:340px;overflow:auto"><table style="min-width:520px"><thead><tr><th>Usuário</th><th>IP</th><th>Desde</th><th>Expira</th><th></th></tr></thead>
          <tbody>${(se.sessions || []).map((x) => `<tr><td>${esc(x.name)}<br><small style="color:var(--muted2)">${esc(x.email)} • ${esc(x.role)}</small></td>
            <td class="mono">${esc(x.ip || "—")}</td><td>${esc(x.created_at)}</td><td>${esc(x.expires_at)}</td>
            <td><button class="mini-btn danger" onclick="revokeSession('${esc(x.token)}')">Encerrar</button></td></tr>`).join("") || `<tr><td colspan="5" class="empty-small">Nenhuma sessão.</td></tr>`}</tbody></table></div>
          <p class="disc">Navegador/dispositivo da sessão aparece no log de acessos (coluna UA abre no título ao passar o mouse).</p>
        </div>
      </div>
    </div>

    <div class="panel"><div class="panel-head"><h3>🚨 Eventos de segurança</h3>
      <span style="display:flex;gap:8px;flex-wrap:wrap">
        <select class="search-in" id="sec-ev-type" onchange="secEvType=this.value;LOADERS.security()">
          <option value="">Todos os tipos</option>
          ${Object.entries(SEC_TYPE_LABELS).map(([v, l]) => `<option value="${v}" ${secEvType === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <input class="search-in" id="sec-ev-q" placeholder="Buscar IP/caminho..." value="${esc(secEvQ)}">
      </span></div>
      <div class="tblwrap"><table><thead><tr><th>Quando</th><th>Severidade</th><th>Tipo</th><th>IP</th><th>Caminho</th><th>Detalhe</th><th></th></tr></thead>
      <tbody id="sec-ev-rows"></tbody></table></div></div>

    <div class="panel"><div class="panel-head"><h3>🌐 Log de acessos (tudo)</h3>
      <span style="display:flex;gap:8px;flex-wrap:wrap">
        <select class="search-in" id="sec-acc-cls" onchange="secAccCls=this.value;LOADERS.security()">
          <option value="">Todos os status</option>
          <option value="2xx" ${secAccCls === "2xx" ? "selected" : ""}>2xx OK</option>
          <option value="4xx" ${secAccCls === "4xx" ? "selected" : ""}>4xx (erros do cliente)</option>
          <option value="5xx" ${secAccCls === "5xx" ? "selected" : ""}>5xx (erros do servidor)</option>
          <option value="erro" ${secAccCls === "erro" ? "selected" : ""}>Todos os erros</option>
        </select>
        <input class="search-in" id="sec-acc-q" placeholder="Buscar IP/caminho..." value="${esc(secAccQ)}">
      </span></div>
      <div class="tblwrap"><table><thead><tr><th>Quando</th><th>IP</th><th>Requisição</th><th>Status</th><th>Usuário</th><th>Tempo</th><th>Aparelho</th></tr></thead>
      <tbody id="sec-acc-rows"></tbody></table></div></div>

    <div class="panel"><div class="panel-head"><h3>🛡️ Cobertura por tipo de ataque</h3><span style="color:var(--muted2);font-size:12.5px">21 vetores pedidos — o que o site faz contra cada um</span></div>
      <div class="tblwrap"><table><thead><tr><th>Ataque</th><th>Cobertura</th><th>Mitigação nesta loja</th></tr></thead>
      <tbody>${SEC_COVERAGE.map(([nome, cls, modo, mit]) => `<tr><td><b>${esc(nome)}</b></td><td><span class="pill-status ${cls}">${esc(modo)}</span></td><td style="color:var(--muted)">${esc(mit)}</td></tr>`).join("")}</tbody></table></div>
    </div>`;

  const renderEv = () => {
    secEvQ = ($("sec-ev-q")?.value || "");
    const list = ev.events || [];
    $("sec-ev-rows").innerHTML = list.map((e) => `<tr>
      <td style="white-space:nowrap">${esc(e.ts)}</td><td>${sevPill(e.severity)}</td>
      <td><b>${esc(SEC_TYPE_LABELS[e.type] || e.type)}</b></td>
      <td class="mono">${esc(e.ip)}${e.user_id ? `<br><small style="color:var(--muted2)">user #${e.user_id}</small>` : ""}</td>
      <td class="mono-sm" title="${esc(e.path)}">${esc((e.path || "").slice(0, 70))}</td>
      <td style="color:var(--muted)">${esc(e.details)}</td>
      <td>${blockedSet.has(e.ip) && e.ip ? `<span class="sev sev-critical">BLOQUEADO</span>` : (e.ip ? `<button class="mini-btn danger" onclick="blockIp('${esc(e.ip)}','Bloqueado pelo admin a partir do evento ${esc(e.type)}')">Bloquear IP</button>` : "")}</td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum evento no filtro.</td></tr>`;
  };
  const renderAc = () => {
    secAccQ = ($("sec-acc-q")?.value || "");
    const list = ac.logs || [];
    $("sec-acc-rows").innerHTML = list.map((l) => `<tr>
      <td style="white-space:nowrap">${esc(l.ts)}</td><td class="mono">${esc(l.ip)}</td>
      <td><b>${esc(l.method)}</b> <span class="mono-sm" title="${esc(l.path)}">${esc((l.path || "").slice(0, 80))}</span></td>
      <td>${accessStatusPill(l.status)}</td><td>${l.user_id ? "#" + l.user_id : "—"}</td><td>${l.duration_ms}ms</td>
      <td><small style="color:var(--muted2)" title="${esc(l.user_agent)}">${esc((l.user_agent || "").slice(0, 42))}</small></td></tr>`).join("") || `<tr><td colspan="7" class="empty-small">Nenhum acesso no filtro.</td></tr>`;
  };
  renderEv(); renderAc();
  $("sec-ev-q").addEventListener("input", () => { clearTimeout(window._secEvT); window._secEvT = setTimeout(() => LOADERS.security(), 500); });
  $("sec-acc-q").addEventListener("input", () => { clearTimeout(window._secAcT); window._secAcT = setTimeout(() => LOADERS.security(), 500); });
};

async function generateBaseline() {
  try {
    const r = await api("/api/admin/security/integrity/generate", "POST", {});
    toast(`Baseline gerada para ${r.files} arquivos 📸`);
    LOADERS.security();
  } catch (e) { toast(e.message, true); }
}
async function saveSecSettings(e) {
  e.preventDefault();
  const body = {
    sec_rate_enabled: $("sec-rate-enabled").checked ? "1" : "0",
    sec_rate_per_min: String(Math.max(10, Math.round(Number($("sec-rate-min").value) || 120))),
    sec_login_max_attempts: String(Math.max(3, Math.round(Number($("sec-login-max").value) || 5))),
    sec_login_window_min: String(Math.max(1, Math.round(Number($("sec-login-win").value) || 10))),
    sec_auto_block: $("sec-auto-block").checked ? "1" : "0",
    sec_block_scanners: $("sec-block-scanners").checked ? "1" : "0",
    sec_block_scraping: $("sec-block-scraping").checked ? "1" : "0",
    sec_block_massassign: $("sec-block-massassign").checked ? "1" : "0",
    sec_allowed_hosts: $("sec-allowed-hosts").value.trim(),
  };
  try {
    await api("/api/admin/settings", "POST", body);
    toast("Mitigações salvas 🛡️");
    LOADERS.security();
  } catch (err) { toast(err.message, true); }
  return false;
}
async function blockIp(ip, reason) {
  try {
    await api("/api/admin/security/block-ip", "POST", { ip, reason: reason || "Bloqueado pelo admin" });
    toast(`IP ${ip} bloqueado 🚫`);
    LOADERS.security();
  } catch (e) { toast(e.message, true); }
}
function blockIpForm(e) {
  e.preventDefault();
  blockIp($("bk-ip").value.trim(), $("bk-reason").value.trim() || "Bloqueado manualmente pelo admin");
  return false;
}
async function unblockIp(ip) {
  try {
    await api("/api/admin/security/unblock-ip", "POST", { ip });
    toast(`IP ${ip} desbloqueado ✅`);
    LOADERS.security();
  } catch (err) { toast(err.message, true); }
}
async function revokeSession(token) {
  confirmModal("Encerrar esta sessão? O usuário precisará logar de novo neste aparelho.", async () => {
    await api("/api/admin/security/revoke-session", "POST", { token });
    toast("Sessão encerrada.");
    LOADERS.security();
  });
}
function purgeLogs() {
  confirmModal("Apagar logs de acesso e eventos com mais de 30 dias? Isso não apaga pedidos nem a auditoria.", async () => {
    const r = await api("/api/admin/security/purge", "POST", { days: 30 });
    toast(`Limpeza feita: ${r.deleted_access} acessos e ${r.deleted_events} eventos apagados.`);
    LOADERS.security();
  });
}


bootAdmin();
