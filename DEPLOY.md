# Publicando a BLACKVAULT na internet (site inteiro funcionando)

A loja é **um serviço só**: o mesmo `server.py` serve a vitrine, o painel e a
API, gravando no SQLite (`database.db`). Pra colocar no ar você **não** usa
Netlify/GitHub Pages (só hospedam arquivo parado — a API/Pix/admin voltam 404).
Usa um host que rode **Docker** (Railway, Render ou qualquer VPS). O Python
local continua sendo seu ambiente de testes/atualizações.

> ⚠️ O banco de produção fica **no volume persistente** (`DATABASE_PATH`),
> nunca junto do código no git. O `.gitignore`/`.dockerignore` já excluem
> `database.db`, `backups/` e `.env` pra você não vazar senhas hashes.

## Variáveis de ambiente (todas as opções)

| Variável | Valor | Pra quê |
|---|---|---|
| `PORT` | a plataforma injeta (8080 no Docker local) | porta do servidor |
| `HOST` | `0.0.0.0` | escutar fora da máquina |
| `DATABASE_PATH` | `/data/database.db` (Railway/VPS) ou `/var/data/database.db` (Render) | onde fica o SQLite persistente |
| `TRUST_PROXY` | `1` | IP real do visitante via `X-Forwarded-For` (rate-limit/logs corretos atrás de proxy) |
| `COOKIE_SECURE` | `1` | cookie de sessão só via HTTPS |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | seus valores | admin criado **no primeiro boot** (banco vazio). Depois, troque pelo painel em *Minha conta* |

Health check pronto: `GET /api/health` → `{"status":"ok"}`.

---

## Opção A — Railway (mais fácil pelo navegador)

1. Crie conta no railway.app e um **New Project**.
2. Suba esta pasta pra um repo no **GitHub** (sem `database.db` — o `.gitignore` cuida) e conecte o repo no projeto (Deploy from GitHub). O Railway detecta o `Dockerfile`.
   - Alternativa via CLI do seu PC: `railway login` + `railway up` dentro da pasta.
3. No serviço: **Variables** →
   `DATABASE_PATH=/data/database.db`, `TRUST_PROXY=1`, `COOKIE_SECURE=1`,
   `ADMIN_EMAIL=seu@email.com`, `ADMIN_PASSWORD=<senha-forte>`.
4. **Volumes** → Add Volume, mount path `/data`.
5. Deploy. Abra a URL `*.up.railway.app` gerada, entre com o admin das variáveis.
6. (Opcional) **Settings → Domains** → domínio próprio (CNAME no seu provedor DNS).

## Opção B — Render (Blueprint incluso)

1. Repo no GitHub com esta pasta (com o `render.yaml`).
2. Render → **New Web Service → Apply Blueprint** (ele lê o `render.yaml`: Docker + disco `/var/data` + health check).
3. Informe `ADMIN_EMAIL`/`ADMIN_PASSWORD` quando pedir (sync: false).
4. O disco persistente exige plano pago no Render — no plano gratuito o SQLite volta ao zero a cada deploy. Confira os preços atuais.
   - Sem disco, dá pra usar o plano free só pra teste rápido (perde os dados no redeploy).

## Opção C — VPS com Docker Compose + HTTPS automático (Caddy)

1. VPS Linux (2GB RAM basta) com Docker/Compose instalados.
2. Copie a pasta pra VPS (sem `database.db` — produção nasce limpa, ou copie seu banco atual pra `data/database.db` se quiser levar os dados).
3. `cp .env.example .env` → edite `ADMIN_PASSWORD`, `DOMAIN=seusite.com.br`.
4. DNS: crie registro **A** do seu domínio apontando pro IP do VPS.
5. Suba com HTTPS:
   ```bash
   docker compose --profile proxy up -d --build
   ```
   O Caddy (serviço `proxy`) emite o certificado sozinho.
   Sem domínio ainda? `docker compose up -d --build` e acesse `http://IP:8080`.

## Depois de publicar (checklist)

- [ ] Logar como admin e **trocar a senha** (se usou a padrão de exemplo)
- [ ] Admin → **Categorias** → criar as suas
- [ ] Admin → **Produtos**: preencher preço, **link de download** e, se entrega automática, as keys em **Códigos & Estoque**
- [ ] Admin → **Configurações**: nome da loja e **chave Pix**
- [ ] Fazer um pedido de teste completo (comprar → “Já fiz o Pix” → aprovar no admin → conferir download+key)
- [ ] **Backup**: Admin → Sistema → Baixar backup (.db) e guardar fora do servidor

## Atualizando a loja no ar

1. Edite/teste em localhost (`python3 server.py`) como sempre.
2. Suba o código novo pro provedor (novo push no GitHub / `railway up` / copiar arquivos na VPS + `docker compose up -d --build`).
3. O **volume com o banco não é tocado** — produtos, pedidos e usuários ficam.
4. Se mudou estrutura do banco, o `init_db` migra automaticamente na abertura.

## Problemas comuns

- **404 em tudo**: você publicou num host estático (Netlify/GitHub Pages). O backend precisa de host Python/Docker.
- **Perdeu os dados após deploy**: `DATABASE_PATH` fora do volume/disco persistente.
- **Login cai / loop**: cookie `Secure` ligado sem HTTPS — deixe `COOKIE_SECURE` só com domínio HTTPS configurado.
- **Rate-limit bloqueando todo mundo**: falta `TRUST_PROXY=1` atrás do proxy (todos pareceriam o mesmo IP).
- **Logs**: Railway/Render têm a aba de logs do serviço; a aba **Segurança & Logs** do painel mostra os ataques registrados no app.
