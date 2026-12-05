# DataDesk

Envie um CSV e receba um relatório escrito: o produto encontra o que concentra, o que cresce e o que merece revisão, e explica em frases prontas para ler.

[![CI](https://github.com/FernandoMachadoo/datadesk-python-webapp/actions/workflows/ci.yml/badge.svg)](https://github.com/FernandoMachadoo/datadesk-python-webapp/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)

**Demo:** [datadesk-python-webapp.vercel.app](https://datadesk-python-webapp.vercel.app) · **API:** [datadesk-nh16.onrender.com](https://datadesk-nh16.onrender.com)

**Stack:** Python 3.12, Flask, pandas, SQLAlchemy · HTML, SCSS, JavaScript sem frameworks, gráficos em SVG · PostgreSQL (SQLite em desenvolvimento)

![Capa com um CSV virando relatório](docs/capa.png)

![Relatório com os achados escritos automaticamente](docs/relatorio-escuro.png)

## Funcionalidades

**Leitura do arquivo**
- Detecta o separador (`,` `;` tab `|`) e a codificação (UTF-8 ou Windows-1252)
- Entende o formato brasileiro: `1.234,50`, `R$ 10,00` e `31/12/2025`
- Classifica cada coluna como número, data, categoria ou texto
- Limite de 2 MB por arquivo

**Relatório**
- Achados escritos automaticamente: concentração, tendência, melhor mês, correlação, valores fora do padrão e qualidade dos dados
- Totais por categoria com soma, média ou contagem
- Evolução mensal, distribuição com mediana e matriz de correlação
- Perfil de cada coluna e amostra dos dados
- Índice lateral com a seção atual destacada, e impressão (salvar como PDF pelo navegador)

**Experiência**
- Relatório de exemplo em um clique, sem cadastro
- Capa com a demonstração de um CSV virando relatório
- Tema claro e escuro, com transições entre páginas
- Gráficos desenhados à mão em SVG, com dicas ao passar o mouse e tabela equivalente
- Layout adaptado para celular

**Segurança**
- Cadastro e login com JWT; senhas com hash (werkzeug, scrypt)
- Cada usuário acessa apenas os próprios arquivos
- Conteúdo do CSV nunca vira HTML, o que bloqueia XSS vindo de um arquivo malicioso
- Limites de requisição por IP nas rotas de login, cadastro, upload e análise
- Cabeçalhos de segurança (CSP, `X-Frame-Options`, HSTS em produção)
- Conta de demonstração somente leitura (ver decisões técnicas)

## Estrutura

```
backend/    API Flask (app/), testes (tests/) e gerador do CSV de exemplo (scripts/)
frontend/   Páginas HTML, SCSS (scss/), CSS compilado (css/), JavaScript (js/) e testes (tests/)
e2e/        Testes de ponta a ponta com Playwright (tests/) e capturas de tela
database/   Schema PostgreSQL e consultas de acompanhamento
docs/       Capturas de tela
render.yaml Blueprint de deploy no Render
```

## Rodando localmente

Requer Python 3.12 (e Node 22.22 ou superior para os testes e o build do frontend). O Flask serve a API e o frontend no mesmo endereço: **http://localhost:5001**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
python wsgi.py
```

Sem `DATABASE_URL`, a aplicação usa SQLite no diretório `backend/instance/`. Sem `JWT_SECRET`, cada execução em desenvolvimento gera um segredo temporário. A aplicação não lê o arquivo `.env` sozinha: exporte as variáveis no terminal ou no provedor (veja `backend/.env.example`).

Na capa, clique em **Ver um relatório pronto**.

## Testes

Backend (dentro de `backend/`, com o venv ativo e as dependências de desenvolvimento instaladas):

```bash
pip install -r requirements-dev.txt
python -m pytest
ruff check .
mypy
```

Frontend (dentro de `frontend/`):

```bash
npm ci
npm run lint
npm run typecheck
npm run check:css
npm test
npm run build      # gera dist/
```

E2E (dentro de `e2e/`). Os testes sobem o backend sozinhos na porta 5001, então encerre `python wsgi.py` antes. Usam `backend/.venv` se existir, senão o `python` do PATH:

```bash
npm ci
npm run browsers   # instala o Chromium do Playwright
npm test
```

**Estilos:** o CSS compilado está versionado. Para alterar o SCSS, dentro de `frontend/`:

```bash
npm install
npm run watch:css
```

`npm run check:css` falha se o CSS compilado estiver fora de sincronia com o SCSS.

## API

Todas as rotas ficam em `/api`. Erros voltam como `{"message": "..."}`.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/register` | Cria a conta |
| POST | `/api/auth/login` | Autentica e devolve o token |
| GET | `/api/auth/me` | Dados do usuário logado |
| DELETE | `/api/auth/me` | Exclui a conta e os arquivos do usuário |
| POST | `/api/datasets/demo` | Abre o relatório de exemplo sem cadastro |
| GET | `/api/datasets` | Lista os arquivos |
| POST | `/api/datasets` | Envia um CSV (`multipart/form-data`, campo `file`) |
| POST | `/api/datasets/sample` | Cria o conjunto de exemplo |
| GET | `/api/datasets/:id` | Resumo e perfil dos dados |
| DELETE | `/api/datasets/:id` | Exclui o arquivo |
| GET | `/api/datasets/:id/insights` | Achados escritos |
| GET | `/api/datasets/:id/preview` | Primeiras linhas |
| GET | `/api/datasets/:id/aggregate?group_by=&metric=&op=` | Agrupamento (`sum`, `mean`, `count`) |
| GET | `/api/datasets/:id/timeseries?date=&metric=&op=` | Série mensal |
| GET | `/api/datasets/:id/histogram?column=` | Distribuição de uma coluna |
| GET | `/api/datasets/:id/correlations` | Matriz de correlação |

Rotas de apoio: `GET /health` (usada pelo healthcheck do Render).

## Variáveis de ambiente

As variáveis estão documentadas em `backend/.env.example`. Nenhum valor real deve ser commitado.

| Variável | Onde | Descrição |
|---|---|---|
| `APP_ENV` | Backend | `production` liga as exigências de produção (no Render, `RENDER` já faz isso) |
| `DATABASE_URL` | Backend | Connection string do PostgreSQL. Obrigatória em produção |
| `JWT_SECRET` | Backend | Segredo dos tokens, com 32 caracteres ou mais. Obrigatória em produção |
| `FRONTEND_ORIGINS` | Backend | Origens liberadas por CORS, separadas por vírgula. Vazia = mesmo domínio |
| `TRUSTED_PROXY_COUNT` | Backend | Quantidade de proxies confiáveis na frente da API (padrão: 1 em produção, 0 fora dela) |
| `PORT` | Backend | Porta do `python wsgi.py` (padrão: 5001) |
| `FLASK_DEBUG` | Backend | `1` ativa o modo debug fora de produção |
| `API_URL` | Build do frontend | URL completa da API, como `https://sua-api.onrender.com`. Injetada no build estático |

Gere o `JWT_SECRET` com `python -c "import secrets; print(secrets.token_urlsafe(48))"`.

## Deploy gratuito

O deploy é dividido em três partes: banco no Neon, API no Render e frontend estático na Vercel.

| Parte | Serviço | Passos |
|---|---|---|
| Banco | [Neon](https://neon.tech) | Crie um projeto e copie a connection string (`postgresql://...?sslmode=require`) |
| API | [Render](https://render.com) | New → Blueprint, aponte para este repositório (usa `render.yaml`). Preencha `DATABASE_URL` e `FRONTEND_ORIGINS` com a URL do frontend, por exemplo [datadesk-python-webapp.vercel.app](https://datadesk-python-webapp.vercel.app) |
| Frontend | [Vercel](https://vercel.com) | Importe o repositório com **Root Directory** `frontend`. Defina `API_URL` com [datadesk-nh16.onrender.com](https://datadesk-nh16.onrender.com) (sem barra no final) |

O `render.yaml` gera o `JWT_SECRET` automaticamente. No plano gratuito do Render a aplicação hiberna após 15 minutos sem acesso, então a primeira requisição pode levar cerca de um minuto.

A Vercel publica o resultado de `npm run build` (pasta `dist/`) e aplica os cabeçalhos de segurança definidos em `frontend/vercel.json`.

## Decisões técnicas

- **Deploy dividido:** o frontend é estático (sem framework) e a API roda separada, então a Vercel e o Render são independentes. Em desenvolvimento, o Flask continua servindo o frontend.
- **CSV original guardado no banco:** com limite de 2 MB, reprocessar sob demanda é mais simples do que criar uma tabela por arquivo, e o perfil já calculado fica salvo em JSON para abrir a página rápido.
- **Achados por regras, sem modelo de linguagem:** cada frase vem de um cálculo verificável em `processing.py`, então nada é inventado e os testes cobrem o texto gerado.
- **Só escreve o que é relevante:** correlações fracas e tendências sem histórico suficiente são descartadas, em vez de virar frase vazia.
- **Tipo só é aceito com 90% de conversão:** uma coluna numérica com um ou outro valor digitado errado continua numérica, e o valor inválido vira vazio em vez de transformar a coluna toda em texto.
- **Formato decimal decidido pela coluna:** `1.234` sozinho é ambíguo, então a presença de vírgula em qualquer valor da coluna define como ler os demais.
- **Histograma com a cauda agrupada:** valores acima do percentil 95 somam na última faixa, porque poucos extremos achatariam o restante.
- **Conta de demonstração somente leitura:** o acesso ocorre só pela rota de demonstração, sem senha utilizável. Alterações são recusadas com 403, e a conta é recriada se for excluída. Os e-mails `@datadesk.dev` são reservados.
- **Frontend sem framework:** a qualidade é garantida por ESLint, verificação de tipos com `tsc --checkJs`, Vitest com jsdom e Playwright. O backend usa ruff e mypy.

## Licença

Distribuído sob a licença [MIT](LICENSE). Copyright © 2026 Os autores do DataDesk.
