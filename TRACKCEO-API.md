# Integração TrackCEO — Pegasus

## O que estamos fazendo

O Pegasus é um painel operacional (React + Bun) para acompanhar veículos/equipes via GPS da TrackCEO.

- Backend em `server/trackceo.ts` atua como proxy seguro (credenciais ficam no `.env`, fora do navegador).
- Autenticação pela Open API: `GET https://api.trackceo.com/api/authorization`
- Assinatura: `md5(md5(senha) + time)` (hex minúsculo, conforme a doc oficial).
- Com o `access_token`, o painel consulta posição (`/api/track`), lista de dispositivos (`/api/device/list`) e histórico (`/api/playback`).

## Situação atual

| Item | Status |
|------|--------|
| Painel / modo demo | Funcionando |
| Credenciais no `.env` | `TRACKCEO_ACCOUNT=CGBMA` / `TRACKCEO_PASSWORD` |
| Login (`/api/user/validate`) | Válido (`result: 1`) |
| Geração de token | **Funcionando** — Open API liberada pela CGB (`code 0`, 7200 s) |
| `/api/track`, `/api/device/list`, `/api/user/list` | Funcionando |
| Descoberta de veículos | Conta + subcontas (recursivo, dedup por IMEI) |
| Painel ao vivo (`getTrackceoDashboard`) | **Em uso (prioritário)**: 355 veículos com posição real (365 aparelhos; ~10 nunca transmitiram) |

### Como a conta está organizada

Igual ao portal (CGB MA 1/365): a **CGBMA** (Distribuidor) tem 1 aparelho direto e a subconta
**`erberthpereira`** (Distribuidor) tem 364 — total **365**. `GERENCIAL` tem 0.
O cliente (`server/trackceo.ts`) consulta a conta e as subcontas reais, deduplicando por IMEI.

**Contas virtuais (`roletype 3`) são ignoradas:** elas só reagrupam aparelhos e algumas trazem
aparelhos de outros donos (~38), que o token da CGBMA não consegue consultar
(`10007 can't access to <IMEI>`). Antes de ignorá-las, a descoberta achava ~403 aparelhos.

### Comportamentos a conhecer

- **IMEI sem acesso (proteção):** se algum aparelho ainda for recusado em `/api/track`, o cliente
  divide o lote, ignora o IMEI e o lembra por 6 h (`data/cache/trackceo-unreachable.json`).
  Com as contas virtuais fora, isso não ocorre hoje.
- **Limite de taxa:** a API responde `Over TPS Limit`/`10009` se chamada rápido demais (ver abaixo, ~1 chamada/s).
- **Cache:** lista de aparelhos em memória e em `data/cache/trackceo-devices.json`
  (atualiza em segundo plano após 10 min; serve a lista antiga por até 24 h). IMEIs sem acesso ficam
  em `data/cache/trackceo-unreachable.json` por 6 h. Painel ao vivo com cache de 30 s no servidor.
  Primeira carga sem cache: ~4 s; depois: instantâneo.
- **Fonte ao vivo (prioridade):** `getPreferredDashboard` (`server/index.ts`) usa a Open API quando
  **não há dia escolhido** (`/api/dashboard` sem `?day=`). Com `?day=AAAA-MM-DD` usa o **histórico
  montado pela API** (abaixo). Se a Open API falhar, cai para o histórico e depois demo.
  O payload ao vivo leva `availableDays` do histórico para manter histórico e análises.
- **Percurso ao vivo:** `/api/vehicle-day?imei=<IMEI completo>` sem dia chama `/api/playback`
  de hoje (00:00 -03:00 até agora, paginando de 1000 em 1000) e calcula paradas
  (≥ 15 min num raio de 80 m), distância e tempo em movimento (`getLiveVehicleDay`).
- **Quilometragem (`/api/device/mileage`):** só aceita dias fechados (até 00:00 de hoje, -03:00),
  100 IMEIs por chamada. `GET /api/mileage?days=7` devolve km por dia e por aparelho; cada dia
  fechado é consultado uma única vez e fica em `data/cache/trackceo-mileage.json` (45 dias).
  Primeira chamada ~11 s, depois instantâneo. Hoje continua vindo do `todaymileage` do `/api/track`.
- **Aparelhos sem posição** (coordenadas 0,0, nunca transmitiram) não entram no painel (~10).
- **Ordem:** em movimento, parados, offline; mais recente primeiro.

### Interface

- Menu de período do mapa: "Hoje / 4 h / 1 h" + seção **Histórico** (dias do relatório). No
  histórico, o item **Ao vivo** volta à Open API.
- Alertas > Análise > Dia: opção **Hoje · ao vivo** (padrão) + dias do relatório.
- Card do veículo: faixa **Quilometragem · últimos 7 dias** (barras por dia e total), ao vivo e no histórico.
- Chip no topo mostra o progresso da montagem do histórico ("Histórico pela API · 12/12 (3/14) · 120/280 veículos").
- Análises de período/mês usam o histórico da API; combustível segue vindo do Ticketlog.

### Histórico pela API (substitui `route.xlsx` e `excess-speed.xlsx` do portal)

Desde 15/12/2026 o sistema **não importa mais relatórios do portal TrackCEO**. O histórico é
montado por `server/history.ts` a partir do `/api/playback` de cada veículo, um dia fechado por vez:

- **Arquivos:** `data/history/AAAA-MM-DD.json` (~2,5 MB/dia). Janela de **14 dias** fechados
  (`TRACKCEO_HISTORY_DAYS`); mantém até 60 dias. Só dias `complete` aparecem no painel.
