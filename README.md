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
- **Quilometragem:** `/api/device/mileage`, que substitui a soma dos trechos.
- **Combustível:** Ticket Log (Sou Log), por importação.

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

## Publicação

### Vercel (somente a interface)

O `vercel.json` publica o front-end (`bun run build` → `dist/`). O servidor **não roda no Vercel**:
ele é um processo contínuo, grava em disco (`data/`), monta o histórico por horas em segundo plano
e usa um navegador automatizado para o Ticket Log. Hospede o servidor num serviço de processo
contínuo com disco persistente e aponte o front-end para ele:

1. Suba o servidor (`bun run start`, porta `PORT`) com as variáveis do `.env.example` e um volume
   persistente montado em `data/`.
2. Defina `APP_ORIGIN` com o endereço do site no Vercel.
3. No `vercel.json`, acrescente antes da regra existente:
   `{ "source": "/api/:path*", "destination": "https://ENDERECO-DO-SERVIDOR/api/:path*" }`
4. Ative a proteção de acesso do Vercel (ou um login) antes de divulgar o endereço.

### Servidor único

`bun run build && bun run start` serve a interface e a API na mesma porta.
