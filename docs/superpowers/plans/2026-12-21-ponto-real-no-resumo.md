# Ponto real no resumo da equipe: plano

> Executar tarefa a tarefa, teste antes do código. Commits locais em português. **Nada é publicado sem autorização.**

**Spec:** `docs/superpowers/specs/2026-12-21-ponto-real-no-resumo-design.md`

**Repositórios:** Gerenciador em `C:\gerenciador-equipes` (testes: `.venv\Scripts\python -m pytest`); Pegasus em `C:\Pegasus` (`bun test`).

## Restrições globais
- Só leitura. Chave própria `INTEGRACAO_TOKEN_PEGASUS`, comparada em tempo constante; sem a variável a rota fica desligada (503).
- A resposta **não** pode ter nomes, chapas nem horários individuais.
- Extra por pessoa = `saldo` do Gerenciador acima da tolerância de 10 min (`ponto_regras.LIMITES["tolerancia_marcacao"]`); abaixo ou igual conta 0.
- O Pegasus não quebra se o Gerenciador estiver fora do ar.

## Review Focus
1. Chave ausente, errada ou a do outro sistema (`INTEGRACAO_TOKEN`): 503/401, sem tocar no banco.
2. Parâmetros inválidos (prefixo vazio, datas ruins, período maior que 45 dias): 400.
3. Dia sem nenhuma batida, equipe sem pessoas, saldo vazio: não aparece / não quebra.
4. Fim de semana (carga 0): todo o trabalhado é extra.
5. Dado pessoal: nenhum nome ou chapa na resposta.
6. Pegasus: Gerenciador fora do ar, resposta estragada ou equipe desconhecida: a janela abre igual, sem a linha do ponto.

### Tarefa 1: Gerenciador, rota `ponto-equipe` (`integracao_ponto.py`, `tests/test_integracao_ponto.py`, registro em `app.py`)
- Funções puras: `da_equipe(pessoas, prefixo)`, `calcular(pessoas, linhas, previstos, ausentes, de, ate)`, `validar_pedido(prefixo, de, ate)`, `montar_resposta(...)`.
- Rota `GET /api/integracao/ponto-equipe?prefixo=&de=&ate=` com a leitura do banco só depois de chave e parâmetros válidos.

### Tarefa 2: Pegasus, servidor (`server/gerenciador.ts`, `server/gerenciador.test.ts`, rota em `server/app.ts`)
- `fetchPontoEquipe(prefixo, de, ate)` com cache de 10 min, tempo limite de 8 s e retorno `{ ok: false }` em qualquer falha.
- Rota `GET /api/ponto-equipe?prefixo=&de=&ate=` (com o login do Pegasus); sem `GERENCIADOR_URL`/`GERENCIADOR_TOKEN` devolve `{ ok: false, motivo: "nao-configurado" }`.

### Tarefa 3: Pegasus, janela do (i) (`src/map/ponto-real.ts`, teste, `DayInsightsModal.tsx`, css)
- `pontoDoDia(resposta, day, gpsExtra)` e `pontoNoTotal(...)`: texto e estado por dia (`com-ponto`, `nao-carregado`, `sem-equipe`, `indisponivel`).
- A janela busca ao abrir e mostra o ponto ao lado do GPS.

### Tarefa 4: passo a passo das chaves (`docs/ponto-real-configuracao.md`) e verificação final.