- **Sincronização:** `server/trackceo-sync.ts` roda no boot e a cada 30 min (botão **Atualizar dados**).
  Do dia mais recente ao mais antigo, um veículo por vez, gravando o progresso a cada 25 veículos
  para retomar após reinício. Só consulta aparelhos que transmitiram no dia (último GPS ≥ início do
  dia). Primeira montagem dos 14 dias: **2 a 3 horas** (~25 veículos/min); depois só o dia novo (~11 min).
- **Limite de taxa da API (medido em 15/12/2026):** cada chamada leva ~200 ms e a API sustenta cerca
  de **1 chamada por segundo** (intervalo de 800 ms sem erros; 400 ms ou chamadas em paralelo causam
  `Over TPS Limit` e um bloqueio de alguns minutos). `apiGet` (`server/trackceo.ts`) usa um intervalo
  global de 900 ms que dobra ao receber o erro, e renova o token sozinho se for invalidado (cada
  novo token pedido por outro processo invalida o anterior; evite rodar scripts de teste em paralelo).
- **Segmentos:** cada intervalo entre pontos conta como "dirigindo" se velocidade ≥ 5 km/h,
  deslocamento ≥ 10 m e intervalo ≤ 10 min; o resto é estacionamento no último ponto. Paradas < 5 min
  fazem parte do deslocamento. Estacionamento que atravessa a meia-noite é reunido ao ler. O aparelho
  só transmite com frequência em movimento, por isso a regra é por intervalo (a por raio de 80 m
  inflava o tempo dirigindo por oscilação do GPS). Os trajetos guardam o **caminho real**
  simplificado (Douglas-Peucker, 12 m), mais fiel que o relatório do portal (só início/fim).
- **Distância:** a quilometragem da API (`/api/device/mileage`) substitui a soma dos segmentos.
  Na validação (14/12) bateu com o GPS: 18,4 x 18,4; 151,3 x 151,3; 204,5 x 205,0 km.
- **Excesso de velocidade:** calculado dos pontos, **acima de 80 km/h** (`TRACKCEO_SPEED_LIMIT_KMH`),
  mínimo de 2 pontos seguidos (ignora ruído). Gera o alerta "Excesso de velocidade" por veículo/dia
  (crítico a partir de 100 km/h). A Open API não tem relatório de excesso; os alarmes vieram vazios.
- **Hoje:** o dia corrente só existe no modo ao vivo (sem excesso de velocidade; entra no histórico
  quando o dia fecha).
- **Comparação com o relatório antigo (14/12, mesmos veículos):** o portal listava menos tempo
  "dirigindo" (ex.: SMM9C64 261 min x ~620 min pelos pontos); números de deslocamento mudam.
- Os arquivos `data/imports/route.xlsx` e `excess-speed.xlsx` não são mais lidos (pode apagar).
  O Ticketlog (`fuel-refills.xlsx`) continua sendo a fonte de combustível.

Doc oficial: https://gps.trackceo.com/api.jsp#API1

## Próximos passos

1. Análise do dia ao vivo ("Hoje") ainda não cruza cartão de combustível nem excesso de velocidade.
2. Conferir com a operação o limite de excesso de velocidade (80 km/h) e a regra de "dirigindo".
3. **Alarmes (`/api/alarm/list`) — não integrado:** testado em 15/12/2026 com 265 dos 365 aparelhos,
   14 dias: todas as respostas `code 0` e **nenhum alarme** (o restante bateu em `10009 Over TPS Limit`).
   Sem dados, não há o que mostrar. Para retomar: ver se o portal gera alarmes para algum veículo
   (Relatório > Alarmes) e, se gerar, passar o IMEI para testar; senão pedir à CGB para habilitar
   alarmes nos aparelhos/plataforma.
4. Ainda não usados: cercas virtuais e comandos.
5. **Distância pela API (aplicado):** o relatório importado subestimava a distância (em 14/12:
   17.553 km no relatório x 26.009 km na API). Conferindo 4 veículos com os pontos de GPS
   (`/api/playback`), a API bate (151,3 x 151,6; 149,1 x 149,3; 205,0 x 204,9 km). Desde 15/12/2026
   `loadRouteDashboard` e `getVehicleDayTrace` (`server/route-report.ts`) substituem a distância de
   cada veículo pela quilometragem da API (casando por placa) nos dias fechados; isso alimenta KPIs,
   consumo (km/L) e análises de período/mês. Sem dado da API (placa fora da lista, dia de hoje ou API
   fora do ar) mantém o valor do relatório, e o resultado parcial não é guardado em cache.
   O aquecimento no início do servidor consulta os dias do histórico (~14 dias, uma única vez).
   Cache das análises mudou para `v12`.
6. **Limite de taxa:** varreduras por IMEI (alarmes, playback) não cabem no ciclo de 45 s do painel;
   só o histórico em segundo plano as faz.

## Arquivos relevantes

- `server/trackceo.ts` — cliente da API (token, posição, aparelhos, quilometragem)
- `server/history.ts` — histórico de percursos e excesso de velocidade pelo `/api/playback`
- `server/trackceo-sync.ts` — agendador da montagem do histórico
- `.env` / `.env.example` — credenciais e lista de veículos
- `scripts/test-trackceo-token.mjs` — teste rápido de autenticação
- Doc oficial: https://gps.trackceo.com/api.jsp
- PDF recebido (`trackceo_API.pdf`) cobre só `/api/user/validate` (2.17 daquele documento), não a Open API.
- Programações das equipes (SGPO): `docs/integracao-sgpo-localizacoes.md`.
- Filtros por equipe (Gerência, Coordenador, Supervisor, Processo): vêm do cadastro de equipes, enviado como planilha `.xlsx` em Configurações (guardado em `teams/equipes.json` no armazenamento: `data/` local, Blob na Vercel). O Prefixo da planilha é casado com o nome de cada aparelho da TrackCEO.
