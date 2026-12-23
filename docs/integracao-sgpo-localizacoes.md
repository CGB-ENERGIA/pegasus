# Integração SGPO → Pegasus: programações das equipes

Estado: **implementada** (15/12/2026). Acesso somente leitura.

O Pegasus lê as programações das equipes no SGPO e mostra, no mapa e no card do veículo, as obras do
dia de cada equipe em ordem de horário. Essa é a base das rotas planejadas e, depois, da regra de
**Desvio de rota** (comparar o percurso executado com o planejado), que ainda depende de decisão da
operação.

## Como funciona

- **Servidor** (`server/sgpo.ts`): consulta a API do SGPO a cada 5 minutos, guarda um arquivo por dia
  (`sgpo/AAAA-MM-DD.json`, na pasta `data/` localmente e no Blob privado no Vercel) e pede só o que mudou
  (`alteradas_desde`). De hora em hora traz a janela inteira e troca cada dia pelo que o SGPO devolveu,
  porque `alteradas_desde` não avisa o que foi apagado nem o que mudou para uma data fora da janela.
  Se o SGPO falhar, ou responder vazio ou cortado, o que já estava guardado continua valendo.
- **Janela:** de ontem até 7 dias à frente.
- **Quem consulta:** a rotina agendada (cron no Vercel, uma vez por minuto, que só age a cada 5) ou o
  processo local. Os usuários só leem o que foi guardado.
- **Rota do Pegasus:** `GET /api/programacao?day=AAAA-MM-DD` (exige login) devolve as obras por equipe,
  já ordenadas, e liga cada equipe ao veículo. `GET /api/sgpo/status` mostra a última leitura.
- **Ligação equipe ↔ veículo:** pela equipe do **cadastro** do Pegasus (planilhas e Controle de equipes).
  O nome do aparelho (`UHW1C33 -MA-BCB-O001M- 64621`) só desempata dois veículos da mesma equipe e serve
  a quem não tem equipe no cadastro, porque ele não muda quando o veículo troca de equipe. Na dúvida,
  ninguém é ligado (a equipe continua listada como sem veículo).
- **Regras da lista:** ficam de fora `CANCELADA`, `CANCELAR` e `REPROGRAMAR` e toda programação que
  aponta para uma nova (`reprogramada_para_id`). Ordem: por horário (sem horário por último) e depois
  pelo `id`. Obra sem coordenada continua na lista e não ganha pino.
- **Interface:** botão **Programação** na barra do mapa (pinos numerados e linha tracejada por equipe;
  a equipe do veículo selecionado fica em destaque; o popup mostra ordem, horário, status, município,
  PEP e nota) e seção **Programação do dia** no card do veículo.

## Configuração

Duas variáveis de ambiente, só no servidor (nunca no navegador, no git ou em log):

| Variável | Valor |
|---|---|
| `SGPO_URL` | endereço da integração (`https://sgpo.com.br/api/integracao/programacoes`) |
| `SGPO_TOKEN` | token enviado pelo responsável do SGPO, por canal seguro |

No Vercel e no `.env` local, com `.\scripts\vercel-env-sgpo.ps1` (o token é digitado sem aparecer na
tela). Sem as variáveis o botão **Programação** fica desativado.

## A API do SGPO

`GET {SGPO_URL}` com o cabeçalho `X-Integracao-Token`.

| Parâmetro | Uso |
|---|---|
| `data` | um dia |
| `de` e `ate` | intervalo (até 31 dias) |
| `equipe` | só uma equipe (prefixo exato) |
| `status` | só um status |
| `alteradas_desde` | só o que mudou depois do instante (sem fuso vale Brasília) |

Resposta: `programacoes[]` com `id`, `data`, `horario` (`HH:mm` ou nulo), `periodo`, `status`, `tipo`,
`categoria` (`obra`, `custeio`, `pla`, `eme`), `equipe`, `pep`, `nota`, `municipio`, `alimentador`,
`localizacao` (`latitude`, `longitude`, `origem`; nula sem coordenada), `pgs[]` (`codigo`, `latitude`,
`longitude`), `reprogramada_para_id` e `atualizado_em`; mais `total` e `truncado` (mais de 5.000
resultados).

Status: `PROGRAMADA`, `ANDAMENTO`, `CONCLUIDA`, `OBRA_CONCLUIDA`, `REPROGRAMAR`, `CANCELADA`,
`CANCELAR`, `INCIDENTE`. Uma programação reprogramada ganha **id novo**; a antiga fica `REPROGRAMAR`.

Limites: 120 chamadas por minuto. Códigos: `401` token errado, `429` muitas chamadas, `503`
integração desativada, `400` parâmetro inválido.

**Não vem, de propósito:** nome, telefone, endereço e instalação de clientes; valores em R$;
observações; anexos. O Pegasus não pede nem guarda nada disso.

## Se o token vazar

Avise o responsável pelo SGPO: o token é trocado no servidor deles e o novo chega pelo mesmo canal
seguro. Depois refaça o cadastro com `.\scripts\vercel-env-sgpo.ps1`.

## Próximo passo

**Desvio de rota:** distância do percurso executado até a rota planejada, acima de um limite a definir
com a operação. A rota planejada de cada equipe já está disponível em `/api/programacao`.
