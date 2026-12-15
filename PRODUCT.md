# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React com Bun, solicitado pelo usuário. Backend Bun atua como proxy seguro para a API Trackceo e mantém as credenciais fora do navegador.

## Users

Uso misto entre gestores de operação, despachantes, supervisores de equipes em campo e gestores que acompanham indicadores.

## Product Purpose

Centralizar o acompanhamento de veículos e equipes via GPS em tempo real. O produto deve tornar visíveis a roteirização executada, o tempo em movimento e parado, rotas repetidas e exceções operacionais, ajudando a operação a agir durante o turno e analisar o histórico depois.

## Positioning

Transforma os pontos GPS da Trackceo em leitura operacional de equipes: situação atual, percurso, paradas, recorrência de rotas e desvios, em vez de mostrar apenas marcadores no mapa.

## Operating Context

O painel será usado ao longo do expediente para acompanhar várias equipes e veículos, identificar paradas prolongadas ou desvios de rota e consultar o histórico de deslocamento. A primeira entrega prioriza mapa ao vivo, rotas, tempo parado e alertas de exceção.

## Capabilities and Constraints

- Integração com a API aberta da Trackceo.
- Posição atual consultada por IMEI, em lotes de até 100 dispositivos.
- Histórico consultado por veículo e intervalo, com paginação de até 1.000 pontos por resposta.
- Credenciais Trackceo fornecidas ao backend Bun por variáveis de ambiente.
- A autenticação e a assinatura derivada da senha nunca são expostas ao React.
- O sistema deve funcionar em modo demonstrativo quando as credenciais ainda não estiverem configuradas.
- Futuras métricas incluem rotas repetidas e outros indicadores operacionais; seus critérios exatos ainda serão definidos com dados reais.

## Brand Commitments

A identidade visual do sistema (enviada pelo usuário em 15/12/2026) é um Pegasus branco em estilo geométrico (low-poly) sobre preto e um losango em tons de vinho (`#b82054`, `#a0183c`, `#7c1428`). O vinho é a cor de marca e substitui o amarelo anterior como destaque; o amarelo fica só para avisos. As marcas estão em `public/brand/`. A identidade da Trackceo continua sendo só referência de integração, não do visual.

## Evidence on Hand

- Captura da tela de acesso Trackceo (referência visual de contexto, fora do repositório).
- Documentação pública da API Trackceo em `https://gps.trackceo.com/api.jsp`.
- Ainda não há credenciais, IMEIs, nomes reais de equipes, metas, zonas ou regras de alerta no projeto. Dados demonstrativos devem ser identificados como simulação.

## Product Principles

- Expor exceções antes que virem relatório tardio.
- Resumir deslocamento em decisões, não apenas em pontos no mapa.
- Permitir leitura rápida de muitas equipes sem perder o detalhe por veículo.
- Manter credenciais e autenticação fora do cliente.
- Distinguir claramente dados reais de dados demonstrativos.

## Accessibility & Inclusion

O painel deve ser operável por teclado, manter contraste adequado e não depender apenas de cor para comunicar estados.
