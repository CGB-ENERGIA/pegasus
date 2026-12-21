# Resumo da equipe (botão i): plano

> Executar tarefa a tarefa, com teste antes do código (`bun test`). Commits locais em português, sem publicar.

**Spec:** `docs/superpowers/specs/2026-12-21-resumo-da-equipe-design.md`

## Restrições globais
- Não mudar o que já existe no painel nem nas outras telas.
- Textos em português; tempo no formato `formatWorkdayDuration` ("10h37").
- Horário de trabalho, tolerância e feriados só em `day-insights.ts`.

## Review Focus
1. Dia sem jornada, jornada em andamento e dia sem percurso não quebram nem entram na soma.
2. Fim de semana e feriado: toda a jornada é extra.
3. Tolerância: exatamente 10 min não conta, 11 min conta os 11.
4. Parada marcada como posto e base ao mesmo tempo não conta em dobro.
5. Painel estreito e rolagem: o (i) abre sem cortar e fecha com Esc ou ao clicar no (i) de novo.

### Tarefa 1: cálculo (`src/map/day-insights.ts` e `day-insights.test.ts`)
- `scheduledMinutes(day: string): number` e `overtimeMinutes(day: string, workedMinutes: number): number`.
- `insightOfDay(trace: { day; stops; workday; distanceKm }): DayInsight` e `totalInsights(days: DayInsight[]): PeriodInsight`.
- Testes: `scheduledMinutes` (qui 510, sex 480, sáb/dom/feriado 0), tolerância (510+10 → 0; 510+11 → 11), fim de semana, dia em andamento (`overtime` nulo), parada posto+base conta uma vez, dia sem jornada.

### Tarefa 2: ligar ao `compareDays` (`src/map/day-compare.ts` e seu teste)
- `DaySummary.insight: DayInsight`. Teste: o `insight` de um dia típico bate com o esperado.

### Tarefa 3: tela (`src/components/DayCompare.tsx`, `day-compare.css`)
- Botão (i) ao lado da placa (`aria-expanded`, `aria-controls`), cartão com totais e tabela por dia, aviso de estimativa, fecha com Esc ou ao clicar no (i) de novo.
- Verificar: `bunx tsc --noEmit`, `bun test`, `bun run build` e captura de tela do painel.
