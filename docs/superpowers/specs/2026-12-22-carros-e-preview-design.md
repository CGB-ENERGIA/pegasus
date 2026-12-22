# Carros, movimento e preview 3D

Aprovado em 22/12/2026.

## Intenção
O mapa deve parecer vivo e dizer, sem clicar, que tipo de veículo é cada um. Qualquer ponto pode ser visto de perto.

## Regras
- Uma silhueta por tipo da planilha de frota: moto, leve, picape, caminhão/carreta, munck, SKY, oficina. A cor da carroceria continua sendo a situação.
- O carro desliza entre sinais reais, pelo mesmo caminho do rastro. Nunca à frente do último sinal. Buraco de mais de 5 min ou salto impossível: vai direto.
- Um anel curto quando começa a andar ou para. Movimento reduzido: sem deslize, sem anel, sem giro.
- Botão direito abre uma janela: "Marcar ponto" (régua) e "Ver em preview".
- Preview: janela com satélite inclinado, relevo e veículos em volume; gira devagar e a escolha de girar fica lembrada. Sobre um veículo, a câmera o acompanha.
- "Ver na rua" abre o Street View em outra aba. A coordenada só vai ao Google com o clique.

## Abordagens do preview
- **3D dentro do Pegasus (escolhida):** funciona em qualquer ponto, sem chave.
- Street View embutido: exige chave com cobrança e falta foto no interior.

## Construção
- `src/map/vehicle-shape.ts`, `vehicle-icon.ts`: tipo e desenho visto de cima.
- `src/map/glide.ts`: posição mostrada a cada instante (sem mapa, testado).
- `src/map/preview/*`: o que há por perto (testado), modelos e cena.
- `src/components/MapContextMenu.tsx`, `MapPreview.tsx`: as janelas. O 3D só é baixado ao abrir o preview.

## Segunda etapa: cidade, caminhada e rota (22/12/2026)
- Pedido: girar e andar pelo lugar, estradas e casas desenhadas, reproduzir a rota em 3D.
- Casas: contornos da Overture (Google, Microsoft, OpenStreetMap). O OpenStreetMap sozinho não tem casas nas cidades das bases. A edição atual é lida do catálogo, porque as antigas saem do ar. Altura estimada pela área.
- Ruas: OpenFreeMap. Uma camada por largura; largura misturada a propriedade da rua faz a estrada afinar ao longe.
- Rota: sinais a ~285 m um do outro cortariam quarteirões; o percurso é encaixado nas ruas no navegador, sem mandar a rota para fora.
- Se uma dessas fontes falhar, o preview continua com a foto, e a rota com o traçado do GPS.
