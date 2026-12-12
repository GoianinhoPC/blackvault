# BLACKVAULT PARTS — loja de peças de moto e carro + painel admin

Loja completa em tema **preto absoluto**, servidor **Python apenas com a
biblioteca padrão** e banco **SQLite3** (`database.db`). Sem dependências:
não precisa instalar nada além do Python 3.

Especializada em **autopeças e peças de moto**: seletor **Minha garagem**
(tipo/marca/modelo/ano com selo ✓/✗ de compatibilidade), busca por
**SKU/OEM/marca**, ficha técnica com tabela de compatibilidade, condição e
garantia — e checkout com **endereço de entrega + cálculo de frete**
(PAC/SEDEX/transportadora por UF e peso, grátis acima do valor configurado),
pedido com **rastreio** e fluxo Pix manual igual ao site anterior.

## Como rodar (local)

```bash
cd "MEU SITE"
python3 server.py
```

- Loja: http://127.0.0.1:8080
- Admin: http://127.0.0.1:8080/admin
- **Layout responsivo de verdade:** no celular a loja muda de cara — busca na
  largura toda, grade de produtos em 2 colunas, botões grandes de toque e
  **barra de abas inferior** (Loja/Fórum/Suporte/FAQ/Carrinho); o painel admin
  vira menu horizontal rolável com tabelas deslizantes. No PC continua o
  layout completo em tela larga.
- ⚠️ **Depois de qualquer atualização do `server.py`, reinicie o servidor**
  (Ctrl+C e `python3 server.py` de novo) — o processo antigo continua com o
  código velho na memória.
- **Admin padrão: `admin@blackvault.gg` / `admin123`** — troque a senha em
  *Minha conta* assim que entrar (o painel avisa enquanto a senha for a padrão).
- Cliente de demonstração: `cliente@demo.gg` / `cliente123`

O servidor sobe em `127.0.0.1` (só esta máquina). Para acessar pelo celular na
mesma rede Wi-Fi, rode com `HOST=0.0.0.0 python3 server.py` — sabendo que
quem estiver na rede poderá abrir o painel (protegido por login).

## O que a loja faz

- Vitrine dark com busca (nome/SKU/OEM/marca), filtros por categoria,
  veículo (carro/moto), condição e plataforma, ordenação, ofertas, favoritos
  (❤️) e ficha de peça com especificações, tabela de compatibilidade,
  simulador de frete por CEP e selo "serve no seu veículo" pela garagem salva.
- **Entrega física:** endereço salvo na conta ou preenchido no checkout,
  frete recalculado no servidor (anti-adulteração), pedido com endereço+fita;
  após confirmar o Pix o admin marca **enviado com rastreio** → cliente é
  notificado → **entregue**. Produtos digitais (download/key) continuam
  suportados para itens digitais/acessórios com entrega automática.
- Carrinho lateral com cupom, checkout **somente com Pix manual**.
  **Pix é manual:** o cliente vê a chave Pix e o código do pedido, paga no
  banco dele e clica em *"Já fiz o Pix"*. O pedido fica **pendente** — nada é
  entregue até você conferir o recebimento e clicar em **Confirmar Pix** em
  *Admin → Pedidos* (aí a entrega automática acontece na hora). Não há outros métodos de pagamento na loja (o servidor recusa cartão/boleto/saldo).
  Aprovado o Pix, o cliente recebe **notificação** ("Pagamento aprovado") e vê
  o **link de download do produto + a key** logo abaixo em *Meus pedidos*.
  Para isso, preencha **Link de download** no cadastro do produto (e adicione
  os códigos em *Códigos & Estoque* se a entrega for automática).
- Conta de cliente: cadastro/login, wishlist, histórico de pedidos com
  link de download e keys copiáveis, notificações, avaliações de produtos.
- **Fórum** da comunidade (tópicos, respostas, views), **suporte por tickets**,
  FAQ configurável, newsletter, páginas Sobre/Termos editáveis.

## Painel admin (`/admin`) — tudo ligado ao SQLite

19 seções funcionais (centenas de campos/ações — todos gravam no banco):

- **Dashboard**: receita hoje/mês/total, pedidos, clientes, estoque baixo,
  gráfico de 14 dias, pedidos recentes, top produtos
