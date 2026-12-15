# Tela principal do Pegasus: mapa com filtros por equipe

Data: 15/12/2026. Status: implementado (branch `tela-principal`).

## Intenção

A operação quer bater o olho no mapa e responder, sem abrir nada: "quantos carros rodaram hoje, quantos
não rodaram, e onde estão os maiores deslocamentos e paradas", **filtrando por quem responde pela equipe**
(gerência, coordenação, supervisor) e pelo processo. O desenho do usuário (wireframe) é a referência:
mapa dominante, faixa fina no topo com filtros e contadores, menu lateral recolhível com rankings e camadas.

Quem usa: gestores, coordenadores, supervisores e despachantes (ver PRODUCT.md).

## Objetivos

- Tela principal com **mapa em tela cheia** e três filtros no topo: **Gerência/Coord.**, **Supervisor**,
  **Tipo** (= Processo: GSTC, GOMAN, GERE).
- Dois contadores no topo, **Rodaram** e **Não rodaram**, sempre refletindo os filtros.
- **Menu lateral recolhível** (direita) com: Maior deslocamento, Maior parada em posto, Maior parada em
  hotel (listas dos 10 maiores, também filtradas), e duas camadas ligáveis: Desvio de rota e
  Deslocamento almoço.
- Cada veículo do sistema passa a ter sua equipe (gerência, coordenador, supervisor, processo, base)
  a partir da planilha `equipes-2026-12-15.xlsx` (198 equipes).

## Fora de escopo

- Rotas planejadas das equipes e a regra de **Desvio de rota**: virão depois. A caixa existe no menu,
  **desligada, com a etiqueta "em breve"**.
- Editar equipes dentro do sistema (só se envia a planilha).
- Mudar as páginas Alertas, Análises, Histórico de rotas e Equipes e veículos.
- Redesenho específico para celular além de um comportamento responsivo básico.

## O que seria um fracasso (mesmo funcionando)

- Perder o que já existe na tela: card do veículo com reprodução do percurso, quilometragem dos 7 dias,
  seleção de dia (hoje/histórico), chip de sincronização do histórico, botão de atualizar.
- Filtro que esconde veículos sem o usuário perceber: sempre mostrar o que está filtrado e quantos
  aparecem.
- Deixar o mapa ao vivo mais lento.

## Restrições

- Visual conforme DESIGN.md (quase preto, branco suave, vinho Pegasus como destaque, verde-campo; amarelo só para avisos). Na construção, passar
  pela skill de design (impeccable).
- Dados vêm da API da TrackCEO (ao vivo e histórico pela API) e da planilha de equipes.
- A TrackCEO sustenta ~1 chamada/s: a tela não pode gerar chamadas novas por veículo.
- Hoje o arquivo principal (`src/App.tsx`) tem ~4.100 linhas e o estilo (`src/styles.css`) ~3.400.

## Abordagens consideradas

1. **Reescrever a tela principal em componentes novos** (escolhida pelo usuário). Barra de filtros,
   menu lateral e contadores em arquivos próprios, substituindo os 4 indicadores e o painel "Exceções".
   Reaproveita a lógica existente. Custo: mais trabalho; risco de esquecer algo da tela antiga (mitigado
   pela lista "fracasso" acima).
2. Ajustar a tela atual no lugar: menos mudança, mas piora o arquivo gigante e prende o layout ao estilo
   atual. Descartada.
3. Tela nova ao lado da antiga, trocando depois: seguro, porém duplica tudo. Descartada.

## Desenho

### Dados: cadastro de equipes

- A planilha tem as colunas Prefixo, Nome, Responsável, Supervisor, Coordenador, Gerência, Base, Processo,
  Status. Hierarquia: Gerência (4) → Coordenador (10) → Supervisor (21). Processos: GSTC 87, GOMAN 72, GERE 39.
- **Envio:** botão em Configurações ("Enviar planilha de equipes"). O servidor lê o `.xlsx` (biblioteca
  já usada), grava `data/equipes.json` e informa: data do envio, equipes lidas, equipes sem aparelho,
  aparelhos sem equipe. Substitui o cadastro inteiro a cada envio. (Minha escolha: único passo manual que
  sobra; se algum sistema exportar essa lista, automatizar depois.)
- **Cruzamento com o GPS:** o Prefixo normalizado (maiúsculas, só letras e números) precisa estar contido
  no nome normalizado do aparelho (ex.: `MA-SJC-E001M` em `UHW1C33 -MA-SJC-E001M- 64621`). Hoje: 175 das
  198 equipes casam, nenhuma de forma ambígua. Se um prefixo casar com mais de um aparelho, vale o que
  casar pelo trecho exato do nome; sem desempate, ninguém recebe a equipe e o caso aparece na lista de
  pendências em Configurações.
