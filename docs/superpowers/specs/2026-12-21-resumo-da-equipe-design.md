# Resumo da equipe (botão i): desenho

**Situação:** aprovado em 21/12/2026.

## O que é e por quê

No painel de comparação de dias (`ComparePanel`), um botão **(i)** ao lado da placa abre um resumo dos dias escolhidos. Serve para responder, por equipe: quanto tempo andou, quantas vezes parou em posto e por quanto tempo, e **quantas horas extras a equipe gerou**.

## Regras

- **Horário de trabalho** (um só para todas as equipes, em um único lugar do código):
  - segunda a quinta: 07:00–12:00 e 14:00–17:30, ou seja, **8h30** por dia;
  - sexta: até 17:00, ou seja, **8h00**;
  - sábado, domingo e feriado: carga de 0h, então **toda a jornada é extra**.
- **Hora extra (escolha do usuário, opção B):** jornada do dia menos a carga do dia. Fica de fora até **10 minutos por dia** (tolerância da CLT); passando disso, conta tudo.
- **Jornada:** a que o sistema já calcula (`Workday.minutes`: da saída de onde dormiu até a chegada, sem almoço e sem descanso).
- **Dia ainda em andamento** (sem fim de jornada): mostra "em andamento" e não entra na soma de horas extras.
- **Deslocando:** jornada menos o tempo parado, a mesma conta da rosca de "Tempo do dia".
- **Paradas** (sem descanso e sem almoço), cada uma em uma só categoria, nesta ordem: posto, hotel, base, ponto de apoio e, por fim, campo.
- **Dia sem percurso:** "sem dados" e fora dos totais.
- É uma **estimativa feita pelo veículo**, não pelo ponto das pessoas. O painel avisa isso.

## O que aparece

Total dos dias: jornada, deslocando (e %), postos (vezes e tempo), almoço, ponto de apoio, campo, base e hotel, km e **horas extras**. Abaixo, uma linha por dia: jornada, deslocando, postos e extra.

## Fora do escopo

- Horário diferente por equipe, adicional de 50% ou 100%, ponto eletrônico.
- Mostrar o (i) na tela de um dia só (fica para depois).

## Abordagem

Cálculo puro em `src/map/day-insights.ts`, com testes, ligado ao `compareDays` (cada `DaySummary` ganha `insight`). A tela só exibe.