- **Produtos**: CRUD completo (preço, categoria, tipo, plataforma, entrega
  automática/manual, estoque manual, imagem, **link de download**, gradiente, selo, destaque)
- **Categorias**: CRUD com ícone/cor/ordem
- **Códigos & Estoque**: adicionar códigos em massa (um por linha), ver
  disponíveis/vendidos, apagar não vendidos
- **Pedidos**: filtros por status, detalhes com códigos, entregar agora,
  cancelar/reembolsar (devolve códigos, estoque, saldo e cupom), observação interna
- **Cupons**: percentual ou valor fixo, mínimo, limite de usos, validade
- **Usuários**: criar cliente/admin, promover/rebaixar, banir/desbanir,
  ajustar saldo, apagar
- **Avaliações**: aprovar/ocultar/apagar
- **Banners / FAQ**: CRUD completo exibido na loja
- **Fórum**: fixar, travar, apagar tópicos e respostas
- **Suporte**: responder tickets (cliente recebe notificação), mudar status
- **Newsletter & Avisos**: assinantes, exportar e broadcast para todos os usuários
- **Relatórios**: receita por categoria/produto/status + exportação CSV
- **Configurações** (~30 campos): nome/slogan/hero, moeda, cor do tema,
  manutenção, loja aberta, cadastros, cupons/avaliações/fórum ligados,
  meios de pagamento e chave Pix, pedido mínimo, alerta de estoque,
  contatos, SEO, textos institucionais
- **Minha conta** (trocar senha), **Auditoria** (log de ações admin),
  **Sistema**: status do servidor, **backup .db para baixar**, **restaurar
  backup**, exports CSV
- **🛡️ Segurança & Logs** (grupo próprio no menu): log de **todas** as
  requisições (IP, método, caminho, status, usuário, tempo, aparelho), eventos
  de ataque detectados e classificados por severidade — login falho/força
  bruta, SQL Injection, XSS, path traversal, scanners (.env, wp-admin…),
  método HTTP incomum, rate-limit, Mass Assignment, Parameter Tampering,
  upload malicioso/web shell, ImageTragick/XXE, desserialização insegura,
  race condition, memory exhaustion (413), cache poisoning/deception,
  subdomain takeover (host estranho), click fraud, scraping/bots, malware,
  supply chain e anomalias zero-day — com KPIs, gráfico por hora, IPs mais
  ativos, sessões ativas (revogar), e **mitigações funcionais**: bloquear/
  desbloquear IP (manual ou 1 clique no evento), rate-limit por IP (429),
  bloqueio automático após X logins falhos e após 10+ sondas/hora, exportar
  logs em CSV e limpar logs antigos. Sessão de admin nunca é bloqueada pelo
  próprio IP. Retenção: acessos 90 dias, eventos 180 dias (limpeza na abertura).

## Banco de dados (SQLite3)

Arquivo único `database.db`. Na primeira execução ele nasce com as
categorias, cupons (`VAULT10`/`BLACK20`/`PRIMEIRA5`), banners e FAQ — mas o
**catálogo começa vazio de propósito**: cadastre seus produtos reais em
*Admin → Produtos* e adicione os códigos em *Códigos & Estoque*. Apagar o
arquivo recria a loja do zero (com backup anterior em `backups/`).

Para inspecionar manualmente, se tiver o `sqlite3` instalado:

```bash
sqlite3 database.db ".tables"
sqlite3 database.db "SELECT id,name,price_cents FROM products LIMIT 5;"
```

## Estrutura

```
server.py      # HTTP + API REST + SQLite (somente stdlib)
index.html     # vitrine
admin.html     # painel
css/style.css  # tema black da loja (+ variáveis de cor por configuração)
css/admin.css  # layout do painel
js/app.js      # lógica da loja
js/admin.js    # lógica do painel
database.db    # criado automaticamente
```

## Segurança (uso local)

- Senhas com PBKDF2-HMAC-SHA256 + salt; sessão por cookie HttpOnly.
- Endpoints `/api/admin/*` exigem usuário `admin`; o servidor confere role
  e banimento a cada requisição.
- Mesmo assim: é um servidor de demonstração local. Não exponha à internet
  sem HTTPS, backup e um gateway de pagamento real.
