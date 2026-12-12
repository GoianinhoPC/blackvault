#!/usr/bin/env python3
"""
BLACKVAULT — loja de produtos digitais (skins, códigos Steam, gift cards...)
Servidor local em Python puro (somente stdlib) + SQLite3.

Uso:  python3 server.py   ->   http://127.0.0.1:8080   (admin em /admin)
Credenciais iniciais do admin: admin@blackvault.gg / admin123  (TROQUE no painel!)
"""
import csv
import hashlib
import ipaddress
import io
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import unicodedata
from datetime import datetime, timedelta
from http import server
from http.cookies import SimpleCookie
from collections import deque
from urllib.parse import urlparse, unquote

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# Em produção (Railway/Render/VPS) aponte DATABASE_PATH p/ o disco/volume persistente
DB_PATH = os.environ.get("DATABASE_PATH") or os.path.join(BASE_DIR, "database.db")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8080"))
STARTED_AT = time.time()

# ---------------------------------------------------------------- banco
def db():
    # Garante a pasta do banco (volume recém-montado pode vir vazio; caminho novo em PaaS)
    _db_dir = os.path.dirname(os.path.abspath(DB_PATH))
    try:
        os.makedirs(_db_dir, exist_ok=True)
    except Exception:
        pass
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = OFF")
    return conn


def now_iso():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def slugify(text):
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = text.encode("ascii", "ignore").decode("ascii").lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text or "item"


def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", str(password).encode(), bytes.fromhex(salt), 120_000)
    return salt, digest.hex()


SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer',
  balance_cents INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_login TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  ip TEXT DEFAULT '', user_agent TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  icon TEXT DEFAULT '◆', color TEXT DEFAULT '#7c3aed', active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  description TEXT DEFAULT '', price_cents INTEGER NOT NULL DEFAULT 0,
  old_price_cents INTEGER NOT NULL DEFAULT 0, category_id INTEGER DEFAULT 0,
  type TEXT NOT NULL DEFAULT 'other', platform TEXT DEFAULT '', region TEXT DEFAULT 'Global',
  image_url TEXT DEFAULT '', download_url TEXT DEFAULT '', emoji TEXT DEFAULT '◆', gradient TEXT DEFAULT '#7c3aed,#111827',
  badge TEXT DEFAULT '', featured INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  delivery TEXT NOT NULL DEFAULT 'auto_code', manual_stock INTEGER NOT NULL DEFAULT 0,
  sku TEXT DEFAULT '', oem TEXT DEFAULT '', brand TEXT DEFAULT '', condition TEXT DEFAULT 'nova',
  warranty_months INTEGER DEFAULT 3, weight_kg REAL DEFAULT 0, vehicle_type TEXT DEFAULT 'ambos',
  compatibility TEXT DEFAULT '', install_note TEXT DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS product_keys(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available', order_id INTEGER DEFAULT 0, sold_at TEXT DEFAULT '',
  created_at TEXT NOT NULL, UNIQUE(product_id, code));
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL,
  email TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', subtotal_cents INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0, total_cents INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT DEFAULT 'pix', coupon_code TEXT DEFAULT '', coupon_counted INTEGER NOT NULL DEFAULT 0,
  pix_confirmed INTEGER NOT NULL DEFAULT 0,
  balance_used INTEGER NOT NULL DEFAULT 0, delivery_note TEXT DEFAULT '', admin_note TEXT DEFAULT '',
  shipping_cents INTEGER NOT NULL DEFAULT 0, shipping_method TEXT DEFAULT '', shipping_address TEXT DEFAULT '',
  tracking_code TEXT DEFAULT '', pix_at TEXT DEFAULT '', paid_at TEXT DEFAULT '',
  shipped_at TEXT DEFAULT '', delivered_at TEXT DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, product_id INTEGER DEFAULT 0,
  name TEXT DEFAULT '', price_cents INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL DEFAULT 1,
  delivered_text TEXT DEFAULT '', manual_consumed INTEGER NOT NULL DEFAULT 0,
  download_url TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS coupons(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, discount_type TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL DEFAULT 0, min_cents INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0, expires_at TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5, title TEXT DEFAULT '', body TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'visible', created_at TEXT NOT NULL, UNIQUE(product_id, user_id));
CREATE TABLE IF NOT EXISTS wishlist(
  user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(user_id, product_id));
