# Ponto real no resumo da equipe: desenho

**Situação:** aguardando aprovação. Nada foi alterado em nenhum dos dois sistemas.

## O que é e por quê

Mostrar, na janela do botão (i) do Pegasus, as **horas extras reais pelo ponto** ao lado da estimativa do GPS, por dia. O ponto vem do **Gerenciador de Equipes** (`CGB-ENERGIA/gerenciador-equipes`). Serve para validar o GPS e achar dia estranho.

## Decisões do usuário

- **Lado a lado:** ponto e GPS aparecem juntos em cada dia (não substitui).
- O ponto entra no Gerenciador **por carga de planilha** (começou semanal; o usuário informou em 21/12 que passará a ser **diária**). O dado só vai até a última carga, e o dia de hoje tende a não ter ponto ainda.

## Como o Gerenciador guarda (já existente)

- Flask + Postgres (Neon). Batidas por pessoa e dia em `he_batidas` (`chapa`, `data`, `batidas`, `htrab`, `hbase`).
- Já calcula, por pessoa e dia, `trabalhado` e `saldo` (trabalhado menos o previsto do dia), com tolerância de 10 min (`ponto_regras.LIMITES`).
- Já tem rota de leitura para outros sistemas, protegida por chave (`/api/integracao/base-resumo`, `INTEGRACAO_TOKEN`).
- A equipe tem o mesmo código nos dois sistemas (ex.: `MA-BCB-O006M`).

## Desenho

**Gerenciador:** nova rota só de leitura `GET /api/integracao/ponto-equipe?prefixo=&de=&ate=`.
- Chave **própria do Pegasus** (`INTEGRACAO_TOKEN_PEGASUS`), separada da chave existente, para trocar uma sem afetar a outra. Sem a variável, a rota fica desligada.
- Devolve **só totais por equipe e dia, sem nomes nem horários individuais**: `pessoas_com_ponto`, `trabalhado_medio_min`, `extras_total_min` (soma dos saldos positivos acima da tolerância de 10 min) e `extras_medio_min` (por pessoa com ponto). Também `ultima_carga` e `ponto_ate` (último dia com batida).
- Composição = a atual da equipe (o Gerenciador não guarda a composição de dias passados).

**Pegasus:** o servidor consulta a rota com a chave guardada em variável de ambiente (`GERENCIADOR_URL`, `GERENCIADOR_TOKEN`), com cache de 10 minutos. O navegador nunca vê a chave. Se o Gerenciador não responder, a janela segue sem a linha do ponto.

**Na janela (i):**
- Em cada dia: "Ponto: +1h10 por pessoa · 5 pessoas" ao lado do "GPS: +1h22".
- Dia depois da última carga: "ponto ainda não carregado (último dia: 12/12)".
- Equipe sem correspondência no Gerenciador: não mostra a linha, sem erro.
- No topo: média por pessoa pelo ponto e o total em horas de todas as pessoas, ao lado do total do GPS.
- Um aviso explica que o ponto vale até a última carga.

## Fora do escopo

Lista por pessoa, composição histórica da equipe, automatizar a carga da planilha, editar qualquer dado.

## O que o usuário precisa fazer

Criar a mesma chave nas duas hospedagens (Gerenciador: `INTEGRACAO_TOKEN_PEGASUS`; Pegasus: `GERENCIADOR_TOKEN` e `GERENCIADOR_URL`). Eu nunca vejo a chave. A publicação dos dois sistemas só acontece com autorização.

## Verificação

Testes automáticos nos dois (pytest no Gerenciador, bun no Pegasus) com dados de exemplo; conferência visual da janela; só depois, com a chave criada, conferir com a equipe real.
