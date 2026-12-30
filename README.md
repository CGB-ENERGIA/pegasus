# Pegasus

Painel operacional para acompanhar veículos e equipes em campo pelo GPS da TrackCEO: mapa ao vivo,
percursos, paradas, quilometragem, excesso de velocidade e alertas.

React 19 + Vite no navegador; servidor Bun (`server/`) que guarda as credenciais e fala com a API
da TrackCEO. O navegador nunca vê senha nem token.

## Requisitos

- [Bun](https://bun.sh) 1.3 ou superior
- Node 20+ (só para o script do Ticket Log, que usa Playwright)

## Primeiros passos

```bash
bun install
cp .env.example .env     # preencha as credenciais (veja o arquivo)
bun run dev              # web em http://127.0.0.1:5173 e API em http://127.0.0.1:3001
```

Sem credenciais da TrackCEO o sistema abre em modo demonstrativo.

## Scripts

| Comando | O que faz |
|---|---|
| `bun run dev` | Front-end (Vite) e API juntos, com recarga automática |
| `bun run build` | Confere os tipos e gera `dist/` |
| `bun run start` | Servidor único: API **e** o `dist/` já construído |
| `bun test` | Testes |
| `bun run sync:ticketlog` | Baixa os abastecimentos do Ticket Log |
| `node scripts/test-trackceo-token.mjs` | Testa o login na Open API da TrackCEO |

## Como os dados chegam

- **Ao vivo:** posição de cada veículo direto da Open API (`/api/track`), com cache de 30 s.
- **Histórico:** montado pelo próprio sistema a partir do `/api/playback` de cada veículo, um dia
  fechado por vez, em `data/history/` (14 dias; a primeira montagem leva de 2 a 3 horas).
- **Quilometragem:** o hodômetro da TrackCEO (`/api/device/mileage`; hoje, `todaymileage`), conferido com o GPS.
  Quando vem zerado ou bem abaixo do percurso, vale o GPS (`src/map/travel.ts`).
- **Combustível:** Ticket Log (Sou Log), pela API ou por importação.
- **Programação das equipes:** SGPO (somente leitura), a cada 2 minutos; ver [docs/integracao-sgpo-localizacoes.md](docs/integracao-sgpo-localizacoes.md). Variáveis `SGPO_URL` e `SGPO_TOKEN`.

A API da TrackCEO sustenta cerca de 1 chamada por segundo; o código já respeita esse limite.
Detalhes, medições e decisões em [TRACKCEO-API.md](TRACKCEO-API.md).

## Pastas

| Pasta | Conteúdo |
|---|---|
| `src/` | Interface (React) |
| `server/` | API, cliente TrackCEO, histórico, sincronizações |
| `data/` | Dados da operação e cache. **Fora do git**; criada na primeira execução |
| `public/brand/` | Marcas (Pegasus e losango) |
| `docs/` | Desenhos e planos; integração com o SGPO |
| `DESIGN.md`, `PRODUCT.md` | Identidade visual e contexto do produto |

## Segurança

- `.env` e `data/` nunca vão para o git (veja `.gitignore`).
- **O sistema ainda não tem login.** Quem alcançar o endereço do servidor vê a frota e pode usar os
  endpoints de configuração. Não publique o servidor na internet sem uma camada de acesso (login do
  próprio sistema, VPN ou proteção na frente).

- **Tablet das equipes:** `GET /api/tablet/programacao?equipe=PREFIXO` devolve só as obras de hoje de uma
  equipe e usa a chave `TABLET_TOKEN` (cabeçalho `Authorization: Bearer`), que não abre mais nada. A chave
  vai dentro do aplicativo CGB Operação: trocá-la exige instalar uma versão nova nos tablets.

## Publicação no Vercel

O Pegasus roda inteiro no Vercel: interface estática, **uma função** (`api/server.ts`, runtime Bun)
para a API, um **Blob privado** para os dados e uma **rotina agendada** por minuto.

Como funciona lá:

- **Só a rotina agendada fala com a TrackCEO** (`/api/cron/sync`, a cada minuto, com `CRON_SECRET`).
  Ela grava a posição ao vivo, a quilometragem e continua a montagem do histórico de onde parou
  (uma trava impede duas rodadas juntas). As visitas só leem o que ela gravou, então nenhum acesso
  consome a cota da API (cerca de 1 chamada/s).
- **Login:** todas as rotas `/api/*` exigem a senha de `APP_PASSWORD` (cookie assinado de 7 dias).
  Sem `APP_PASSWORD` no Vercel, o sistema recusa todo acesso.
- **Dados:** histórico, caches e planilhas ficam no Blob privado (`server/storage.ts`). Localmente a
  mesma camada usa a pasta `data/`.
- **Ticket Log:** com `TICKETLOG_API_TOKEN` e `TICKETLOG_API_CLIENT`, a rotina agendada lê os abastecimentos de
  hoje e de ontem a cada 10 minutos, os dias que faltam desde 14/12/2026 e, uma vez por dia, os da última semana
  (cancelamentos). A API só aceita um dia por consulta. O que ela traz fica em `fuel/` e vale no lugar da planilha.
- **Sem a API:** o robô automático não roda no Vercel. Os abastecimentos entram por envio da planilha
  `.xlsx` em Configurações (em partes de 3 MB, por causa do limite de 4,5 MB por requisição).
- O runtime Bun das funções do Vercel está em beta.

### Passo a passo

```powershell
vercel login                      # com a conta que enxerga o time CGB
vercel switch                     # escolha o time CGB
vercel link --yes --project pegasus
vercel blob create-store pegasus-data --access private --yes
./scripts/vercel-env.ps1          # pergunta e cadastra senhas e segredos
./scripts/vercel-env-sgpo.ps1     # acesso ao SGPO (endereço e token)
vercel deploy --prod
```

Subir os dados já montados localmente (evita refazer as horas de histórico):

```powershell
vercel env pull .env.vercel --environment=production
bun --env-file=.env.vercel scripts/push-data.ts
Remove-Item .env.vercel
```

Para publicar a cada `git push`, conecte o repositório: `vercel git connect`.

### Servidor próprio (alternativa)

`bun run build && bun run start` serve a interface e a API na mesma porta, com processo contínuo e
a pasta `data/` em disco (inclui o robô do Sou Log).