CREATE TABLE IF NOT EXISTS topics(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL,
  body TEXT DEFAULT '', category TEXT DEFAULT 'Geral', pinned INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS replies(
  id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tickets(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER DEFAULT 0, name TEXT DEFAULT '',
  email TEXT DEFAULT '', subject TEXT DEFAULT '', body TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', admin_reply TEXT DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS newsletter(
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS faqs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, answer TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS banners(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT DEFAULT '', subtitle TEXT DEFAULT '',
  cta_text TEXT DEFAULT '', cta_link TEXT DEFAULT '', image_url TEXT DEFAULT '',
  gradient TEXT DEFAULT '#7c3aed,#000000', active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT DEFAULT '',
  body TEXT DEFAULT '', is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS addresses(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, label TEXT DEFAULT 'Casa',
  cep TEXT DEFAULT '', street TEXT DEFAULT '', number TEXT DEFAULT '', complement TEXT DEFAULT '',
  district TEXT DEFAULT '', city TEXT DEFAULT '', uf TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER DEFAULT 0, action TEXT DEFAULT '',
  details TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS access_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, ip TEXT DEFAULT '', method TEXT DEFAULT '',
  path TEXT DEFAULT '', status INTEGER DEFAULT 0, user_id INTEGER DEFAULT 0,
  user_agent TEXT DEFAULT '', duration_ms INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS security_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, ip TEXT DEFAULT '', type TEXT DEFAULT '',
  severity TEXT DEFAULT 'info', path TEXT DEFAULT '', details TEXT DEFAULT '',
  user_id INTEGER DEFAULT 0, user_agent TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS blocked_ips(
  ip TEXT PRIMARY KEY, reason TEXT DEFAULT '', blocked_by INTEGER DEFAULT 0, created_at TEXT NOT NULL);
"""

DEFAULT_SETTINGS = {
    "store_name": "BLACKVAULT PARTS", "tagline": "Peças de carro, moto, som e multimídia com envio rápido",
    "hero_title": "Peças pro seu carro e sua moto. No Pix, sem enrolação.",
    "hero_sub": "Autopeças, peças de moto, som e multimídia originais e paralelas com garantia. Pague no Pix e receba em casa.",
    "announcement_text": "Frete grátis em pedidos acima de R$ 299 • Pix manual com confirmação em minutos",
    "announcement_on": "1", "maintenance_on": "0", "store_open": "1",
    "registrations_open": "1", "coupons_enabled": "1", "reviews_enabled": "1", "forum_enabled": "1",
    "currency_symbol": "R$", "pix_key": "loja@blackvault.gg",
    "support_email": "suporte@blackvault.gg", "support_whatsapp": "+55 11 99999-0000",
    "about_text": "A BLACKVAULT PARTS é uma loja brasileira de autopeças e peças para motos: peças originais, genuínas e paralelas das principais marcas, com garantia e envio para todo o Brasil.",
    "terms_text": "Pagamento somente via Pix manual: após a confirmação do recebimento pela loja, separamos e enviamos em até 1 dia útil com rastreio. Peças lacradas e sem uso podem ser devolvidas em até 7 dias corridos. Peças instaladas seguem a garantia contra defeitos de fabricação informada em cada produto.",
    "footer_text": "© BLACKVAULT — Todos os direitos reservados. Loja demonstrativa em servidor local.",
    "seo_title": "BLACKVAULT PARTS — Peças para Moto e Carro",
    "seo_desc": "Autopeças e peças de moto com garantia: freios, suspensão, motor, elétrica e mais. Pague no Pix e receba em casa.",
    "accent_color": "amber", "low_stock_threshold": "3", "min_checkout_cents": "0",
    "pay_pix_enabled": "1", "pay_card_enabled": "0", "pay_boleto_enabled": "0", "pay_balance_enabled": "0",
    "sec_rate_enabled": "1", "sec_rate_per_min": "120",
    "sec_login_max_attempts": "5", "sec_login_window_min": "10",
    "sec_auto_block": "1", "sec_block_scanners": "1",
    "sec_block_scraping": "1", "sec_block_massassign": "1",
    "sec_allowed_hosts": "localhost,127.0.0.1", "sec_file_hashes": "", "sec_integrity_at": "",
    "store_uf": "SP", "ship_free_above_cents": "29900",
    "ship_pac_base_cents": "1490", "ship_sedex_base_cents": "2490", "ship_truck_base_cents": "1990",
    "default_admin_notice": "1",
}

SETTINGS_KEYS = list(DEFAULT_SETTINGS.keys())

PUBLIC_SETTINGS = [
    "store_name", "tagline", "hero_title", "hero_sub", "announcement_text", "announcement_on",
    "maintenance_on", "store_open", "registrations_open", "coupons_enabled", "reviews_enabled",
    "forum_enabled", "currency_symbol", "support_email", "support_whatsapp", "about_text",
    "terms_text", "footer_text", "seo_title", "seo_desc", "accent_color", "low_stock_threshold",
    "pay_pix_enabled", "pay_card_enabled", "pay_boleto_enabled", "pay_balance_enabled",
]


def get_settings(conn):
    rows = conn.execute("SELECT key,value FROM settings").fetchall()
    data = dict(DEFAULT_SETTINGS)
    for r in rows:
        data[r["key"]] = r["value"]
    return data


def sbool(settings, key):
    return str(settings.get(key, "0")) in ("1", "true", "True", "on")


def audit(conn, admin_id, action, details=""):
    conn.execute("INSERT INTO audit_log(admin_id,action,details,created_at) VALUES(?,?,?,?)",
                 (admin_id or 0, action, str(details)[:500], now_iso()))


def notify(conn, user_id, title, body):
    if user_id:
        conn.execute("INSERT INTO notifications(user_id,title,body,created_at) VALUES(?,?,?,?)",
                     (user_id, title, str(body)[:300], now_iso()))


# ---------------------------------------------------------------- seed
def seed_if_empty(conn):
    if conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] > 0:
        return
    ts = now_iso()
    for k, v in DEFAULT_SETTINGS.items():
        conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))

    def make_user(name, email, password, role, balance=0):
        salt, h = hash_password(password)
        cur = conn.execute(
            "INSERT INTO users(name,email,pass_hash,salt,role,balance_cents,created_at) VALUES(?,?,?,?,?,?,?)",
            (name, email, h, salt, role, balance, ts))
        return cur.lastrowid

    admin_id = make_user("Administrador",
                         os.environ.get("ADMIN_EMAIL") or "admin@blackvault.gg",
                         os.environ.get("ADMIN_PASSWORD") or "admin123", "admin")
    client_id = make_user("Cliente Demo", "cliente@demo.gg", "cliente123", "customer", 5000)
    make_user("Marina Skins", "marina@demo.gg", "cliente123", "customer", 0)

    cats = [
        ("Motor e Injeção", "motor-e-injecao", "🔧", "#7c3aed"),
        ("Freios", "freios", "🛑", "#dc2626"),
        ("Suspensão e Direção", "suspensao-e-direcao", "🌀", "#0891b2"),
        ("Elétrica e Bateria", "eletrica-e-bateria", "🔋", "#f59e0b"),
        ("Filtros e Óleos", "filtros-e-oleos", "🛢️", "#eab308"),
        ("Transmissão e Embreagem", "transmissao", "⚙️", "#8b5cf6"),
        ("Arrefecimento", "arrefecimento", "🌡️", "#22d3ee"),
        ("Escape", "escape", "💨", "#94a3b8"),
        ("Rodas e Pneus", "rodas-e-pneus", "🛞", "#64748b"),
        ("Lataria e Acessórios", "lataria-e-acessorios", "✨", "#ec4899"),
        ("Peças de Moto", "pecas-de-moto", "🏍️", "#f97316"),
        ("Som e Multimídia", "som-e-multimidia", "🔊", "#34d399"),
    ]
    cat_ids = []
    for i, (name, slug, icon, color) in enumerate(cats):
        cur = conn.execute("INSERT INTO categories(name,slug,icon,color,sort) VALUES(?,?,?,?,?)",
                           (name, slug, icon, color, i))
        cat_ids.append(cur.lastrowid)

    # Catálogo começa VAZIO de propósito: o dono cadastra os produtos reais no painel.
    conn.execute("INSERT INTO coupons(code,discount_type,value,min_cents,max_uses,active,created_at) VALUES('VAULT10','percent',10,0,0,1,?)", (ts,))
    conn.execute("INSERT INTO coupons(code,discount_type,value,min_cents,max_uses,active,created_at) VALUES('BLACK20','percent',20,10000,50,1,?)", (ts,))
    conn.execute("INSERT INTO coupons(code,discount_type,value,min_cents,max_uses,active,created_at) VALUES('PRIMEIRA5','fixed',500,0,0,1,?)", (ts,))

    faqs = [
        ("Como sei se a peça serve no meu veículo?", "Use o seletor 'Minha garagem' no topo da loja (tipo, marca, modelo e ano) ou confira a tabela de compatibilidade na página do produto. Na dúvida, fale com o suporte informando placa/ano/modelo antes de comprar."),
        ("Como funciona o pagamento no Pix?", "No checkout mostramos a chave Pix e o código do pedido. Pague no app do seu banco, clique em 'Já fiz o Pix' e aguarde: nossa equipe confirma o recebimento (minutos em horário comercial) e libera o envio."),
        ("Qual o prazo de entrega?", "Após a confirmação do Pix, separamos e enviamos em até 1 dia útil. O prazo dos Correios/transportadora aparece no cálculo de frete do checkout e o rastreio fica no seu pedido."),
        ("A peça tem garantia?", "Sim. Peças novas têm garantia mínima de 3 meses (conforme o produto). Peças usadas/recondicionadas são identificadas no anúncio com sua garantia própria. Defeito de fabricação entra na troca sem custo."),
        ("Posso devolver se não servir?", "Pode: peça lacrada e sem uso pode ser devolvida em até 7 dias corridos (CDC). É só abrir um ticket em Suporte com o número do pedido."),
        ("Vocês têm frete grátis?", "Sim — pedidos acima do valor definido nas configurações da loja têm frete PAC grátis. O cálculo aparece na hora no checkout, pelo seu CEP."),
    ]
    for i, (q, a) in enumerate(faqs):
        conn.execute("INSERT INTO faqs(question,answer,sort) VALUES(?,?,?)", (q, a, i))

    conn.execute("INSERT INTO banners(title,subtitle,cta_text,cta_link,gradient,sort) VALUES(?,?,?,?,?,?)",
                 ("Semana de Freios e Suspensão", "Pastilhas, amortecedores e kits com até 30% OFF. Confira a compatibilidade pelo seu veículo.", "Ver ofertas", "#produtos", "#7c3aed,#000000", 0))
    conn.execute("INSERT INTO banners(title,subtitle,cta_text,cta_link,gradient,sort) VALUES(?,?,?,?,?,?)",
                 ("Envio rápido p/ todo o Brasil", "Postagem em até 1 dia útil após confirmar o Pix, com rastreio no pedido.", "Comprar agora", "#produtos", "#0ea5e9,#000000", 1))

    conn.commit()


def init_db():
    conn = db()
    conn.executescript(SCHEMA)
    # Migração p/ bancos antigos: Pix manual (cliente confirma, admin aprova)
    cols = [r[1] for r in conn.execute("PRAGMA table_info(orders)").fetchall()]
    if "pix_confirmed" not in cols:
        conn.execute("ALTER TABLE orders ADD COLUMN pix_confirmed INTEGER NOT NULL DEFAULT 0")
    pcols = [r[1] for r in conn.execute("PRAGMA table_info(products)").fetchall()]
    if "download_url" not in pcols:
        conn.execute("ALTER TABLE products ADD COLUMN download_url TEXT DEFAULT ''")
    icols = [r[1] for r in conn.execute("PRAGMA table_info(order_items)").fetchall()]
    if "download_url" not in icols:
        conn.execute("ALTER TABLE order_items ADD COLUMN download_url TEXT DEFAULT ''")
    for _col, _decl in [("sku", "TEXT DEFAULT ''"), ("oem", "TEXT DEFAULT ''"), ("brand", "TEXT DEFAULT ''"),
                        ("condition", "TEXT DEFAULT 'nova'"), ("warranty_months", "INTEGER DEFAULT 3"),
                        ("weight_kg", "REAL DEFAULT 0"), ("vehicle_type", "TEXT DEFAULT 'ambos'"),
                        ("compatibility", "TEXT DEFAULT ''"), ("install_note", "TEXT DEFAULT ''")]:
        if _col not in pcols:
            conn.execute(f"ALTER TABLE products ADD COLUMN {_col} {_decl}")
    ocols = [r[1] for r in conn.execute("PRAGMA table_info(orders)").fetchall()]
    for _col, _decl in [("shipping_cents", "INTEGER NOT NULL DEFAULT 0"), ("shipping_method", "TEXT DEFAULT ''"),
                        ("shipping_address", "TEXT DEFAULT ''"), ("tracking_code", "TEXT DEFAULT ''"),
                        ("pix_at", "TEXT DEFAULT ''"), ("paid_at", "TEXT DEFAULT ''"),
                        ("shipped_at", "TEXT DEFAULT ''"), ("delivered_at", "TEXT DEFAULT ''")]:
        if _col not in ocols:
            conn.execute(f"ALTER TABLE orders ADD COLUMN {_col} {_decl}")
    scols = [r[1] for r in conn.execute("PRAGMA table_info(sessions)").fetchall()]
    if "ip" not in scols:
        conn.execute("ALTER TABLE sessions ADD COLUMN ip TEXT DEFAULT ''")
    if "user_agent" not in scols:
        conn.execute("ALTER TABLE sessions ADD COLUMN user_agent TEXT DEFAULT ''")
    # retenção de logs na abertura (acessos >90d, eventos >180d)
    try:
        conn.execute("DELETE FROM access_logs WHERE ts < datetime('now','localtime','-90 days')")
        conn.execute("DELETE FROM security_events WHERE ts < datetime('now','localtime','-180 days')")
        conn.commit()
    except Exception:
        pass
    # Supply-chain: se houver baseline de hashes, confere adulteração na abertura
    try:
        stored_raw = conn.execute("SELECT value FROM settings WHERE key='sec_file_hashes'").fetchone()
        if stored_raw and stored_raw[0]:
            stored = json.loads(stored_raw[0])
            current = _file_hashes()
            bad = [k for k, v in stored.items() if current.get(k) != v]
            if bad:
                conn.execute(
                    "INSERT INTO security_events(ts,ip,type,severity,path,details,user_id,user_agent) VALUES(?,?,?,?,?,?,0,'')",
                    (now_iso(), "", "supply_chain_tamper", "critical", "/integrity/startup",
                     "Arquivos alterados desde a baseline: " + ", ".join(bad[:8])))
                conn.commit()
    except Exception:
        pass
    seed_if_empty(conn)
    try:
        if not conn.execute("SELECT 1 FROM settings WHERE key='theme_migrated_v2'").fetchone():
            conn.execute("INSERT INTO settings(key,value) VALUES('accent_color','amber') ON CONFLICT(key) DO UPDATE SET value='amber'")
            conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('theme_migrated_v2','1')")
            conn.commit()
    except Exception:
        pass
    conn.commit()
    conn.close()


# ---------------------------------------------------------------- serialização
def product_stock(conn, p):
    if p["delivery"] == "auto_code":
        return conn.execute("SELECT COUNT(*) c FROM product_keys WHERE product_id=? AND status='available'", (p["id"],)).fetchone()["c"]
    return int(p["manual_stock"] or 0)



# ---------------------------------------------------------------- frete (simulado por UF/peso)
_UF_RANGES = [
    (1000000, 19999999, "SP"), (20000000, 28999999, "RJ"), (29000000, 29999999, "ES"),
    (30000000, 39999999, "MG"), (40000000, 48999999, "BA"), (49000000, 49999999, "SE"),
    (50000000, 56999999, "PE"), (57000000, 57999999, "AL"), (58000000, 58999999, "PB"),
    (59000000, 59999999, "RN"), (60000000, 63999999, "CE"), (64000000, 64999999, "PI"),
    (65000000, 65999999, "MA"), (66000000, 68899999, "PA"), (68900000, 68999999, "AP"),
    (69000000, 69299999, "AM"), (69300000, 69399999, "RR"), (69400000, 69899999, "AM"),
    (69900000, 69999999, "AC"), (70000000, 72799999, "DF"), (72800000, 76799999, "GO"),
    (76800000, 76999999, "RO"), (77000000, 77999999, "TO"), (78000000, 78899999, "MT"),
    (79000000, 79999999, "MS"), (80000000, 87999999, "PR"), (88000000, 89999999, "SC"),
    (90000000, 99999999, "RS"),
]
_UF_REGION = {}
for _uf in "SP RJ MG ES".split(): _UF_REGION[_uf] = "Sudeste"
for _uf in "PR SC RS".split(): _UF_REGION[_uf] = "Sul"
for _uf in "GO MT MS DF".split(): _UF_REGION[_uf] = "Centro-Oeste"
for _uf in "BA SE PE AL PB RN CE PI MA".split(): _UF_REGION[_uf] = "Nordeste"
for _uf in "PA AP AM RR AC RO TO".split(): _UF_REGION[_uf] = "Norte"
_REGION_DIST = {frozenset(("Sudeste", "Sul")): 1.4, frozenset(("Sudeste", "Centro-Oeste")): 1.5,
                frozenset(("Sudeste", "Nordeste")): 1.9, frozenset(("Sudeste", "Norte")): 2.2,
                frozenset(("Sul", "Centro-Oeste")): 1.6, frozenset(("Sul", "Nordeste")): 2.1,
                frozenset(("Sul", "Norte")): 2.4, frozenset(("Centro-Oeste", "Nordeste")): 1.7,
                frozenset(("Centro-Oeste", "Norte")): 1.9, frozenset(("Nordeste", "Norte")): 1.5}


def cep_to_uf(cep_digits):
    try:
        n = int(cep_digits)
    except Exception:
        return None
    for ini, fim, uf in _UF_RANGES:
        if ini <= n <= fim:
            return uf
    return None


def _dist_factor(origin_uf, dest_uf):
    if origin_uf == dest_uf:
        return 1.0
    ro, rd = _UF_REGION.get(origin_uf, "Sudeste"), _UF_REGION.get(dest_uf, "Sudeste")
    if ro == rd:
        return 1.25
    return _REGION_DIST.get(frozenset((ro, rd)), 2.0)


def quote_shipping(conn, cep_digits, weight_kg, subtotal_cents):
    """Frete simulado por UF de destino + peso (sem API dos Correios). Retorna (uf, [opções])."""
    dest_uf = cep_to_uf(cep_digits)
    if not dest_uf:
        raise ValueError("CEP não reconhecido. Confira o CEP informado.")
    settings = get_settings(conn)
    origin_uf = (settings.get("store_uf") or "SP").upper()
    factor = _dist_factor(origin_uf, dest_uf)
    extra_days = int(round((factor - 1.0) * 4))
    w = max(0.3, float(weight_kg or 1))
    free_above = int(settings.get("ship_free_above_cents") or 0)
    methods = [
        ("pac", "PAC Econômico", int(settings.get("ship_pac_base_cents") or 1490), 300, 5, 12),
        ("sedex", "SEDEX Expresso", int(settings.get("ship_sedex_base_cents") or 2490), 550, 2, 5),
        ("transportadora", "Transportadora", int(settings.get("ship_truck_base_cents") or 1990), 450, 3, 8),
    ]
    options = []
    for code, label, base, per_kg, dmin, dmax in methods:
        price = int(round((base + w * per_kg) * factor))
        free = code == "pac" and free_above > 0 and int(subtotal_cents or 0) >= free_above
        options.append({"method": code, "label": label, "price_cents": 0 if free else price,
                        "days_min": dmin + extra_days, "days_max": dmax + extra_days, "free": free})
    return dest_uf, options


def _parse_compat(raw):
    try:
        v = json.loads(raw or "[]")
        return v if isinstance(v, list) else []
    except Exception:
        return []


def serialize_product(conn, p, ratings=None, include_download=False):
    stock = product_stock(conn, p)
    if ratings is None:
        r = conn.execute("SELECT AVG(rating) a, COUNT(*) c FROM reviews WHERE product_id=? AND status='visible'", (p["id"],)).fetchone()
        ratings = (r["a"], r["c"])
    return {
        "id": p["id"], "name": p["name"], "slug": p["slug"], "description": p["description"],
        "price_cents": p["price_cents"], "old_price_cents": p["old_price_cents"],
        "category_id": p["category_id"], "type": p["type"], "platform": p["platform"], "region": p["region"],
        "image_url": p["image_url"], "emoji": p["emoji"], "gradient": p["gradient"], "badge": p["badge"],
        # Link de download: só no admin (público só sabe que existe). Liberado ao cliente via pedido entregue.
        "download_url": (p["download_url"] or "") if (include_download and "download_url" in p.keys()) else "",
        "has_download": bool(p["download_url"]) if "download_url" in p.keys() else False,
        "featured": p["featured"], "active": p["active"], "delivery": p["delivery"],
        "manual_stock": p["manual_stock"], "stock": stock,
        "sku": (p["sku"] or "") if "sku" in p.keys() else "",
        "oem": (p["oem"] or "") if "oem" in p.keys() else "",
        "brand": (p["brand"] or "") if "brand" in p.keys() else "",
        "condition": (p["condition"] or "nova") if "condition" in p.keys() else "nova",
        "warranty_months": int(p["warranty_months"] or 3) if "warranty_months" in p.keys() else 3,
        "weight_kg": float(p["weight_kg"] or 0) if "weight_kg" in p.keys() else 0,
        "vehicle_type": (p["vehicle_type"] or "ambos") if "vehicle_type" in p.keys() else "ambos",
        "install_note": (p["install_note"] or "") if "install_note" in p.keys() else "",
        "compatibility": _parse_compat(p["compatibility"]) if "compatibility" in p.keys() else [],
        "rating_avg": round(float(ratings[0] or 0), 1), "rating_count": int(ratings[1] or 0),
        "created_at": p["created_at"],
    }


def _parse_addr(raw):
    try:
        v = json.loads(raw or "null")
        return v if isinstance(v, dict) else None
    except Exception:
        return None


def serialize_order(conn, o, include_codes_for_admin=False):
    items = conn.execute("SELECT * FROM order_items WHERE order_id=? ORDER BY id", (o["id"],)).fetchall()
    out_items = []
    for it in items:
        codes = [c for c in (it["delivered_text"] or "").splitlines()
                 if c.strip() and not c.startswith("Entrega assistida")]
        out_items.append({
            "id": it["id"], "product_id": it["product_id"], "name": it["name"],
            "price_cents": it["price_cents"], "qty": it["qty"], "codes": codes,
            # Download só aparece DEPOIS do pedido entregue (nunca em pedido pendente)
            "download_url": (it["download_url"] or "") if (o["status"] == "delivered" and "download_url" in it.keys()) else "",
        })
    is_pix_pending = o["payment_method"] == "pix" and o["status"] == "pending"
    return {
        "id": o["id"], "code": o["code"], "user_id": o["user_id"], "email": o["email"],
        "status": o["status"], "subtotal_cents": o["subtotal_cents"], "discount_cents": o["discount_cents"],
        "total_cents": o["total_cents"], "payment_method": o["payment_method"],
        "pix_confirmed": bool(o["pix_confirmed"]) if "pix_confirmed" in o.keys() else False,
        "pix_key": get_settings(conn).get("pix_key", "") if is_pix_pending else "",
        "coupon_code": o["coupon_code"], "delivery_note": o["delivery_note"], "admin_note": o["admin_note"],
        "shipping_cents": int(o["shipping_cents"] or 0) if "shipping_cents" in o.keys() else 0,
        "shipping_method": (o["shipping_method"] or "") if "shipping_method" in o.keys() else "",
        "tracking_code": (o["tracking_code"] or "") if "tracking_code" in o.keys() else "",
        "pix_at": (o["pix_at"] or "") if "pix_at" in o.keys() else "",
        "paid_at": (o["paid_at"] or "") if "paid_at" in o.keys() else "",
        "shipped_at": (o["shipped_at"] or "") if "shipped_at" in o.keys() else "",
        "delivered_at": (o["delivered_at"] or "") if "delivered_at" in o.keys() else "",
        "address": _parse_addr(o["shipping_address"]) if "shipping_address" in o.keys() else None,
        "created_at": o["created_at"], "updated_at": o["updated_at"], "items": out_items,
    }


def release_order_assets(conn, order):
    """Devolve códigos vendidos e estoque manual de um pedido cancelado/reembolsado."""
    if order["status"] in ("refunded",):
        return
    conn.execute("UPDATE product_keys SET status='available', order_id=0, sold_at='' WHERE order_id=? AND status='sold'",
                 (order["id"],))
    items = conn.execute("SELECT * FROM order_items WHERE order_id=?", (order["id"],)).fetchall()
    for it in items:
        if it["manual_consumed"]:
            conn.execute("UPDATE products SET manual_stock = manual_stock + ? WHERE id=?",
                         (it["qty"], it["product_id"]))
            conn.execute("UPDATE order_items SET manual_consumed=0, delivered_text='' WHERE id=?", (it["id"],))
        else:
            conn.execute("UPDATE order_items SET delivered_text='' WHERE id=?", (it["id"],))
    if order["coupon_counted"] and order["coupon_code"]:
        conn.execute("UPDATE coupons SET used_count = MAX(0, used_count-1) WHERE code=?", (order["coupon_code"],))
        conn.execute("UPDATE orders SET coupon_counted=0 WHERE id=?", (order["id"],))
    if order["balance_used"]:
        conn.execute("UPDATE users SET balance_cents = balance_cents + ? WHERE id=?",
                     (order["balance_used"], order["user_id"]))
        conn.execute("UPDATE orders SET balance_used=0 WHERE id=?", (order["id"],))


def process_delivery(conn, order):
    """Entrega códigos automáticos / baixa estoque manual. Retorna True se entregou tudo."""
    items = conn.execute("SELECT * FROM order_items WHERE order_id=? ORDER BY id", (order["id"],)).fetchall()
    all_done = True
    has_physical = False
    notes = []
    for it in items:
        prod = conn.execute("SELECT * FROM products WHERE id=?", (it["product_id"],)).fetchone()
        if not prod:
            continue
        if prod["delivery"] == "auto_code":
            if it["delivered_text"]:
                continue
            keys = conn.execute(
                "SELECT * FROM product_keys WHERE product_id=? AND status='available' ORDER BY id LIMIT ?",
                (prod["id"], it["qty"])).fetchall()
            if len(keys) < it["qty"]:
                all_done = False
                notes.append(f"Faltam códigos para '{it['name']}'")
                continue
            codes = []
            claimed_ids = []
            for k in keys:
                # Claim ATÔMICO anti-race/TOCTOU: só vence quem trocar available->sold primeiro
                cur = conn.execute(
                    "UPDATE product_keys SET status='sold', order_id=?, sold_at=? WHERE id=? AND status='available'",
                    (order["id"], now_iso(), k["id"]))
                if cur.rowcount == 1:
                    codes.append(k["code"])
                    claimed_ids.append(k["id"])
            if len(codes) < it["qty"]:
                # Perdeu a corrida p/ outra entrega: devolve as que pegou e marca incompleto
                for cid in claimed_ids:
                    conn.execute("UPDATE product_keys SET status='available', order_id=0, sold_at='' WHERE id=?", (cid,))
                all_done = False
                notes.append(f"Faltam códigos para '{it['name']}'")
                continue
            conn.execute("UPDATE order_items SET delivered_text=? WHERE id=?", ("\n".join(codes), it["id"]))
            conn.execute("UPDATE products SET updated_at=? WHERE id=?", (now_iso(), prod["id"]))
        elif prod["delivery"] == "physical":
            # Peça física: baixa estoque na confirmação do Pix, mas NÃO entrega —
            # fica 'paid' aguardando envio (admin marca enviado->entregue).
            has_physical = True
            if it["manual_consumed"]:
                continue
            cur = conn.execute(
                "UPDATE products SET manual_stock = manual_stock - ? WHERE id=? AND manual_stock >= ?",
                (it["qty"], prod["id"], it["qty"]))
            if cur.rowcount != 1:
                all_done = False
                notes.append(f"Estoque insuficiente para '{it['name']}'")
                continue
            conn.execute("UPDATE order_items SET manual_consumed=1 WHERE id=?", (it["id"],))
        else:
            if it["manual_consumed"]:
                continue
            if int(prod["manual_stock"] or 0) < it["qty"]:
                all_done = False
                notes.append(f"Estoque manual insuficiente para '{it['name']}'")
                continue
            # Baixa ATÔMICA de estoque (anti-race): só desconta se ainda houver saldo
            cur = conn.execute(
                "UPDATE products SET manual_stock = manual_stock - ? WHERE id=? AND manual_stock >= ?",
                (it["qty"], prod["id"], it["qty"]))
            if cur.rowcount != 1:
                all_done = False
                notes.append(f"Estoque manual insuficiente para '{it['name']}'")
                continue
            conn.execute("UPDATE order_items SET manual_consumed=1, delivered_text='Entrega assistida pela equipe' WHERE id=?", (it["id"],))
    order2 = conn.execute("SELECT * FROM orders WHERE id=?", (order["id"],)).fetchone()
    if all_done and not has_physical:
        conn.execute("UPDATE orders SET status='delivered', delivered_at=?, delivery_note='Produtos entregues', updated_at=? WHERE id=?",
                     (now_iso(), now_iso(), order["id"]))
        notify(conn, order2["user_id"], "✅ Pagamento aprovado — pedido liberado!",
               f"Pagamento do pedido {order2['code']} aprovado! Seu produto já está liberado: baixe pelo link e confira sua key em Meus pedidos.")
    else:
        note = "; ".join(notes) or ("Aguardando envio — estamos separando sua peça" if has_physical else "Aguardando entrega")
        conn.execute("UPDATE orders SET status='paid', delivery_note=?, updated_at=? WHERE id=?",
                     (note, now_iso(), order["id"]))
        notify(conn, order2["user_id"], "✅ Pagamento aprovado!",
               f"Pagamento do pedido {order2['code']} aprovado! {note}. Acompanhe em Meus pedidos.")
    return all_done


# ---------------------------------------------------------------- HTTP
MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
        ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon"}




def _asset_version():
    """Hash curto dos assets (mtime+tamanho): muda a cada deploy/edição -> ?v= fura o cache do navegador."""
    parts = []
    for rel in ("css/style.css", "css/admin.css", "js/app.js", "js/admin.js"):
        fp = os.path.join(BASE_DIR, rel)
        try:
            st = os.stat(fp)
            parts.append(f"{rel}:{int(st.st_mtime)}:{st.st_size}")
        except Exception:
            parts.append(f"{rel}:0")
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:10]

INTEGRITY_FILES = ["server.py", "index.html", "admin.html", "css/style.css", "css/admin.css", "js/app.js", "js/admin.js"]


def _file_hashes():
    out = {}
    for rel in INTEGRITY_FILES:
        fp = os.path.join(BASE_DIR, rel)
        if os.path.isfile(fp):
            h = hashlib.sha256()
            with open(fp, "rb") as f:
                for chunk in iter(lambda: f.read(65536), b""):
                    h.update(chunk)
            out[rel] = h.hexdigest()
    return out


_RATE_LOCK = threading.Lock()
_RATE_HITS = {}
_CLICK_HITS = {}
_SCRAPE_HITS = {}
_RACE_HITS = {}
_SQLI_RE = re.compile(r"union\s+(all\s+)?select|or\s+1\s*=\s*1|'\s*or\s+'|drop\s+table|insert\s+into|information_schema|sleep\s*\(|benchmark\s*\(|concat\s*\(")
_XSS_RE = re.compile(r"<script|onerror\s*=|javascript:|onload\s*=|<iframe")
_PROBE_MARKERS = ["/.env", "/.git", "wp-admin", "wp-login", "phpmyadmin", ".php", "cgi-bin", "vendor/phpunit", "actuator", "server-status", "config.php", "setup.php", "/.aws/", "id_rsa", "/etc/passwd"]
_DESER_RE = re.compile(r'O:\d+:|aced0005|__proto__|\$type')
_MALWARE_RE = re.compile(r"<\?php|shell_exec|passthru\s*\(|eval\s*\(\s*base64_decode|cmd\.exe|powershell\s+-enc|wget\s+https?://[^\s]+\s*\|\s*sh|curl\s+https?://[^\s]+\|\s*bash")
_BOT_RE = re.compile(r"bot|crawler|spider|scrapy|curl/|wget|python-requests|go-http-client|libwww|httpclient", re.I)
_DANGEROUS_EXT = (".php", ".phtml", ".php5", ".exe", ".sh", ".bash", ".jsp", ".jspx", ".asp", ".aspx", ".cgi", ".pl", ".py", ".rb", ".dll", ".so", ".bat", ".cmd", ".vbs", ".js", ".html", ".htm")
_IMAGE_EXT = (".svg", ".mvg", ".msl", ".xml", ".xbm", ".xcf")

class Handler(server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    # ---------- helpers ----------
    def send_bytes(self, code, data, ctype="application/json; charset=utf-8", headers=None):
        self._resp_status = code
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        if data and self.command != "HEAD":
            self.wfile.write(data)

    def send_json(self, code, obj, headers=None):
        self.send_bytes(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), headers=headers)

    def error(self, code, msg):
        self.send_json(code, {"error": msg})

    def _pre_body(self, force=False):
        """Lê (uma vez, por requisição) o corpo inteiro da requisição.

        Sem isso, handler que retorna sem ler o corpo (ex.: logout) deixa os
        bytes na conexão keep-alive e a próxima requisição vira "501
        Unsupported method ('{}POST')" / "400 Bad Request". O handler HTTP é
        reusado na mesma conexão, então do_POST/do_GET chamam com force=True
        a cada requisição nova; body() no meio da requisição usa o cache.
        Teto: 2MB em geral (anti-exaustão de memória); 64MB só no restore de backup.
        """
        if not force and hasattr(self, "_raw_body"):
            return self._raw_body
        self._oversized = None
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except Exception:
            length = 0
        if length <= 0:
            self._raw_body = b""
            return self._raw_body
        limit = 64 * 1024 * 1024 if "/api/admin/backup/restore" in (self.path or "") else 2 * 1024 * 1024
        if length > limit:
            remaining = length
            while remaining > 0:
                chunk = self.rfile.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
            self._oversized = (length, limit)
            self.close_connection = True
            self._raw_body = b""
            return self._raw_body
        self._raw_body = self.rfile.read(length)
        return self._raw_body

    def body(self):
        raw = self._pre_body()
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def body_raw(self, limit=64 * 1024 * 1024):
        raw = self._pre_body()
        return raw if len(raw) <= limit else b""

    def current_user(self, conn):
        cookie = SimpleCookie()
        cookie.load(self.headers.get("Cookie") or "")
        token = cookie["session"].value if "session" in cookie else None
        if not token:
            return None
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token=? AND s.expires_at>? AND u.banned=0", (token, now_iso())).fetchone()
        return row

    def set_session_cookie(self, token):
        exp = datetime.now() + timedelta(days=30)
        secure = "; Secure" if (os.environ.get("COOKIE_SECURE") == "1"
                                 or (self.headers.get("X-Forwarded-Proto") or "").lower() == "https") else ""
        return {"Set-Cookie": f"session={token}; HttpOnly{secure}; Path=/; SameSite=Lax; Max-Age=2592000; Expires={exp:%a, %d %b %Y %H:%M:%S GMT}"}

    def clear_session_cookie(self):
        return {"Set-Cookie": "session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0"}

    def login_user(self, conn, user, resend_headers=None):
        token = secrets.token_urlsafe(32)
        exp = (datetime.now() + timedelta(days=30)).strftime("%Y-%m-%d %H:%M:%S")
        conn.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,ip,user_agent) VALUES(?,?,?,?,?,?)",
                     (token, user["id"], now_iso(), exp, self.req_ip(), self._ua()))
        conn.execute("UPDATE users SET last_login=? WHERE id=?", (now_iso(), user["id"]))
        conn.commit()
        return self.set_session_cookie(token)

    def require_admin(self, conn):
        user = self.current_user(conn)
        if not user:
            self.error(401, "Faça login.")
            return None
        if user["role"] != "admin":
            self.error(403, "Acesso restrito ao administrador.")
            return None
        return user

    def require_user(self, conn):
        user = self.current_user(conn)
        if not user:
            self.error(401, "Faça login para continuar.")
            return None
        return user

    def public_user(self, u):
        return {"id": u["id"], "name": u["name"], "email": u["email"], "role": u["role"],
                "balance_cents": u["balance_cents"], "created_at": u["created_at"]}

    # ---------- segurança: logs, detecção e mitigação ----------
    def req_ip(self):
        # Atrás de proxy HTTPS (Railway/Render/Caddy) o IP real vem no X-Forwarded-For.
        # Só confia nisso com TRUST_PROXY=1 (evita spoof em exposição direta).
        if os.environ.get("TRUST_PROXY") == "1":
            xff = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            if xff:
                return xff[:45]
        try:
            return self.client_address[0] if self.client_address else ""
        except Exception:
            return ""

    def _ua(self):
        return (self.headers.get("User-Agent") or "")[:160]

    def _fresh_event(self, ip, typ, sev, path, details, user_id=0, sampled=False):
        """Grava evento de segurança em conexão própria (nunca quebra o request)."""
        conn = None
        try:
            conn = db()
            if sampled:
                recent = conn.execute(
                    "SELECT 1 FROM security_events WHERE ip=? AND type=? AND path=? AND ts>=datetime('now','localtime','-60 seconds') LIMIT 1",
                    (ip, typ, path)).fetchone()
                if recent:
                    return False
            conn.execute(
                "INSERT INTO security_events(ts,ip,type,severity,path,details,user_id,user_agent) VALUES(?,?,?,?,?,?,?,?)",
                (now_iso(), ip, typ, sev, path[:300], str(details)[:300], user_id or 0, self._ua()))
            conn.commit()
            return True
        except Exception:
            pass
        finally:
            if conn:
                conn.close()
        return False

    def _block_ip(self, ip, reason, by=0):
        if not ip:
            return
        conn = None
        try:
            conn = db()
            conn.execute("INSERT OR IGNORE INTO blocked_ips(ip,reason,blocked_by,created_at) VALUES(?,?,?,?)",
                         (ip, str(reason)[:200], by or 0, now_iso()))
            conn.commit()
        except Exception:
            pass
        finally:
            if conn:
                conn.close()

    def _security_gate(self, path, query):
        """Roda antes do roteamento. Retorna True se a resposta já foi enviada (bloqueio/limite)."""
        ip = self.req_ip()
        full = (path + (("?" + query) if query else ""))
        # Sessão admin válida nunca é bloqueada pelo próprio IP (evita auto-bloqueio acidental)
        conn = db()
        try:
            settings = get_settings(conn)
            admin_user = self.current_user(conn)
            is_admin = bool(admin_user and admin_user["role"] == "admin")
            blocked_row = None
            if not is_admin:
                blocked_row = conn.execute("SELECT ip FROM blocked_ips WHERE ip=?", (ip,)).fetchone()
        finally:
            conn.close()
        if is_admin:
            return False

        if blocked_row:
            self._fresh_event(ip, "blocked_attempt", "high", full, "IP bloqueado tentou acessar a loja", sampled=True)
            if path.startswith("/api/"):
                self.send_json(403, {"error": "Acesso bloqueado para este IP."})
            else:
                self.send_bytes(403, b"403 Acesso bloqueado", "text/plain; charset=utf-8")
            return True

        # Rate-limit (somente API)
        if path.startswith("/api/") and path != "/api/health" and str(settings.get("sec_rate_enabled", "1")) == "1":
            try:
                per_min = int(settings.get("sec_rate_per_min") or 120)
            except Exception:
                per_min = 120
            now_ts = time.time()
            with _RATE_LOCK:
                dq = _RATE_HITS.setdefault(ip, deque())
                while dq and dq[0] < now_ts - 60:
                    dq.popleft()
                dq.append(now_ts)
                over = per_min > 0 and len(dq) > per_min
            if over:
                self._fresh_event(ip, "rate_limit", "warn", full, f"Limite de {per_min} req/min excedido nesta rota", sampled=True)
                self.send_json(429, {"error": "Muitas requisições em pouco tempo. Aguarde um minuto e tente de novo."})
                return True

        # Varredura de probes/traversal na URL
        decoded = unquote(unquote(full)).lower()
        is_traversal = ("../" in decoded or "..\\" in decoded or "/etc/passwd" in decoded or "%2e%2e" in decoded)
        is_probe = is_traversal or any(m in decoded for m in _PROBE_MARKERS)
        if is_probe:
            typ = "path_traversal" if is_traversal else "scanner_probe"
            self._fresh_event(ip, typ, "high", full, "Requisição de scanner/sonda detectada", sampled=True)
            if str(settings.get("sec_block_scanners", "1")) == "1":
                c2 = db()
                try:
                    cnt = c2.execute(
                        "SELECT COUNT(*) c FROM security_events WHERE ip=? AND type IN ('scanner_probe','path_traversal') "
                        "AND ts>=datetime('now','localtime','-60 minutes')", (ip,)).fetchone()["c"]
                finally:
                    c2.close()
                if cnt >= 10:
                    self._block_ip(ip, "Bloqueio automático: scanner (10+ sondas/hora)", 0)
                    self._fresh_event(ip, "auto_block_scanner", "critical", full, "IP bloqueado automaticamente após sondas repetidas")

        # Injeção (SQLi/XSS) em query+corpo — só registra; quem bloqueia é o admin (ou rate/brute-force)
        try:
            body_text = (getattr(self, "_raw_body", b"") or b"").decode("utf-8", "ignore")[:8000].lower()
        except Exception:
            body_text = ""
        haystack = decoded + "\n" + body_text
        m = _SQLI_RE.search(haystack)
        if m:
            self._fresh_event(ip, "sqli_attempt", "critical", full, f"Padrão SQLi detectado ({m.group(0)[:40]})", sampled=True)
        else:
            m2 = _XSS_RE.search(haystack)
            if m2:
                self._fresh_event(ip, "xss_attempt", "high", full, f"Padrão XSS detectado ({m2.group(0)[:40]})", sampled=True)
        # ======= detectores adicionais (upload, deser., cache, host, bot/scraping, corrida, anomalia) =======
        raw = getattr(self, "_raw_body", b"") or b""
        raw_text = raw[:65536].decode("utf-8", "ignore") if raw else ""
        raw_low = raw_text.lower()
        is_restore = path == "/api/admin/backup/restore"

        # Memória: corpo acima do teto foi drenado e descartado em _pre_body
        if getattr(self, "_oversized", None):
            size, limit = self._oversized
            self._fresh_event(ip, "memory_exhaustion", "critical", full,
                              f"Corpo de {size} bytes acima do teto de {limit} bytes — requisição rejeitada")
            self.send_json(413, {"error": "Requisição muito grande."})
            return True

        # Anomalia tipo zero-day: URL gigante, null-byte ou caracteres de controle
        if len(full) > 2000 or "%00" in decoded or any(ord(ch) < 32 for ch in decoded):
            self._fresh_event(ip, "zero_day_probe", "warn", full,
                              "Requisição anômala (URL longa/null-byte/controles) — possível exploração nova", sampled=True)

        # Cache poisoning / host estranho (subdomain takeover / MITM por header spoofado)
        spoof_headers = [h for h in ("X-Forwarded-Host", "X-Original-Url", "X-Rewrite-Url", "X-Forwarded-Proto", "X-Forwarded-For") if self.headers.get(h)]
        if spoof_headers and not path.startswith("/api/admin/"):
            self._fresh_event(ip, "cache_poisoning", "warn", full,
                              "Headers de proxy/host spoofados: " + ", ".join(spoof_headers), sampled=True)
        host_hdr = (self.headers.get("Host") or "").strip()
        hostname = host_hdr.split(":")[0].strip("[]").lower()
        if hostname:
            allowed = {h.strip().lower() for h in str(settings.get("sec_allowed_hosts") or "localhost,127.0.0.1").split(",") if h.strip()}
            is_private = False
            try:
                is_private = ipaddress.ip_address(hostname).is_private
            except Exception:
                pass
            if hostname not in allowed and not is_private:
                self._fresh_event(ip, "subdomain_takeover", "warn", full,
                                  f"Host inesperado '{host_hdr[:80]}' (verifique DNS/CNAMEs — remoção de subdomínio órfão é no provedor DNS)", sampled=True)
        # Web Cache Deception: sufixo de asset em rota de API
        if path.startswith("/api/") and re.search(r"\.(css|js|png|jpg|svg|ico|woff2?)(\?|$)", path, re.I):
            self._fresh_event(ip, "web_cache_deception", "warn", full,
                              "Sufixo de arquivo estático em rota de API (tentativa de enganar cache)", sampled=True)

        # Upload malicioso / web shell / ImageTragick / malware em corpo
        ctype = (self.headers.get("Content-Type") or "").lower()
        if "multipart/form-data" in ctype and not is_restore:
            body_low = raw_low
            names = re.findall(r'filename="([^"]+)"', raw_text, re.I)
            exts = [os.path.splitext(n.lower())[1] for n in names]
            if any(e in _IMAGE_EXT for e in exts) or "<!entity" in body_low:
                self._fresh_event(ip, "imagetragick_attempt", "critical", full,
                                  f"Upload de imagem perigosa p/ ImageMagick/XXE: {names[:3]}")
                self.send_json(415, {"error": "Upload não suportado."})
                return True
            if any(e in _DANGEROUS_EXT for e in exts) or "<?php" in body_low or "shell_exec" in body_low:
                self._fresh_event(ip, "web_shell_upload", "critical", full,
                                  f"Upload com cara de web shell: {names[:3]}")
                self.send_json(415, {"error": "Upload não suportado."})
                return True
            self._fresh_event(ip, "malicious_file_upload", "high", full,
                              f"Upload multipart não esperado neste endpoint: {names[:3]}", sampled=True)
            self.send_json(415, {"error": "Upload não suportado."})
            return True
        if raw and not is_restore:
            if raw[:2] == b"MZ" or raw[:4] == b"\x7fELF":
                self._fresh_event(ip, "malware_injection", "critical", full, "Executável (MZ/ELF) em corpo de requisição")
                self.send_json(400, {"error": "Requisição inválida."})
                return True
            mm = _MALWARE_RE.search(raw_text)
            if mm:
                self._fresh_event(ip, "malware_injection", "critical", full,
                                  f"Payload malicioso detectado ({mm.group(0)[:40]})", sampled=True)
                self.send_json(400, {"error": "Requisição inválida."})
                return True

        # Desserialização insegura (marcadores de pickle/Java/PHP/repr em corpo ou query)
        if _DESER_RE.search(haystack) or raw[:2] in (b"\x80\x04", b"\x80\x05"):
            self._fresh_event(ip, "insecure_deserialization", "high", full,
                              "Marcador de desserialização insegura (pickle/Java/PHP) — requisição rejeitada", sampled=True)
            self.send_json(400, {"error": "Requisição inválida."})
            return True

        # Mass Assignment + Parameter Tampering (fora do admin)
        if self.command == "POST" and not path.startswith("/api/admin/"):
            try:
                parsed_body = json.loads(raw_text) if raw_text else {}
            except Exception:
                parsed_body = {}
            if isinstance(parsed_body, dict):
                priv = {"role", "is_admin", "isadmin", "admin", "balance_cents", "balance",
                        "total_cents", "price_cents", "status", "user_id", "discount_cents"}
                hit = sorted(priv.intersection({str(k).lower() for k in parsed_body.keys()}))
                nested_hit = False
                items = parsed_body.get("items")
                if isinstance(items, list):
                    for it in items:
                        if isinstance(it, dict) and ({"price_cents", "total_cents", "status"} & {str(k).lower() for k in it.keys()}):
                            nested_hit = True
                if hit or nested_hit:
                    campos = ", ".join(hit + (["items.price_cents"] if nested_hit else []))
                    self._fresh_event(ip, "mass_assignment", "high", full,
                                      f"Tentativa de Mass Assignment (campos privilegiados: {campos}) — servidor ignora e recalcula")
                    self._maybe_autoblock_tamper(ip, settings, full)
        # Parameter Tampering via query string (vale p/ GET e POST, fora do admin)
        if not path.startswith("/api/admin/"):
            tamper_q = {"price", "price_cents", "total", "total_cents", "role", "is_admin", "admin", "status", "user_id", "discount", "debug"}
            qkeys = set()
            for pair in query.split("&"):
                if "=" in pair:
                    qkeys.add(unquote(pair.split("=", 1)[0]).lower())
            if qkeys & tamper_q:
                self._fresh_event(ip, "parameter_tampering", "warn", full,
                                  "Parâmetros sensíveis na URL (price/total/role/status/user_id) — servidor ignora", sampled=True)
                self._maybe_autoblock_tamper(ip, settings, full)

        # Bot / scraping / clique / corrida (contadores em memória por IP)
        ua = self._ua()
        is_bot_ua = bool(_BOT_RE.search(ua))
        if is_bot_ua and path.startswith("/api/"):
            self._fresh_event(ip, "bot_attack", "warn", full, f"User-Agent de bot/scraper: {ua[:80]}", sampled=True)
        now_ts = time.time()
        with _RATE_LOCK:
            if self.command == "GET" and path in ("/api/public/bootstrap", "/", "/index.html"):
                dq = _SCRAPE_HITS.setdefault(ip, deque())
                while dq and dq[0] < now_ts - 60:
                    dq.popleft()
                dq.append(now_ts)
                scrape_n = len(dq)
            else:
                scrape_n = 0
            if self.command == "POST":
                key = ip + "|" + path
                dq = _CLICK_HITS.setdefault(key, deque())
                while dq and dq[0] < now_ts - 10:
                    dq.popleft()
                dq.append(now_ts)
                click_n = len(dq)
                dq2 = _RACE_HITS.setdefault(key, deque())
                while dq2 and dq2[0] < now_ts - 10:
                    dq2.popleft()
                dq2.append(now_ts)
                race_n = len(dq2)
            else:
                click_n = 0
                race_n = 0
        if scrape_n >= 40:
            self._fresh_event(ip, "web_scraping_abuse", "warn", full,
                              f"{scrape_n} leituras rápidas de catálogo em 60s (possível scraping)", sampled=True)
            if scrape_n >= 80 and str(settings.get("sec_block_scraping", "1")) == "1":
                self._block_ip(ip, "Bloqueio automático: scraping/bot (80+ leituras/min)", 0)
                self._fresh_event(ip, "auto_block_scraping", "critical", full, "IP bloqueado automaticamente por scraping")
        if click_n >= 10:
            self._fresh_event(ip, "click_fraud", "warn", full,
                              f"{click_n} POSTs seguidos no mesmo caminho em 10s (possível click fraud/clickbait automatizado)", sampled=True)
        if race_n >= 8:
            self._fresh_event(ip, "race_condition", "warn", full,
                              f"{race_n} POSTs repetidos em 10s no mesmo recurso (possível race condition) — claims são atômicas no servidor", sampled=True)
        return False

    def _maybe_autoblock_tamper(self, ip, settings, full):
        if str(settings.get("sec_block_massassign", "1")) != "1":
            return
        conn = db()
        try:
            cnt = conn.execute(
                "SELECT COUNT(*) c FROM security_events WHERE ip=? AND type IN ('mass_assignment','parameter_tampering') "
                "AND ts>=datetime('now','localtime','-60 minutes')", (ip,)).fetchone()["c"]
        finally:
            conn.close()
        if cnt >= 10:
            self._block_ip(ip, "Bloqueio automático: Mass Assignment/Parameter Tampering repetido", 0)
            self._fresh_event(ip, "auto_block_tampering", "critical", full,
                              "IP bloqueado automaticamente após tentativas repetidas de adulteração de parâmetros")

    def _record_failed_login(self, email):
        ip = self.req_ip()
        path = "/api/auth/login"
        self._fresh_event(ip, "failed_login", "warn", path, f"Falha de login para {str(email)[:80]}")
        # Brute-force: conta falhas recentes do IP e bloqueia se passar do limite configurado
        conn = db()
        try:
            settings = get_settings(conn)
            try:
                window_min = int(settings.get("sec_login_window_min") or 10)
                max_attempts = int(settings.get("sec_login_max_attempts") or 5)
            except Exception:
                window_min, max_attempts = 10, 5
            cnt = conn.execute(
                "SELECT COUNT(*) c FROM security_events WHERE ip=? AND type='failed_login' "
                "AND ts>=datetime('now','localtime',?)", (ip, f"-{window_min} minutes")).fetchone()["c"]
        finally:
            conn.close()
        if cnt >= max_attempts:
            self._fresh_event(ip, "bruteforce_block", "critical", path,
                              f"{cnt} logins falhos em {window_min} min (limite {max_attempts})")
            if str(settings.get("sec_auto_block", "1")) == "1":
                self._block_ip(ip, f"Bloqueio automático: {cnt} logins falhos em {window_min} min", 0)
                self._fresh_event(ip, "auto_block_bruteforce", "critical", path, "IP bloqueado automaticamente por força bruta em login")

    def _log_access_safely(self):
        conn = None
        try:
            user_id = 0
            conn = db()
            cookie = SimpleCookie()
            cookie.load(self.headers.get("Cookie") or "")
            if "session" in cookie:
                r = conn.execute("SELECT user_id FROM sessions WHERE token=? AND expires_at>?",
                                 (cookie["session"].value, now_iso())).fetchone()
                if r:
                    user_id = r["user_id"]
            dur = int((time.time() - getattr(self, "_req_start", time.time())) * 1000)
            conn.execute(
                "INSERT INTO access_logs(ts,ip,method,path,status,user_id,user_agent,duration_ms) VALUES(?,?,?,?,?,?,?,?)",
                (now_iso(), self.req_ip(), self.command, getattr(self, "_req_log_path", self.path)[:300],
                 int(getattr(self, "_resp_status", 0) or 0), user_id, self._ua(), dur))
            conn.commit()
        except Exception:
            pass
        finally:
            if conn:
                conn.close()

    def _unsupported_method(self):
        self._req_start = time.time()
        self._resp_status = 405
        self._pre_body(force=True)
        try:
            parsed = urlparse(self.path)
            self._req_log_path = (parsed.path + (("?" + parsed.query) if parsed.query else ""))[:300]
        except Exception:
            self._req_log_path = (self.path or "")[:300]
        self._fresh_event(self.req_ip(), "suspicious_method", "warn", self._req_log_path,
                          f"Método HTTP incomum: {self.command}")
        self.send_json(405, {"error": "Método não permitido."})
        self._log_access_safely()

    # ---------- GET ----------
    def do_GET(self):
        self._req_start = time.time()
        self._resp_status = 200
        self._pre_body(force=True)  # GETs não têm corpo; drena por segurança
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parsed.query
        self._req_log_path = (parsed.path + (("?" + query) if query else ""))[:300]
        try:
            if self._security_gate(path, query):
                return
            if path.startswith("/api/"):
                self.handle_api_get(path, query)
            else:
                self.serve_static(path)
        except BrokenPipeError:
            pass
        except Exception as e:  # erro interno: devolve JSON legível
            try:
                self.error(500, f"Erro interno: {e}")
            except Exception:
                pass
        finally:
            self._log_access_safely()

    def do_POST(self):
        self._req_start = time.time()
        self._resp_status = 200
        self._pre_body(force=True)  # drena o corpo sempre (keep-alive seguro)
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        self._req_log_path = (parsed.path + (("?" + parsed.query) if parsed.query else ""))[:300]
        try:
            if self._security_gate(path, parsed.query):
                return
            if path.startswith("/api/"):
                self.handle_api_post(path)
            else:
                self.error(404, "Rota não encontrada")
        except BrokenPipeError:
            pass
        except Exception as e:
            try:
                self.error(500, f"Erro interno: {e}")
            except Exception:
                pass
        finally:
            self._log_access_safely()

    def do_PUT(self):
        self.do_POST()

    def do_DELETE(self):
        self.do_POST()

    def do_HEAD(self):
        self._unsupported_method()

    def do_OPTIONS(self):
        self._unsupported_method()

    def do_TRACE(self):
        self._unsupported_method()

    def do_PATCH(self):
        self._unsupported_method()

    def do_CONNECT(self):
        self._unsupported_method()

    def serve_static(self, path):
        if path in ("/", ""):
            fname = "index.html"
        elif path in ("/admin", "/admin/"):
            fname = "admin.html"
        else:
            fname = path.lstrip("/")
        fpath = os.path.abspath(os.path.join(BASE_DIR, fname))
        if not fpath.startswith(BASE_DIR) or not os.path.isfile(fpath):
            self.send_bytes(404, b"404", "text/plain; charset=utf-8")
            return
        ext = os.path.splitext(fpath)[1].lower()
        with open(fpath, "rb") as f:
            data = f.read()
        headers = None
        if ext == ".html":
            ver = _asset_version().encode()
            for asset in (b"css/style.css", b"css/admin.css", b"js/app.js", b"js/admin.js"):
                data = data.replace(asset, asset + b"?v=" + ver)
        elif ext in (".css", ".js") and "?v=" in (self.path or ""):
            headers = {"Cache-Control": "public, max-age=31536000, immutable"}
        self.send_bytes(200, data, MIME.get(ext, "application/octet-stream"), headers=headers)

    # ---------- API GET ----------
    def handle_api_get(self, path, query):
        conn = db()
        try:
            parts = [p for p in path.split("/") if p]
            # parts[0] = 'api'
            if path == "/api/health":
                self.send_json(200, {"status": "ok", "service": "blackvault"})
                return

            if path == "/api/public/bootstrap":
                settings = get_settings(conn)
                cats = [dict(r) for r in conn.execute("SELECT * FROM categories WHERE active=1 ORDER BY sort,id").fetchall()]
                prods = conn.execute("SELECT * FROM products WHERE active=1 ORDER BY featured DESC, id DESC").fetchall()
                ratings = {}
                for r in conn.execute("SELECT product_id, AVG(rating) a, COUNT(*) c FROM reviews WHERE status='visible' GROUP BY product_id").fetchall():
                    ratings[r["product_id"]] = (r["a"], r["c"])
                banners = [dict(r) for r in conn.execute("SELECT * FROM banners WHERE active=1 ORDER BY sort,id").fetchall()]
                faqs = [dict(r) for r in conn.execute("SELECT * FROM faqs WHERE active=1 ORDER BY sort,id").fetchall()]
                reviews = []
                for r in conn.execute("SELECT r.*, u.name author FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.status='visible' ORDER BY r.id DESC LIMIT 60").fetchall():
                    reviews.append(dict(r))
                pub = {k: settings.get(k, "") for k in PUBLIC_SETTINGS}
                # Só existe Pix manual nesta loja (demais meios antigos desligados à força)
                pub.update({"pay_pix_enabled": "1", "pay_card_enabled": "0",
                            "pay_boleto_enabled": "0", "pay_balance_enabled": "0"})
                self.send_json(200, {
                    "settings": pub, "categories": cats,
                    "products": [serialize_product(conn, p, ratings.get(p["id"])) for p in prods],
                    "banners": banners, "faqs": faqs, "reviews": reviews,
                })
                return

            if path == "/api/coupons/validate":
                settings = get_settings(conn)
                if not sbool(settings, "coupons_enabled"):
                    self.error(400, "Cupons desativados.")
                    return
                params = {}
                for pair in query.split("&"):
                    if "=" in pair:
                        k, v = pair.split("=", 1)
                        params[k] = unquote(v)
                code = (params.get("code") or "").strip().upper()
                try:
                    subtotal = int(params.get("subtotal") or 0)
                except Exception:
                    subtotal = 0
                c = conn.execute("SELECT * FROM coupons WHERE code=? AND active=1", (code,)).fetchone()
                if not c:
                    self.error(400, "Cupom inválido.")
                    return
                if c["expires_at"] and c["expires_at"] < now_iso()[:10]:
                    self.error(400, "Cupom expirado.")
                    return
                if c["max_uses"] and c["used_count"] >= c["max_uses"]:
                    self.error(400, "Cupom esgotado.")
                    return
                if subtotal < int(c["min_cents"] or 0):
                    self.error(400, "Cupom exige valor mínimo maior.")
                    return
                discount = round(subtotal * int(c["value"]) / 100) if c["discount_type"] == "percent" else min(subtotal, int(c["value"]))
                self.send_json(200, {"ok": True, "code": code, "discount_cents": discount})
                return

            if path == "/api/auth/me":
                user = self.current_user(conn)
                if not user:
                    self.send_json(200, {"user": None})
                    return
                wishlist = [r["product_id"] for r in conn.execute("SELECT product_id FROM wishlist WHERE user_id=?", (user["id"],)).fetchall()]
                notes = [dict(r) for r in conn.execute("SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 20", (user["id"],)).fetchall()]
                unread = conn.execute("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0", (user["id"],)).fetchone()["c"]
                self.send_json(200, {"user": self.public_user(user), "wishlist": wishlist,
                                     "notifications": notes, "unread": unread})
                return

            if path == "/api/notifications/read":
                user = self.require_user(conn)
                if user:
                    conn.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (user["id"],))
                    conn.commit()
                    self.send_json(200, {"ok": True})
                return

            if path == "/api/addresses/my":
                user = self.require_user(conn)
                if not user:
                    return
                rows = conn.execute("SELECT * FROM addresses WHERE user_id=? ORDER BY id DESC", (user["id"],)).fetchall()
                self.send_json(200, {"addresses": [dict(r) for r in rows]})
                return

            if path == "/api/orders/my":
                user = self.require_user(conn)
                if not user:
                    return
                rows = conn.execute("SELECT * FROM orders WHERE user_id=? ORDER BY id DESC", (user["id"],)).fetchall()
                self.send_json(200, {"orders": [serialize_order(conn, o) for o in rows]})
                return

            if len(parts) == 3 and parts[1] == "orders" and parts[2].isdigit():
                # /api/orders/{id}
                user = self.require_user(conn)
                if not user:
                    return
                o = conn.execute("SELECT * FROM orders WHERE id=?", (parts[2],)).fetchone()
                if not o or (user["role"] != "admin" and o["user_id"] != user["id"]):
                    self.error(404, "Pedido não encontrado")
                    return
                self.send_json(200, {"order": serialize_order(conn, o)})
                return

            if path == "/api/forum/topics":
                settings = get_settings(conn)
                if not sbool(settings, "forum_enabled"):
                    self.send_json(200, {"topics": []})
                    return
                rows = conn.execute(
                    "SELECT t.*, u.name author, (SELECT COUNT(*) FROM replies r WHERE r.topic_id=t.id) replies "
                    "FROM topics t JOIN users u ON u.id=t.user_id ORDER BY t.pinned DESC, t.id DESC").fetchall()
                self.send_json(200, {"topics": [dict(r) for r in rows]})
                return

            if len(parts) == 4 and parts[1] == "forum" and parts[2] == "topic" and parts[3].isdigit():
                t = conn.execute("SELECT t.*, u.name author FROM topics t JOIN users u ON u.id=t.user_id WHERE t.id=?", (parts[3],)).fetchone()
                if not t:
                    self.error(404, "Tópico não encontrado")
                    return
                viewer = self.current_user(conn)
                if not viewer or viewer["id"] != t["user_id"]:
                    conn.execute("UPDATE topics SET views=views+1 WHERE id=?", (t["id"],))
                    conn.commit()
                replies = conn.execute("SELECT r.*, u.name author FROM replies r JOIN users u ON u.id=r.user_id WHERE r.topic_id=? ORDER BY r.id", (t["id"],)).fetchall()
                self.send_json(200, {"topic": dict(t), "replies": [dict(r) for r in replies]})
                return

            if path.startswith("/api/admin/"):
                self.handle_admin_get(conn, path, query)
                return

            self.error(404, "Rota não encontrada")
        finally:
            conn.close()

    def handle_admin_get(self, conn, path, query):
        admin = self.require_admin(conn)
        if not admin:
            return
        parts = [p for p in path.split("/") if p]  # api, admin, ...

        if path == "/api/admin/dashboard":
            settings = get_settings(conn)
            thr = int(settings.get("low_stock_threshold") or 3)
            today = datetime.now().strftime("%Y-%m-%d")
            month = datetime.now().strftime("%Y-%m")
            revenue_today = conn.execute("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE status IN ('paid','delivered') AND date(created_at)=date('now','localtime')").fetchone()["s"]
            revenue_month = conn.execute("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE status IN ('paid','delivered') AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')").fetchone()["s"]
            revenue_total = conn.execute("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE status IN ('paid','delivered','refunded')").fetchone()["s"]
            counts = lambda sql: conn.execute(sql).fetchone()["c"]
            # gráfico 14 dias
            chart = []
            for d in range(13, -1, -1):
                day = (datetime.now() - timedelta(days=d)).strftime("%Y-%m-%d")
                val = conn.execute("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE status IN ('paid','delivered') AND date(created_at)=?", (day,)).fetchone()["s"]
                chart.append({"day": day[5:], "revenue_cents": val})
            low = []
            for p in conn.execute("SELECT * FROM products WHERE active=1").fetchall():
                st = product_stock(conn, p)
                if st <= thr:
                    low.append({"id": p["id"], "name": p["name"], "stock": st, "delivery": p["delivery"]})
            recent = conn.execute("SELECT * FROM orders ORDER BY id DESC LIMIT 8").fetchall()
            status_counts = {r["status"]: r["c"] for r in conn.execute("SELECT status, COUNT(*) c FROM orders GROUP BY status").fetchall()}
            top = conn.execute(
                "SELECT p.name produto, SUM(oi.qty) qtd, SUM(oi.price_cents*oi.qty) receita FROM order_items oi "
                "JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id "
                "WHERE o.status IN ('paid','delivered') GROUP BY oi.product_id ORDER BY receita DESC LIMIT 6").fetchall()
            self.send_json(200, {
                "revenue_today_cents": revenue_today, "revenue_month_cents": revenue_month,
                "revenue_total_cents": revenue_total,
                "orders_total": counts("SELECT COUNT(*) c FROM orders"),
                "orders_today": conn.execute("SELECT COUNT(*) c FROM orders WHERE date(created_at)=date('now','localtime')").fetchone()["c"],
                "users_total": counts("SELECT COUNT(*) c FROM users"),
                "users_today": conn.execute("SELECT COUNT(*) c FROM users WHERE date(created_at)=date('now','localtime')").fetchone()["c"],
                "products_active": counts("SELECT COUNT(*) c FROM products WHERE active=1"),
                "keys_available": counts("SELECT COUNT(*) c FROM product_keys WHERE status='available'"),
                "keys_sold": counts("SELECT COUNT(*) c FROM product_keys WHERE status='sold'"),
                "tickets_open": counts("SELECT COUNT(*) c FROM tickets WHERE status='open'"),
                "reviews_pending": counts("SELECT COUNT(*) c FROM reviews WHERE status!='visible'"),
                "newsletter_total": counts("SELECT COUNT(*) c FROM newsletter WHERE active=1"),
                "chart14": chart, "low_stock": low,
                "recent_orders": [serialize_order(conn, o) for o in recent],
                "status_counts": status_counts,
                "top_products": [dict(r) for r in top],
            })
            return

        if path == "/api/admin/products":
            rows = conn.execute("SELECT * FROM products ORDER BY id DESC").fetchall()
            self.send_json(200, {"products": [serialize_product(conn, p, include_download=True) for p in rows]})
            return
        if path == "/api/admin/categories":
            self.send_json(200, {"categories": [dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY sort,id").fetchall()]})
            return
        if path == "/api/admin/keys":
            q = {"product_id": 0}
            for pair in query.split("&"):
                if "=" in pair:
                    k, v = pair.split("=", 1)
                    if k == "product_id":
                        q["product_id"] = int(v or 0)
            sql = ("SELECT k.*, p.name product_name FROM product_keys k LEFT JOIN products p ON p.id=k.product_id "
                   + ("WHERE k.product_id=? " if q["product_id"] else "")
                   + "ORDER BY k.id DESC LIMIT 500")
            rows = conn.execute(sql, (q["product_id"],) if q["product_id"] else ()).fetchall()
            self.send_json(200, {"keys": [dict(r) for r in rows]})
            return
        if path == "/api/admin/coupons":
            self.send_json(200, {"coupons": [dict(r) for r in conn.execute("SELECT * FROM coupons ORDER BY id DESC").fetchall()]})
            return
        if path == "/api/admin/orders":
            status = ""
            for pair in query.split("&"):
                if pair.startswith("status="):
                    status = unquote(pair[7:])
            if status:
                rows = conn.execute("SELECT * FROM orders WHERE status=? ORDER BY id DESC LIMIT 300", (status,)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM orders ORDER BY id DESC LIMIT 300").fetchall()
            self.send_json(200, {"orders": [serialize_order(conn, o) for o in rows]})
            return
        if path == "/api/admin/users":
            rows = conn.execute("SELECT * FROM users ORDER BY id DESC").fetchall()
            out = []
            for u in rows:
                orders_c = conn.execute("SELECT COUNT(*) c FROM orders WHERE user_id=?", (u["id"],)).fetchone()["c"]
                spent = conn.execute("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE user_id=? AND status IN ('paid','delivered')", (u["id"],)).fetchone()["s"]
                d = self.public_user(u)
                d.update({"banned": u["banned"], "last_login": u["last_login"], "orders_count": orders_c, "spent_cents": spent})
                out.append(d)
            self.send_json(200, {"users": out})
            return
        if path == "/api/admin/reviews":
            rows = conn.execute("SELECT r.*, u.name author, p.name product_name FROM reviews r JOIN users u ON u.id=r.user_id LEFT JOIN products p ON p.id=r.product_id ORDER BY r.id DESC").fetchall()
            self.send_json(200, {"reviews": [dict(r) for r in rows]})
            return
        if path == "/api/admin/tickets":
            self.send_json(200, {"tickets": [dict(r) for r in conn.execute("SELECT * FROM tickets ORDER BY id DESC").fetchall()]})
            return
        if path == "/api/admin/topics":
            rows = conn.execute("SELECT t.*, u.name author, (SELECT COUNT(*) FROM replies r WHERE r.topic_id=t.id) replies FROM topics t JOIN users u ON u.id=t.user_id ORDER BY t.pinned DESC, t.id DESC").fetchall()
            self.send_json(200, {"topics": [dict(r) for r in rows]})
            return
        if path == "/api/admin/newsletter":
            self.send_json(200, {"subscribers": [dict(r) for r in conn.execute("SELECT * FROM newsletter ORDER BY id DESC").fetchall()]})
            return
        if path == "/api/admin/faqs":
            self.send_json(200, {"faqs": [dict(r) for r in conn.execute("SELECT * FROM faqs ORDER BY sort,id").fetchall()]})
            return
        if path == "/api/admin/banners":
            self.send_json(200, {"banners": [dict(r) for r in conn.execute("SELECT * FROM banners ORDER BY sort,id").fetchall()]})
            return
        if path == "/api/admin/settings":
            self.send_json(200, {"settings": get_settings(conn)})
            return
        if path == "/api/admin/audit":
            self.send_json(200, {"audit": [dict(r) for r in conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT 200").fetchall()]})
            return
        if path == "/api/admin/system":
            self.send_json(200, {
                "python": os.sys.version.split()[0], "db_path": DB_PATH,
                "db_size_bytes": os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else 0,
                "uptime_seconds": int(time.time() - STARTED_AT), "host": HOST, "port": PORT,
                "store_name": get_settings(conn).get("store_name", ""),
            })
            return
        if path == "/api/admin/backup":
            os.makedirs(os.path.join(BASE_DIR, "backups"), exist_ok=True)
            tmp = os.path.join(BASE_DIR, "backups", f"backup-{datetime.now():%Y%m%d-%H%M%S}.db")
            dest = sqlite3.connect(tmp)
            try:
                conn.backup(dest)
            finally:
                dest.close()
            with open(tmp, "rb") as f:
                data = f.read()
            audit(conn, admin["id"], "backup_download", "Backup do banco baixado")
            conn.commit()
            self.send_bytes(200, data, "application/x-sqlite3",
                            {"Content-Disposition": f'attachment; filename="blackvault-backup.db"'})
            return
        if path.startswith("/api/admin/export/"):
            kind = path.rsplit("/", 1)[-1]
            buf = io.StringIO()
            w = csv.writer(buf)
            if kind == "orders.csv":
                w.writerow(["codigo", "cliente", "email", "status", "total", "pagamento", "data"])
                for o in conn.execute("SELECT o.*, u.name uname FROM orders o LEFT JOIN users u ON u.id=o.user_id ORDER BY o.id DESC").fetchall():
                    w.writerow([o["code"], o["uname"] or "", o["email"], o["status"], o["total_cents"] / 100, o["payment_method"], o["created_at"]])
            elif kind == "products.csv":
                w.writerow(["id", "nome", "preco", "estoque", "entrega", "ativo", "vendas"])
                for p in conn.execute("SELECT * FROM products ORDER BY id").fetchall():
                    vendas = conn.execute("SELECT COALESCE(SUM(qty),0) q FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND o.status IN ('paid','delivered')", (p["id"],)).fetchone()["q"]
                    w.writerow([p["id"], p["name"], p["price_cents"] / 100, product_stock(conn, p), p["delivery"], p["active"], vendas])
            elif kind == "customers.csv":
                w.writerow(["id", "nome", "email", "tipo", "saldo", "criado_em"])
                for u in conn.execute("SELECT * FROM users ORDER BY id").fetchall():
                    w.writerow([u["id"], u["name"], u["email"], u["role"], u["balance_cents"] / 100, u["created_at"]])
            elif kind in ("security-events.csv", "security-access.csv"):
                if kind == "security-events.csv":
                    w.writerow(["data", "ip", "tipo", "severidade", "caminho", "detalhes", "usuario"])
                    for e in conn.execute("SELECT * FROM security_events ORDER BY id DESC LIMIT 5000").fetchall():
                        w.writerow([e["ts"], e["ip"], e["type"], e["severity"], e["path"], e["details"], e["user_id"]])
                else:
                    w.writerow(["data", "ip", "metodo", "caminho", "status", "usuario", "ms", "user_agent"])
                    for e in conn.execute("SELECT * FROM access_logs ORDER BY id DESC LIMIT 5000").fetchall():
                        w.writerow([e["ts"], e["ip"], e["method"], e["path"], e["status"], e["user_id"], e["duration_ms"], e["user_agent"]])
            else:
                self.error(404, "Exportação desconhecida")
                return
            data = buf.getvalue().encode("utf-8")
            self.send_bytes(200, data, "text/csv; charset=utf-8",
                            {"Content-Disposition": f'attachment; filename="{kind}"'})
            return

        if path.startswith("/api/admin/security/"):
            params = {}
            for pair in query.split("&"):
                if "=" in pair:
                    k, v = pair.split("=", 1)
                    params[k] = unquote(v)
            try:
                hours = int(params.get("hours") or 24)
            except Exception:
                hours = 24
            if hours not in (1, 24, 168, 720):
                hours = 24
            since_mod = f"-{hours} hours"

            if path == "/api/admin/security/overview":
                def cnt(sql, args=(f"-{hours} hours",)):
                    return conn.execute(sql, args).fetchone()["c"]
                hourly = []
                for back in range(23, -1, -1):
                    slot = conn.execute("SELECT strftime('%Y-%m-%d %H', datetime('now','localtime',?)) h", (f"-{back} hours",)).fetchone()["h"]
                    c = conn.execute("SELECT COUNT(*) c FROM access_logs WHERE strftime('%Y-%m-%d %H', ts)=?", (slot,)).fetchone()["c"]
                    hourly.append({"label": slot[11:16], "count": c})
                self.send_json(200, {
                    "hours": hours,
                    "total_requests": cnt("SELECT COUNT(*) c FROM access_logs WHERE ts>=datetime('now','localtime',?)"),
                    "unique_ips": cnt("SELECT COUNT(DISTINCT ip) c FROM access_logs WHERE ts>=datetime('now','localtime',?)"),
                    "error_requests": cnt("SELECT COUNT(*) c FROM access_logs WHERE status>=400 AND ts>=datetime('now','localtime',?)"),
                    "blocked_attempts": cnt("SELECT COUNT(*) c FROM security_events WHERE type IN ('blocked_attempt','auto_block_bruteforce','auto_block_scanner','bruteforce_block') AND ts>=datetime('now','localtime',?)"),
                    "failed_logins": cnt("SELECT COUNT(*) c FROM security_events WHERE type='failed_login' AND ts>=datetime('now','localtime',?)"),
                    "critical_events": cnt("SELECT COUNT(*) c FROM security_events WHERE severity='critical' AND ts>=datetime('now','localtime',?)"),
                    "events_by_type": [dict(r) for r in conn.execute(
                        "SELECT type, severity, COUNT(*) c FROM security_events WHERE ts>=datetime('now','localtime',?) GROUP BY type ORDER BY c DESC", (since_mod,)).fetchall()],
                    "top_ips": [dict(r) for r in conn.execute(
                        "SELECT ip, COUNT(*) c, SUM(status>=400) erros, MAX(ts) last FROM access_logs WHERE ts>=datetime('now','localtime',?) GROUP BY ip ORDER BY c DESC LIMIT 8", (since_mod,)).fetchall()],
                    "hourly": hourly,
                    "recent_events": [dict(r) for r in conn.execute("SELECT * FROM security_events ORDER BY id DESC LIMIT 60").fetchall()],
                    "recent_access": [dict(r) for r in conn.execute("SELECT * FROM access_logs ORDER BY id DESC LIMIT 80").fetchall()],
                    "blocked_ips": [dict(r) for r in conn.execute("SELECT * FROM blocked_ips ORDER BY created_at DESC").fetchall()],
                    "audit_recent": [dict(r) for r in conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT 10").fetchall()],
                    "settings": {k: get_settings(conn).get(k, "") for k in
                                 ["sec_rate_enabled", "sec_rate_per_min", "sec_login_max_attempts",
                                  "sec_login_window_min", "sec_auto_block", "sec_block_scanners"]},
                })
                return

            if path == "/api/admin/security/events":
                typ = params.get("type") or ""
                sev = params.get("sev") or ""
                q = params.get("q") or ""
                sql = "SELECT * FROM security_events WHERE ts>=datetime('now','localtime',?)"
                args = [since_mod]
                if typ:
                    sql += " AND type=?"; args.append(typ)
                if sev:
                    sql += " AND severity=?"; args.append(sev)
                if q:
                    sql += " AND (ip LIKE ? OR path LIKE ? OR details LIKE ?)"; args += [f"%{q}%"] * 3
                sql += " ORDER BY id DESC LIMIT 300"
                self.send_json(200, {"events": [dict(r) for r in conn.execute(sql, args).fetchall()]})
                return

            if path == "/api/admin/security/access":
                cls = params.get("cls") or ""
                q = params.get("q") or ""
                sql = "SELECT * FROM access_logs WHERE ts>=datetime('now','localtime',?)"
                args = [since_mod]
                if cls == "2xx":
                    sql += " AND status>=200 AND status<300"
                elif cls == "4xx":
                    sql += " AND status>=400 AND status<500"
                elif cls == "5xx":
                    sql += " AND status>=500"
                elif cls == "erro":
                    sql += " AND status>=400"
                if q:
                    sql += " AND (ip LIKE ? OR path LIKE ?)"; args += [f"%{q}%"] * 2
                sql += " ORDER BY id DESC LIMIT 250"
                self.send_json(200, {"logs": [dict(r) for r in conn.execute(sql, args).fetchall()]})
                return

            if path == "/api/admin/security/blocked":
                self.send_json(200, {"blocked": [dict(r) for r in conn.execute("SELECT * FROM blocked_ips ORDER BY created_at DESC").fetchall()]})
                return

            if path == "/api/admin/security/sessions":
                rows = conn.execute(
                    "SELECT s.token, s.user_id, s.created_at, s.expires_at, s.ip, s.user_agent, u.name, u.email, u.role "
                    "FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.expires_at>? ORDER BY s.created_at DESC LIMIT 100",
                    (now_iso(),)).fetchall()
                self.send_json(200, {"sessions": [dict(r) for r in rows]})
                return

            if path == "/api/admin/security/integrity":
                allset = get_settings(conn)
                try:
                    stored = json.loads(allset.get("sec_file_hashes") or "{}")
                except Exception:
                    stored = {}
                current = _file_hashes()
                files = [{"name": k, "has_baseline": k in stored, "ok": stored.get(k) == v} for k, v in sorted(current.items())]
                mismatches = [f["name"] for f in files if f["has_baseline"] and not f["ok"]]
                if mismatches:
                    recent = conn.execute(
                        "SELECT 1 FROM security_events WHERE type='supply_chain_tamper' AND ts>=datetime('now','localtime','-60 seconds') LIMIT 1").fetchone()
                    if not recent:
                        conn.execute(
                            "INSERT INTO security_events(ts,ip,type,severity,path,details,user_id,user_agent) VALUES(?,?,?,?,?,?,0,'')",
                            (now_iso(), "", "supply_chain_tamper", "critical", "/api/admin/security/integrity",
                             "Arquivos alterados desde a baseline: " + ", ".join(mismatches[:8])))
                        conn.commit()
                self.send_json(200, {"baseline_at": allset.get("sec_integrity_at", ""),
                                     "has_baseline": bool(stored), "files": files, "mismatches": mismatches})
                return

        self.error(404, "Rota admin não encontrada")

    # ---------- API POST/PUT/DELETE ----------
    def handle_api_post(self, path):
        conn = db()
        try:
            parts = [p for p in path.split("/") if p]
            is_admin_path = path.startswith("/api/admin/")
            admin = None
            if is_admin_path:
                admin = self.require_admin(conn)
                if not admin:
                    return

            # ----- auth -----
            if path == "/api/auth/register":
                data = self.body()
                settings = get_settings(conn)
                if not sbool(settings, "registrations_open"):
                    self.error(403, "Cadastros fechados no momento.")
                    return
                name = str(data.get("name") or "").strip()
                email = str(data.get("email") or "").strip().lower()
                password = str(data.get("password") or "")
                if len(name) < 2 or "@" not in email or len(password) < 6:
                    self.error(400, "Informe nome, e-mail válido e senha com 6+ caracteres.")
                    return
                if conn.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
                    self.error(400, "E-mail já cadastrado. Faça login.")
                    return
                salt, h = hash_password(password)
                cur = conn.execute("INSERT INTO users(name,email,pass_hash,salt,role,created_at) VALUES(?,?,?,?, 'customer',?)",
                                   (name, email, h, salt, now_iso()))
                conn.commit()
                user = conn.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()
                headers = self.login_user(conn, user)
                self.send_json(200, {"user": self.public_user(user)}, headers=headers)
                return

            if path == "/api/auth/login":
                data = self.body()
                email = str(data.get("email") or "").strip().lower()
                password = str(data.get("password") or "")
                user = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
                if not user or user["banned"]:
                    self._record_failed_login(email)
                    self.error(401, "E-mail ou senha inválidos.")
                    return
                _, h = hash_password(password, user["salt"])
                if not secrets.compare_digest(h, user["pass_hash"]):
                    self._record_failed_login(email)
                    self.error(401, "E-mail ou senha inválidos.")
                    return
                headers = self.login_user(conn, user)
                if user["role"] == "admin":
                    audit(conn, user["id"], "login_admin", email)
                    conn.commit()
                self.send_json(200, {"user": self.public_user(user)}, headers=headers)
                return

            if path == "/api/auth/logout":
                cookie = SimpleCookie()
                cookie.load(self.headers.get("Cookie") or "")
                if "session" in cookie:
                    conn.execute("DELETE FROM sessions WHERE token=?", (cookie["session"].value,))
                    conn.commit()
                self.send_json(200, {"ok": True}, headers=self.clear_session_cookie())
                return

            if path == "/api/auth/change-password":
                user = self.require_user(conn)
                if not user:
                    return
                data = self.body()
                _, h = hash_password(str(data.get("current") or ""), user["salt"])
                if not secrets.compare_digest(h, user["pass_hash"]):
                    self.error(400, "Senha atual incorreta.")
                    return
                new = str(data.get("new_password") or "")
                if len(new) < 6:
                    self.error(400, "A nova senha precisa de 6+ caracteres.")
                    return
                _, nh = hash_password(new, user["salt"])
                conn.execute("UPDATE users SET pass_hash=? WHERE id=?", (nh, user["id"]))
                if user["role"] == "admin":
                    conn.execute("UPDATE settings SET value='0' WHERE key='default_admin_notice'")
                    conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('default_admin_notice','0')")
                    audit(conn, user["id"], "change_password", "Senha do admin alterada")
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            # ----- loja: carrinho/checkout -----
            if path == "/api/shipping/quote":
                data = self.body()
                cep_digits = re.sub(r"\D", "", str(data.get("cep") or ""))
                if len(cep_digits) != 8:
                    self.error(400, "Informe um CEP válido com 8 dígitos.")
                    return
                items_in = data.get("items") or []
                if not items_in:
                    self.error(400, "Carrinho vazio.")
                    return
                weight = 0.0
                subtotal_q = 0
                for it in items_in:
                    try:
                        pid = int(it.get("product_id") or 0); qty = max(1, min(50, int(it.get("qty") or 1)))
                    except Exception:
                        continue
                    prod = conn.execute("SELECT * FROM products WHERE id=? AND active=1", (pid,)).fetchone()
                    if not prod:
                        self.error(400, "Produto indisponível para cálculo de frete.")
                        return
                    w = float(prod["weight_kg"] or 0) if "weight_kg" in prod.keys() else 0
                    weight += (w if w > 0 else 1.0) * qty
                    subtotal_q += prod["price_cents"] * qty
                try:
                    uf_q, options = quote_shipping(conn, cep_digits, weight, subtotal_q)
                except ValueError as e:
                    self.error(400, str(e))
                    return
                self.send_json(200, {"cep": cep_digits[:5] + "-" + cep_digits[5:], "uf": uf_q,
                                     "weight_kg": round(weight, 2), "options": options})
                return

            if path == "/api/orders/checkout":
                user = self.require_user(conn)
                if not user:
                    return
                settings = get_settings(conn)
                if not sbool(settings, "store_open") or sbool(settings, "maintenance_on"):
                    self.error(403, "Loja fechada/manutenção no momento.")
                    return
                data = self.body()
                items_in = data.get("items") or []
                if not items_in:
                    self.error(400, "Carrinho vazio.")
                    return
                subtotal = 0
                lines = []
                for it in items_in:
                    try:
                        pid = int(it.get("product_id") or 0)
                        qty = max(1, min(50, int(it.get("qty") or 1)))
                    except Exception:
                        continue
                    p = conn.execute("SELECT * FROM products WHERE id=? AND active=1", (pid,)).fetchone()
                    if not p:
                        self.error(400, f"Produto #{pid} não está mais disponível na loja (foi removido ou desativado). Ele já foi tirado do seu carrinho — confira e tente de novo.")
                        return
                    stock = product_stock(conn, p)
                    if stock < qty:
                        self.error(400, f"Estoque insuficiente para '{p['name']}' (disponível: {stock}).")
                        return
                    subtotal += p["price_cents"] * qty
                    lines.append((p, qty))
                discount = 0
                coupon_code = str(data.get("coupon_code") or "").strip().upper()
                if coupon_code:
                    if not sbool(settings, "coupons_enabled"):
                        self.error(400, "Cupons desativados.")
                        return
                    c = conn.execute("SELECT * FROM coupons WHERE code=? AND active=1", (coupon_code,)).fetchone()
                    if not c:
                        self.error(400, "Cupom inválido.")
                        return
                    if c["expires_at"] and c["expires_at"] < now_iso()[:10]:
                        self.error(400, "Cupom expirado.")
                        return
                    if c["max_uses"] and c["used_count"] >= c["max_uses"]:
                        self.error(400, "Cupom esgotado.")
                        return
                    if subtotal < int(c["min_cents"] or 0):
                        self.error(400, "Cupom exige valor mínimo maior.")
                        return
                    if c["discount_type"] == "percent":
                        discount = round(subtotal * int(c["value"]) / 100)
                    else:
                        discount = min(subtotal, int(c["value"]))
                total = max(0, subtotal - discount)
                min_checkout = int(settings.get("min_checkout_cents") or 0)
                if total < min_checkout:
                    self.error(400, f"Pedido mínimo de {min_checkout/100:.2f}.")
                    return
                method = str(data.get("payment_method") or "pix")
                # Único método de pagamento da loja: Pix manual (confirmado pelo admin)
                if method != "pix":
                    self.error(400, "Forma de pagamento indisponível. Nesta loja o pagamento é somente via Pix manual.")
                    return
                # Endereço + frete (obrigatório quando há item físico)
                has_physical = any(pp["delivery"] == "physical" for pp, _q in lines)
                shipping_cents = 0
                ship_method = ""
                addr_snapshot = ""
                if has_physical:
                    addr_obj = None
                    if data.get("address_id"):
                        arow = conn.execute("SELECT * FROM addresses WHERE id=? AND user_id=?",
                                            (int(data["address_id"]), user["id"])).fetchone()
                        if not arow:
                            self.error(400, "Endereço salvo não encontrado.")
                            return
                        addr_obj = dict(arow)
                    elif isinstance(data.get("address"), dict):
                        ain = data["address"]
                        addr_obj = {
                            "label": str(ain.get("label") or "Casa")[:40],
                            "cep": re.sub(r"\D", "", str(ain.get("cep") or "")),
                            "street": str(ain.get("street") or "").strip()[:120],
                            "number": str(ain.get("number") or "").strip()[:20],
                            "complement": str(ain.get("complement") or "").strip()[:60],
                            "district": str(ain.get("district") or "").strip()[:60],
                            "city": str(ain.get("city") or "").strip()[:80],
                            "uf": str(ain.get("uf") or "").strip().upper()[:2],
                        }
                        if len(addr_obj["cep"]) != 8 or not addr_obj["street"] or not addr_obj["number"] or not addr_obj["city"] or len(addr_obj["uf"]) != 2:
                            self.error(400, "Preencha CEP, rua, número, cidade e UF para a entrega.")
                            return
                        if data.get("save_address"):
                            conn.execute(
                                "INSERT INTO addresses(user_id,label,cep,street,number,complement,district,city,uf,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                                (user["id"], addr_obj["label"], addr_obj["cep"], addr_obj["street"], addr_obj["number"],
                                 addr_obj["complement"], addr_obj["district"], addr_obj["city"], addr_obj["uf"], now_iso()))
                    else:
                        self.error(400, "Informe o endereço de entrega para finalizar.")
                        return
                    weight_q = sum(((float(pp["weight_kg"] or 0) if "weight_kg" in pp.keys() and float(pp["weight_kg"] or 0) > 0 else 1.0) * qq) for pp, qq in lines)
                    try:
                        uf_q, options_q = quote_shipping(conn, addr_obj["cep"], weight_q, subtotal)
                    except ValueError as e:
                        self.error(400, str(e))
                        return
                    ship_method = str(data.get("shipping_method") or "pac")
                    chosen = next((o for o in options_q if o["method"] == ship_method), None)
                    if not chosen:
                        self.error(400, "Método de frete inválido.")
                        return
                    shipping_cents = int(chosen["price_cents"])
                    total = total + shipping_cents
                    addr_snapshot = json.dumps({**addr_obj, "uf": addr_obj.get("uf") or uf_q}, ensure_ascii=False)
                code = "BV-" + datetime.now().strftime("%y%m%d") + "-" + secrets.token_hex(3).upper()
                cur = conn.execute(
                    "INSERT INTO orders(code,user_id,email,status,subtotal_cents,discount_cents,total_cents,payment_method,coupon_code,created_at,updated_at,shipping_cents,shipping_method,shipping_address) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (code, user["id"], user["email"], "pending", subtotal, discount, total, method, coupon_code, now_iso(), now_iso(),
                     shipping_cents, ship_method, addr_snapshot))
                oid = cur.lastrowid
                for p, qty in lines:
                    conn.execute("INSERT INTO order_items(order_id,product_id,name,price_cents,qty,download_url) VALUES(?,?,?,?,?,?)",
                                 (oid, p["id"], p["name"], p["price_cents"], qty,
                                  (p["download_url"] or "") if "download_url" in p.keys() else ""))
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"order": serialize_order(conn, o)})
                return

            if len(parts) == 4 and parts[1] == "orders" and parts[3] == "pay":
                # /api/orders/{id}/pay  (pagamento simulado local)
                user = self.require_user(conn)
                if not user:
                    return
                data = self.body()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (parts[2],)).fetchone()
                if not o or (user["role"] != "admin" and o["user_id"] != user["id"]):
                    self.error(404, "Pedido não encontrado")
                    return
                if o["status"] != "pending":
                    self.error(400, "Pedido não está pendente.")
                    return
                method = str(data.get("payment_method") or o["payment_method"])
                if method == "pix":
                    # Pix MANUAL: cliente só informa que pagou; quem confirma é o admin (painel)
                    conn.execute(
                        "UPDATE orders SET payment_method='pix', pix_confirmed=1, status='pending', "
                        "pix_at=CASE WHEN pix_at='' THEN ? ELSE pix_at END, "
                        "delivery_note='Cliente informou o pagamento Pix — aguardando confirmação do admin', updated_at=? WHERE id=?",
                        (now_iso(), now_iso(), o["id"]))
                    conn.commit()
                    o = conn.execute("SELECT * FROM orders WHERE id=?", (o["id"],)).fetchone()
                    pix = {"key": get_settings(conn).get("pix_key", ""), "code": "PIX-" + o["code"]}
                    self.send_json(200, {"order": serialize_order(conn, o), "pix": pix, "awaiting_confirmation": True})
                    return
                # Único método aceito: Pix manual (acima). Qualquer outro é recusado aqui.
                self.error(400, "Forma de pagamento indisponível. Nesta loja o pagamento é somente via Pix manual.")
                return

            if path == "/api/reviews":
                user = self.require_user(conn)
                if not user:
                    return
                settings = get_settings(conn)
                if not sbool(settings, "reviews_enabled"):
                    self.error(403, "Avaliações desativadas.")
                    return
                data = self.body()
                pid = int(data.get("product_id") or 0)
                rating = max(1, min(5, int(data.get("rating") or 5)))
                conn.execute(
                    "INSERT INTO reviews(product_id,user_id,rating,title,body,created_at) VALUES(?,?,?,?,?,?) "
                    "ON CONFLICT(product_id,user_id) DO UPDATE SET rating=excluded.rating,title=excluded.title,body=excluded.body,status='visible'",
                    (pid, user["id"], rating, str(data.get("title") or "")[:120], str(data.get("body") or "")[:1000], now_iso()))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if path == "/api/wishlist/toggle":
                user = self.require_user(conn)
                if not user:
                    return
                data = self.body()
                pid = int(data.get("product_id") or 0)
                exists = conn.execute("SELECT 1 FROM wishlist WHERE user_id=? AND product_id=?", (user["id"], pid)).fetchone()
                if exists:
                    conn.execute("DELETE FROM wishlist WHERE user_id=? AND product_id=?", (user["id"], pid))
                    added = False
                else:
                    conn.execute("INSERT INTO wishlist(user_id,product_id,created_at) VALUES(?,?,?)", (user["id"], pid, now_iso()))
                    added = True
                conn.commit()
                self.send_json(200, {"ok": True, "added": added})
                return

            if path == "/api/forum/topics":
                user = self.require_user(conn)
                if not user:
                    return
                settings = get_settings(conn)
                if not sbool(settings, "forum_enabled"):
                    self.error(403, "Fórum desativado.")
                    return
                data = self.body()
                title = str(data.get("title") or "").strip()
                body = str(data.get("body") or "").strip()
                if len(title) < 4 or len(body) < 4:
                    self.error(400, "Título e mensagem são obrigatórios.")
                    return
                cur = conn.execute("INSERT INTO topics(user_id,title,body,category,created_at) VALUES(?,?,?,?,?)",
                                   (user["id"], title[:160], body[:4000], str(data.get("category") or "Geral")[:40], now_iso()))
                conn.commit()
                self.send_json(200, {"id": cur.lastrowid})
                return

            if len(parts) == 4 and parts[1] == "forum" and parts[2] == "reply":
                # /api/forum/reply/{topic_id}
                user = self.require_user(conn)
                if not user:
                    return
                data = self.body()
                t = conn.execute("SELECT * FROM topics WHERE id=?", (parts[3],)).fetchone()
                if not t:
                    self.error(404, "Tópico não encontrado")
                    return
                if t["locked"] and user["role"] != "admin":
                    self.error(403, "Tópico travado.")
                    return
                body = str(data.get("body") or "").strip()
                if len(body) < 2:
                    self.error(400, "Mensagem vazia.")
                    return
                conn.execute("INSERT INTO replies(topic_id,user_id,body,created_at) VALUES(?,?,?,?)",
                             (t["id"], user["id"], body[:4000], now_iso()))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if path == "/api/tickets":
                data = self.body()
                user = self.current_user(conn)
                name = str(data.get("name") or (user["name"] if user else "")).strip()
                email = str(data.get("email") or (user["email"] if user else "")).strip().lower()
                subject = str(data.get("subject") or "").strip()
                body = str(data.get("body") or "").strip()
                if "@" not in email or len(subject) < 3 or len(body) < 5:
                    self.error(400, "Preencha e-mail válido, assunto e mensagem.")
                    return
                cur = conn.execute("INSERT INTO tickets(user_id,name,email,subject,body,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                                   (user["id"] if user else 0, name[:80], email, subject[:160], body[:4000], now_iso(), now_iso()))
                conn.commit()
                self.send_json(200, {"id": cur.lastrowid})
                return

            if path == "/api/newsletter":
                data = self.body()
                email = str(data.get("email") or "").strip().lower()
                if "@" not in email:
                    self.error(400, "E-mail inválido.")
                    return
                conn.execute("INSERT OR IGNORE INTO newsletter(email,created_at) VALUES(?,?)", (email, now_iso()))
                conn.execute("UPDATE newsletter SET active=1 WHERE email=?", (email,))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            # ----- admin -----
            if is_admin_path:
                self.handle_admin_post(conn, admin, path, parts)
                return

            if path == "/api/addresses":
                user = self.require_user(conn)
                if not user:
                    return
                data = self.body()
                ain = data if isinstance(data, dict) else {}
                cep_d = re.sub(r"\D", "", str(ain.get("cep") or ""))
                if len(cep_d) != 8 or not str(ain.get("street") or "").strip() or not str(ain.get("number") or "").strip() or not str(ain.get("city") or "").strip() or len(str(ain.get("uf") or "").strip()) != 2:
                    self.error(400, "Preencha CEP, rua, número, cidade e UF.")
                    return
                cur = conn.execute(
                    "INSERT INTO addresses(user_id,label,cep,street,number,complement,district,city,uf,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (user["id"], str(ain.get("label") or "Casa")[:40], cep_d, str(ain.get("street"))[:120],
                     str(ain.get("number"))[:20], str(ain.get("complement") or "")[:60], str(ain.get("district") or "")[:60],
                     str(ain.get("city"))[:80], str(ain.get("uf")).upper()[:2], now_iso()))
                conn.commit()
                self.send_json(200, {"ok": True, "id": cur.lastrowid})
                return

            if len(parts) == 3 and parts[1] == "addresses" and self.command == "DELETE":
                user = self.require_user(conn)
                if not user:
                    return
                conn.execute("DELETE FROM addresses WHERE id=? AND user_id=?", (int(parts[2]), user["id"]))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            self.error(404, "Rota não encontrada")
        finally:
            conn.close()

    def handle_admin_post(self, conn, admin, path, parts):
        # Categorias / Produtos / Cupons / FAQs / Banners: CRUD compacto
        simple = {
            "/api/admin/categories": ("categories", ["name", "slug", "icon", "color", "active", "sort"]),
            "/api/admin/products": ("products", ["name", "slug", "description", "price_cents", "old_price_cents",
                                                 "category_id", "type", "platform", "region", "image_url", "download_url", "emoji", "sku", "oem", "brand", "condition", "warranty_months", "weight_kg", "vehicle_type", "compatibility", "install_note",
                                                 "gradient", "badge", "featured", "active", "delivery", "manual_stock"]),
            "/api/admin/coupons": ("coupons", ["code", "discount_type", "value", "min_cents", "max_uses", "expires_at", "active"]),
            "/api/admin/faqs": ("faqs", ["question", "answer", "active", "sort"]),
            "/api/admin/banners": ("banners", ["title", "subtitle", "cta_text", "cta_link", "image_url", "gradient", "active", "sort"]),
        }
        if path in simple:
            table, fields = simple[path]
            data = self.body()
            if table == "products":
                if not str(data.get("name") or "").strip():
                    self.error(400, "Nome do produto é obrigatório.")
                    return
                if not str(data.get("slug") or "").strip():
                    data["slug"] = slugify(data.get("name"))
                data["updated_at"] = now_iso()
                fields = fields + ["updated_at"]
                if not data.get("created_at"):
                    data["created_at"] = now_iso()
                    fields = fields + ["created_at"]
            if table == "categories" and not str(data.get("slug") or "").strip():
                data["slug"] = slugify(data.get("name"))
            if table == "coupons":
                data["code"] = str(data.get("code") or "").strip().upper()
                if not data["code"]:
                    self.error(400, "Código do cupom é obrigatório.")
                    return
            if table == "products":
                for _f in ("image_url", "download_url"):
                    _v = str(data.get(_f) or "").strip()
                    if _v and not _v.startswith(("http://", "https://", "/")):
                        self.error(400, f"URL inválida em {_f}: use http(s):// ou caminho /…")
                        return
            cols = [c for c in fields if c in data]
            if not cols:
                self.error(400, "Nada para salvar.")
                return
            vals = []
            for c in cols:
                v = data.get(c)
                if isinstance(v, bool):
                    v = 1 if v else 0
                vals.append(v)
            sql = f"INSERT INTO {table}({','.join(cols)}) VALUES({','.join('?' for _ in cols)})"
            try:
                cur = conn.execute(sql, vals)
            except sqlite3.IntegrityError as e:
                self.error(400, f"Valor duplicado: {e}")
                return
            audit(conn, admin["id"], f"create_{table}", f"id={cur.lastrowid}")
            conn.commit()
            self.send_json(200, {"ok": True, "id": cur.lastrowid})
            return

        # /api/admin/{tabela}/{id}  PUT=editar DELETE=apagar (método via POST com _method ou DELETE real)
        if len(parts) == 4 and parts[2] in ("categories", "products", "coupons", "faqs", "banners"):
            table = parts[2]
            rid = int(parts[3])
            row = conn.execute(f"SELECT * FROM {table} WHERE id=?", (rid,)).fetchone()
            if not row:
                self.error(404, "Não encontrado")
                return
            if self.command == "DELETE":
                if table == "products":
                    conn.execute("DELETE FROM product_keys WHERE product_id=?", (rid,))
                    conn.execute("DELETE FROM reviews WHERE product_id=?", (rid,))
                    conn.execute("DELETE FROM wishlist WHERE product_id=?", (rid,))
                conn.execute(f"DELETE FROM {table} WHERE id=?", (rid,))
                audit(conn, admin["id"], f"delete_{table}", f"id={rid}")
                conn.commit()
                self.send_json(200, {"ok": True})
                return
            data = self.body()
            fields = {
                "categories": ["name", "slug", "icon", "color", "active", "sort"],
                "products": ["name", "slug", "description", "price_cents", "old_price_cents", "category_id", "type",
                             "platform", "region", "image_url", "download_url", "emoji", "sku", "oem", "brand", "condition", "warranty_months", "weight_kg", "vehicle_type", "compatibility", "install_note", "gradient", "badge", "featured", "active",
                             "delivery", "manual_stock"],
                "coupons": ["code", "discount_type", "value", "min_cents", "max_uses", "expires_at", "active"],
                "faqs": ["question", "answer", "active", "sort"],
                "banners": ["title", "subtitle", "cta_text", "cta_link", "image_url", "gradient", "active", "sort"],
            }[table]
            if table == "products":
                data["updated_at"] = now_iso()
                fields = fields + ["updated_at"]
            if table == "products":
                for _f in ("image_url", "download_url"):
                    if _f in data:
                        _v = str(data.get(_f) or "").strip()
                        if _v and not _v.startswith(("http://", "https://", "/")):
                            self.error(400, f"URL inválida em {_f}: use http(s):// ou caminho /…")
                            return
            cols = [c for c in fields if c in data]
            if not cols:
                self.error(400, "Nada para atualizar.")
                return
            vals = [(1 if data[c] is True else 0 if data[c] is False else data[c]) for c in cols]
            try:
                conn.execute(f"UPDATE {table} SET {','.join(c + '=?' for c in cols)} WHERE id=?", vals + [rid])
            except sqlite3.IntegrityError as e:
                self.error(400, f"Valor duplicado: {e}")
                return
            audit(conn, admin["id"], f"update_{table}", f"id={rid}")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if path == "/api/admin/keys":
            data = self.body()
            pid = int(data.get("product_id") or 0)
            text = str(data.get("codes") or data.get("code") or "")
            codes = [c.strip() for c in re.split(r"[\n,;]+", text) if c.strip()]
            added = 0
            for code in codes:
                cur = conn.execute("INSERT OR IGNORE INTO product_keys(product_id,code,created_at) VALUES(?,?,?)",
                                   (pid, code[:200], now_iso()))
                added += cur.rowcount
            audit(conn, admin["id"], "add_keys", f"produto={pid} adicionados={added}")
            conn.commit()
            self.send_json(200, {"ok": True, "added": added})
            return

        if len(parts) == 4 and parts[2] == "keys" and self.command == "DELETE":
            k = conn.execute("SELECT * FROM product_keys WHERE id=?", (parts[3],)).fetchone()
            if k and k["status"] == "available":
                conn.execute("DELETE FROM product_keys WHERE id=?", (k["id"],))
                audit(conn, admin["id"], "delete_key", f"id={k['id']}")
                conn.commit()
                self.send_json(200, {"ok": True})
            else:
                self.error(400, "Código vendido não pode ser apagado.")
            return

        if path == "/api/admin/settings":
            data = self.body()
            changed = []
            for k in SETTINGS_KEYS:
                if k in data:
                    v = data[k]
                    if isinstance(v, bool):
                        v = "1" if v else "0"
                    conn.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                                 (k, str(v)))
                    changed.append(k)
            audit(conn, admin["id"], "update_settings", ",".join(changed[:20]))
            conn.commit()
            self.send_json(200, {"ok": True, "changed": changed})
            return

        if path == "/api/admin/broadcast":
            data = self.body()
            title = str(data.get("title") or "Aviso da loja").strip()
            body = str(data.get("body") or "").strip()
            if len(body) < 3:
                self.error(400, "Mensagem vazia.")
                return
            users = conn.execute("SELECT id FROM users").fetchall()
            for u in users:
                notify(conn, u["id"], title, body)
            audit(conn, admin["id"], "broadcast", title)
            conn.commit()
            self.send_json(200, {"ok": True, "sent": len(users)})
            return

        if len(parts) == 4 and parts[2] == "orders":
            oid = int(parts[3])
            o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
            if not o:
                self.error(404, "Pedido não encontrado")
                return
            if self.command == "DELETE":
                self.error(400, "Pedido não é apagado (histórico). Use cancelar/reembolsar.")
                return
            data = self.body()
            action = str(data.get("action") or "")
            if action == "confirm_pix":
                # Admin conferiu o Pix na conta e libera o pedido (entrega na hora)
                if o["status"] != "pending":
                    self.error(400, "Pedido não está pendente.")
                    return
                if o["payment_method"] != "pix":
                    self.error(400, "Este pedido não é Pix.")
                    return
                if o["coupon_code"] and not o["coupon_counted"]:
                    conn.execute("UPDATE coupons SET used_count = used_count + 1 WHERE code=? AND active=1 AND (max_uses=0 OR used_count<max_uses)", (o["coupon_code"],))
                    conn.execute("UPDATE orders SET coupon_counted=1 WHERE id=?", (o["id"],))
                conn.execute(
                    "UPDATE orders SET status='paid', pix_confirmed=1, paid_at=?, delivery_note='', admin_note=?, updated_at=? WHERE id=?",
                    (now_iso(), str(data.get("admin_note") or o["admin_note"]), now_iso(), oid))
                audit(conn, admin["id"], "order_confirm_pix", f"pedido={o['code']}")
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                ok = process_delivery(conn, o)
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"ok": True, "delivered": ok, "order": serialize_order(conn, o)})
                return
            if action == "ship":
                if o["status"] != "paid":
                    self.error(400, "Só dá pra enviar pedido pago (confirme o Pix antes).")
                    return
                tracking = str(data.get("tracking_code") or "").strip()
                if not tracking:
                    self.error(400, "Informe o código de rastreio.")
                    return
                conn.execute("UPDATE orders SET status='shipped', tracking_code=?, shipped_at=?, delivery_note=?, updated_at=? WHERE id=?",
                             (tracking[:80], now_iso(), f"Enviado — rastreio {tracking[:80]}", now_iso(), oid))
                notify(conn, o["user_id"], "🚚 Pedido enviado!",
                       f"Seu pedido {o['code']} foi enviado! Rastreio: {tracking[:80]}. Acompanhe em Meus pedidos.")
                audit(conn, admin["id"], "order_ship", f"pedido={o['code']} rastreio={tracking[:40]}")
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"ok": True, "order": serialize_order(conn, o)})
                return
            if action == "mark_delivered":
                if o["status"] not in ("paid", "shipped"):
                    self.error(400, "Pedido precisa estar pago/enviado.")
                    return
                conn.execute("UPDATE orders SET status='delivered', delivered_at=?, delivery_note='Pedido entregue', updated_at=? WHERE id=?",
                             (now_iso(), now_iso(), oid))
                notify(conn, o["user_id"], "✅ Pedido entregue!",
                       f"Seu pedido {o['code']} foi marcado como entregue. Obrigado pela compra!")
                audit(conn, admin["id"], "order_mark_delivered", f"pedido={o['code']}")
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"ok": True, "order": serialize_order(conn, o)})
                return
            if action == "deliver":
                conn.execute("UPDATE orders SET status='paid' WHERE id=? AND status='pending'", (oid,))
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                ok = process_delivery(conn, o)
                audit(conn, admin["id"], "order_deliver", f"pedido={o['code']} ok={ok}")
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"ok": True, "delivered": ok, "order": serialize_order(conn, o)})
                return
            if action in ("cancel", "refund"):
                new_status = "canceled" if action == "cancel" else "refunded"
                if o["status"] not in ("canceled", "refunded"):
                    release_order_assets(conn, o)
                conn.execute("UPDATE orders SET status=?, admin_note=?, updated_at=? WHERE id=?",
                             (new_status, str(data.get("admin_note") or o["admin_note"]), now_iso(), oid))
                audit(conn, admin["id"], f"order_{action}", f"pedido={o['code']}")
                conn.commit()
                o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
                self.send_json(200, {"ok": True, "order": serialize_order(conn, o)})
                return
            # status genérico / observação
            new_status = str(data.get("status") or o["status"])
            if new_status not in ("pending", "paid", "delivered", "canceled", "refunded", "shipped"):
                self.error(400, "Status inválido.")
                return
            if new_status in ("canceled", "refunded") and o["status"] not in ("canceled", "refunded"):
                release_order_assets(conn, o)
            conn.execute("UPDATE orders SET status=?, admin_note=?, updated_at=? WHERE id=?",
                         (new_status, str(data.get("admin_note") if "admin_note" in data else o["admin_note"]), now_iso(), oid))
            _stamp = {"paid": "paid_at", "shipped": "shipped_at", "delivered": "delivered_at"}.get(new_status)
            if _stamp:
                conn.execute(f"UPDATE orders SET {_stamp}=CASE WHEN {_stamp}='' THEN ? ELSE {_stamp} END WHERE id=?",
                             (now_iso(), oid))
            audit(conn, admin["id"], "order_status", f"pedido={o['code']} -> {new_status}")
            conn.commit()
            o = conn.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
            self.send_json(200, {"ok": True, "order": serialize_order(conn, o)})
            return

        if len(parts) == 4 and parts[2] == "users":
            uid = int(parts[3])
            u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not u:
                self.error(404, "Usuário não encontrado")
                return
            data = self.body()
            action = str(data.get("action") or "")
            if action == "role":
                role = str(data.get("role") or "")
                if role not in ("admin", "customer"):
                    self.error(400, "Tipo inválido.")
                    return
                if u["role"] == "admin" and role != "admin":
                    admins = conn.execute("SELECT COUNT(*) c FROM users WHERE role='admin'").fetchone()["c"]
                    if admins <= 1:
                        self.error(400, "Não dá para remover o único admin.")
                        return
                conn.execute("UPDATE users SET role=? WHERE id=?", (role, uid))
            elif action == "ban":
                banned = 1 if data.get("banned") else 0
                if uid == admin["id"] and banned:
                    self.error(400, "Você não pode banir a si mesmo.")
                    return
                conn.execute("UPDATE users SET banned=? WHERE id=?", (banned, uid))
                if banned:
                    conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            elif action == "balance":
                delta = int(data.get("delta_cents") or 0)
                conn.execute("UPDATE users SET balance_cents = MAX(0, balance_cents + ?) WHERE id=?", (delta, uid))
            elif action == "delete":
                if uid == admin["id"]:
                    self.error(400, "Você não pode apagar a si mesmo.")
                    return
                if u["role"] == "admin" and conn.execute("SELECT COUNT(*) c FROM users WHERE role='admin'").fetchone()["c"] <= 1:
                    self.error(400, "Não dá para apagar o único admin.")
                    return
                conn.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
                conn.execute("DELETE FROM users WHERE id=?", (uid,))
            else:
                self.error(400, "Ação inválida.")
                return
            audit(conn, admin["id"], f"user_{action}", f"id={uid}")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if path == "/api/admin/users":
            data = self.body()
            name = str(data.get("name") or "").strip()
            email = str(data.get("email") or "").strip().lower()
            password = str(data.get("password") or "")
            role = str(data.get("role") or "customer")
            if len(name) < 2 or "@" not in email or len(password) < 6 or role not in ("admin", "customer"):
                self.error(400, "Dados inválidos para criar usuário.")
                return
            if conn.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
                self.error(400, "E-mail já cadastrado.")
                return
            salt, h = hash_password(password)
            cur = conn.execute("INSERT INTO users(name,email,pass_hash,salt,role,balance_cents,created_at) VALUES(?,?,?,?,?,?,?)",
                               (name, email, h, salt, role, int(data.get("balance_cents") or 0), now_iso()))
            audit(conn, admin["id"], "create_user", email)
            conn.commit()
            self.send_json(200, {"ok": True, "id": cur.lastrowid})
            return

        if len(parts) == 4 and parts[2] == "reviews":
            rid = int(parts[3])
            if self.command == "DELETE":
                conn.execute("DELETE FROM reviews WHERE id=?", (rid,))
                audit(conn, admin["id"], "delete_review", f"id={rid}")
            else:
                data = self.body()
                status = str(data.get("status") or "visible")
                if status not in ("visible", "hidden"):
                    self.error(400, "Status inválido.")
                    return
                conn.execute("UPDATE reviews SET status=? WHERE id=?", (status, rid))
                audit(conn, admin["id"], "review_status", f"id={rid} {status}")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if len(parts) == 4 and parts[2] == "topics":
            tid = int(parts[3])
            if self.command == "DELETE":
                conn.execute("DELETE FROM replies WHERE topic_id=?", (tid,))
                conn.execute("DELETE FROM topics WHERE id=?", (tid,))
                audit(conn, admin["id"], "delete_topic", f"id={tid}")
            else:
                data = self.body()
                if "pinned" in data:
                    conn.execute("UPDATE topics SET pinned=? WHERE id=?", (1 if data["pinned"] else 0, tid))
                if "locked" in data:
                    conn.execute("UPDATE topics SET locked=? WHERE id=?", (1 if data["locked"] else 0, tid))
                audit(conn, admin["id"], "topic_moderate", f"id={tid}")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if len(parts) == 4 and parts[2] == "replies" and self.command == "DELETE":
            conn.execute("DELETE FROM replies WHERE id=?", (int(parts[3]),))
            audit(conn, admin["id"], "delete_reply", parts[3])
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if len(parts) == 4 and parts[2] == "tickets":
            tid = int(parts[3])
            if self.command == "DELETE":
                conn.execute("DELETE FROM tickets WHERE id=?", (tid,))
                audit(conn, admin["id"], "delete_ticket", f"id={tid}")
            else:
                data = self.body()
                status = str(data.get("status") or "answered")
                reply = str(data.get("admin_reply") or "")
                ticket = conn.execute("SELECT * FROM tickets WHERE id=?", (tid,)).fetchone()
                conn.execute("UPDATE tickets SET status=?, admin_reply=?, updated_at=? WHERE id=?",
                             (status, reply, now_iso(), tid))
                if ticket and ticket["user_id"]:
                    notify(conn, ticket["user_id"], "Resposta do suporte", f"Ticket '{ticket['subject']}': {reply[:180]}")
                audit(conn, admin["id"], "ticket_reply", f"id={tid}")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if len(parts) == 4 and parts[2] == "newsletter" and self.command == "DELETE":
            conn.execute("DELETE FROM newsletter WHERE id=?", (int(parts[3]),))
            audit(conn, admin["id"], "delete_subscriber", parts[3])
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if path == "/api/admin/backup/restore":
            raw = self.body_raw()
            if not raw.startswith(b"SQLite format 3\x00"):
                self.error(400, "Arquivo não é um banco SQLite válido.")
                return
            tmp = DB_PATH + ".restore-tmp"
            with open(tmp, "wb") as f:
                f.write(raw)
            test = sqlite3.connect(tmp)
            try:
                check = test.execute("PRAGMA integrity_check").fetchone()[0]
            finally:
                test.close()
            if check != "ok":
                os.remove(tmp)
                self.error(400, "Banco enviado está corrompido.")
                return
            conn.close()
            os.replace(tmp, DB_PATH)
            self.send_json(200, {"ok": True, "message": "Banco restaurado. Faça login novamente."})
            return

        if path == "/api/admin/seed-demo":
            seed_if_empty(conn)
            audit(conn, admin["id"], "seed_demo", "seed solicitado")
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if path.startswith("/api/admin/security/"):
            data = self.body()
            ip = str(data.get("ip") or "").strip()

            if path == "/api/admin/security/block-ip":
                if not ip or len(ip) > 45 or not re.fullmatch(r"[0-9a-fA-F:.]+", ip):
                    self.error(400, "Informe um IP válido.")
                    return
                reason = str(data.get("reason") or "Bloqueado pelo admin")[:200]
                conn.execute(
                    "INSERT INTO blocked_ips(ip,reason,blocked_by,created_at) VALUES(?,?,?,?) "
                    "ON CONFLICT(ip) DO UPDATE SET reason=excluded.reason, blocked_by=excluded.blocked_by, created_at=excluded.created_at",
                    (ip, reason, admin["id"], now_iso()))
                conn.execute(
                    "INSERT INTO security_events(ts,ip,type,severity,path,details,user_id,user_agent) VALUES(?,?,?,?,?,?,?,?)",
                    (now_iso(), ip, "admin_block", "warn", "/api/admin/security/block-ip",
                     f"IP bloqueado pelo admin: {reason}", admin["id"], (self.headers.get("User-Agent") or "")[:160]))
                audit(conn, admin["id"], "block_ip", f"{ip} — {reason}")
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if path == "/api/admin/security/unblock-ip":
                if not ip:
                    self.error(400, "Informe o IP.")
                    return
                conn.execute("DELETE FROM blocked_ips WHERE ip=?", (ip,))
                audit(conn, admin["id"], "unblock_ip", ip)
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if path == "/api/admin/security/revoke-session":
                token = str(data.get("token") or "")
                uid = data.get("user_id")
                if token:
                    conn.execute("DELETE FROM sessions WHERE token=?", (token,))
                    audit(conn, admin["id"], "revoke_session", "sessão encerrada")
                elif uid:
                    conn.execute("DELETE FROM sessions WHERE user_id=?", (int(uid),))
                    audit(conn, admin["id"], "revoke_user_sessions", f"user={uid}")
                else:
                    self.error(400, "Informe token ou user_id.")
                    return
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if path == "/api/admin/security/purge":
                try:
                    days = int(data.get("days") or 30)
                except Exception:
                    days = 30
                days = max(1, min(365, days))
                cur1 = conn.execute("DELETE FROM access_logs WHERE ts < datetime('now','localtime',?)", (f"-{days} days",))
                cur2 = conn.execute("DELETE FROM security_events WHERE ts < datetime('now','localtime',?)", (f"-{days} days",))
                audit(conn, admin["id"], "purge_logs", f"apagados acessos={cur1.rowcount} eventos={cur2.rowcount} (> {days}d)")
                conn.commit()
                self.send_json(200, {"ok": True, "deleted_access": cur1.rowcount, "deleted_events": cur2.rowcount})
                return

            if path == "/api/admin/security/integrity/generate":
                hashes = _file_hashes()
                conn.execute("INSERT INTO settings(key,value) VALUES('sec_file_hashes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                             (json.dumps(hashes),))
                conn.execute("INSERT INTO settings(key,value) VALUES('sec_integrity_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                             (now_iso(),))
                audit(conn, admin["id"], "integrity_baseline", f"{len(hashes)} arquivos")
                conn.commit()
                self.send_json(200, {"ok": True, "files": len(hashes)})
                return

            self.error(404, "Rota de segurança não encontrada")
            return

        self.error(404, "Rota admin não encontrada")


def main():
    init_db()
    server.ThreadingHTTPServer.allow_reuse_address = True
    with server.ThreadingHTTPServer((HOST, PORT), Handler) as httpd:
        print("=" * 60)
        print("  BLACKVAULT — servidor local ativo")
        print(f"  Loja : http://{HOST}:{PORT}")
        print(f"  Admin: http://{HOST}:{PORT}/admin  (admin@blackvault.gg / admin123)")
        print(f"  Banco: {DB_PATH}")
        print("  CTRL+C para encerrar.")
        print("=" * 60)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor encerrado.")


if __name__ == "__main__":
    main()
