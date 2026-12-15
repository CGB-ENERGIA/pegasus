---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

Surface: painel operacional principal
Mode: Operate

Audience: gestores de operação, despachantes, supervisores e gestores de indicadores.
Job: acompanhar equipes e veículos durante o turno, localizar paradas prolongadas, desvios e rotas repetidas, e abrir o detalhe certo sem perder o contexto do mapa.
Primary task: identificar uma exceção, reconhecer a equipe afetada e inspecionar seu percurso.
Content: dados Trackceo em tempo real e histórico; enquanto não houver credenciais, dados demonstrativos claramente identificados.
Constraints: credenciais apenas no backend Bun; interface responsiva, operável por teclado e sem depender apenas de cor.

## Direction contract

THESIS: A cidade funciona como uma superfície de trabalho: rotas são faixas executadas e exceções são intervenções que pedem ação. Recusa o dashboard genérico de cartões iguais cercando um mapa pequeno.

OWN-WORLD: Casca quase preta (leve tom de vinho), áreas de trabalho em cinza neutro escuro, texto branco suave, vinho Pegasus para ação e seleção (amarelo só para avisos) e ciano topográfico para dados selecionados. Cantos contidos, linhas finas e densidade operacional; nenhuma textura ornamental.

STORY: O usuário vê primeiro o estado do turno, reconhece no mapa onde as equipes estão e encontra à direita as exceções ordenadas por consequência. Selecionar uma equipe acende seu percurso, preserva o restante como contexto e abre métricas e eventos daquele veículo.

FIRST VIEWPORT: Navegação compacta à esquerda, cabeçalho com recorte temporal e estado da fonte, faixa curta de quatro indicadores no topo, mapa ocupando a maior área central e fila de exceções à direita. A interação assinatura é o percurso selecionado sendo “repintado” no mapa, enquanto trechos repetidos aparecem como faixas paralelas.

FORM: Plano de obras urbanas, quinta direção da lista ordenada. seed:02ba324cb9823a57

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