- Cada veículo do painel (ao vivo e histórico) ganha um campo `team` com esses dados. Equipe com Status
  "inativo" é ignorada.
- **Sem equipe:** os ~190 aparelhos que não estão na planilha (reservas, levantadores…) aparecem no mapa e
  nos contadores **só quando nenhum filtro está ativo**, marcados como "Sem equipe".

### Tela

```
┌───────────────────────────────────────────────────────────────────────────┐
│ [Gerência/Coord ▾] [Supervisor ▾] [Tipo ▾]     ● Rodaram 127  ● Não rodaram 132  Hoje ▾ │
│                                                                ┌─────────┐ │
│                       M A P A                                  │ Rankings│ │
│                  (ocupa toda a área)                           │  ▸ Maior desloc.   │
│                                                                │  ▸ Parada posto    │
│  [card do veículo + reprodução]                                │  ▸ Parada hotel    │
│                                                                │  ☐ Desvio (em breve)│
│                                                                │  ☐ Desloc. almoço  │
└────────────────────────────────────────────────────────────────┴─────────┘
```

- **Barra do topo:** os três filtros à esquerda; à direita os contadores e o seletor de dia
  ("Hoje" ou um dia do histórico). Mantém o chip de sincronização e o botão de atualizar, mais discretos.
- **Gerência/Coord.:** seletor em dois níveis (escolhe a Gerência e, se quiser, o Coordenador dela).
  **Supervisor** só lista quem pertence à seleção anterior; **Tipo** lista GSTC, GOMAN, GERE. "Todos" em
  cada um. Filtros ativos aparecem como etiquetas removíveis, e a seleção é lembrada entre visitas.
- **Contadores:** Rodaram = veículos filtrados que se moveram no dia pela regra atual do sistema
  (`src/map/movement.ts`); Não rodaram = o resto dos filtrados. Clicar numa pílula destaca esses veículos
  no mapa; clicar de novo desfaz.
- **Menu lateral:** recolhível por uma alça; aberto por padrão em tela larga. Cada ranking mostra os 10
  maiores **dos veículos filtrados**; clicar num item seleciona o veículo, leva o mapa até ele e abre o
  card com o percurso. As listas usam os cálculos que já existem (deslocamento, paradas em posto, paradas
  em hotel).
- **Camadas:** **Deslocamento almoço** desenha no mapa os trechos em movimento acima de **2 km** entre
  **11h e 14h** (minha escolha, fácil de trocar) e mostra a distância somada por equipe. Em dias do
  histórico vale para todos os veículos filtrados; no ao vivo, só para o veículo selecionado (o percurso
  de hoje só é baixado por veículo). **Desvio de rota:** desligada, "em breve".
- **O que sai da tela:** os 4 cartões de indicadores e o painel "Exceções". Os alertas continuam na página
  Alertas (sino no topo, com o contador).

### Visual

Segue DESIGN.md (identidade aplicada em 15/12/2026). Meu ponto de partida (o construtor decide o detalhe): pílula "Rodaram" com ponto verde-campo,
"Não rodaram" com ponto neutro (não é alarme, é informação); números grandes e legíveis a distância;
menu lateral como painel elevado sobre o mapa, com sombra sutil. Passar pela skill de design na construção e
conferir contraste, foco por teclado e o menu lateral recolhível acessível.

## Casos e erros

- Planilha ainda não enviada: filtros aparecem desativados com o aviso "Envie a planilha de equipes em
  Configurações"; contadores continuam valendo para todos os veículos.
- Filtro sem resultado: mensagem "Nenhum veículo nesta seleção" com botão para limpar filtros.
- Dia do histórico: filtros, contadores e rankings valem para o dia escolhido.
- API fora do ar: comportamento atual (cai para o histórico).

## Critério de sucesso

Ao abrir o sistema: mapa cheio, três filtros e dois contadores visíveis. Escolher uma Gerência recalcula
mapa, contadores e rankings de forma instantânea. Todas as 175 equipes casadas são filtráveis. Os
aparelhos sem equipe continuam visíveis sem filtro. Nada do que existia no card do veículo se perdeu.

## Decisões deixadas ao construtor

Larguras e animação do menu lateral; comportamento em telas estreitas (sugestão: filtros viram um botão
"Filtros" que abre um painel); estados de foco e rótulos de acessibilidade; nomes de arquivos e componentes.

## Minhas decisões (o usuário pode trocar)

1. A planilha é enviada por um botão em Configurações (não há automação).
2. Camada de almoço: movimento > 2 km entre 11h e 14h.
3. No ao vivo, a camada de almoço vale só para o veículo selecionado.
4. Aparelhos sem equipe só aparecem sem filtros ativos.
5. Equipes inativas são ignoradas.
6. Os alertas saem da tela principal e ficam só na página Alertas.
