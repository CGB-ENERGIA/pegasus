# Login "A Decolagem"

Aprovado em 22/12/2026. Substitui o cartão simples de senha por uma cena 3D ao vivo.

## Intenção
A entrada do Pegasus deve impressionar e parecer parte do sistema: a marca monta-se a partir das luzes da cidade e leva a pessoa para dentro do mapa.

## Regras
- Senha única, mesma API (`/api/auth/*`). Nada muda no servidor.
- O campo funciona desde o primeiro instante; nenhuma animação bloqueia quem quer entrar. Clique ou tecla pula a entrada no mapa.
- Abertura completa (~3 s) só na primeira visita do aparelho; depois ~1 s.
- Login sempre noturno; o sistema abre no tema escolhido pela pessoa.
- 3D carregado só no login. Celular e máquina fraca recebem versão leve. Sem WebGL2 ou com movimento reduzido: versão parada com a mesma composição.
- Sem som. Erro sempre em texto, não só em animação.

## Momentos
1. Abertura: cidade à noite, rastros de luz vinho; as facetas sobem das ruas e montam o Pegasus.
2. Espera: flutua, bate as asas; luz e câmera seguem o mouse.
3. Digitando: cada caractere acende uma das 8 facetas do losango (depois da oitava, todas pulsam).
4. Senha errada: facetas se soltam e se remontam, o losango apaga, a mensagem aparece.
5. Senha certa: o losango abre, o Pegasus atravessa o centro e a câmera sai dentro do sistema já montado atrás.

## Abordagens
- **3D ao vivo, Three.js (escolhida):** nítido em qualquer tela, reage à senha, ao erro e ao mouse.
- Vídeo gerado: 720p e sem reação. Fica para divulgação.
- Híbrido: mais pesado e o fundo destoa do 3D.

## Construção
- `src/auth/scene/pegasus-mesh.ts`: facetas do logo com profundidade.
- `src/auth/scene/choreography.ts`: tempos, qualidade e encaixe na tela, sem Three.js, testado.
- `src/auth/scene/*`: cidade, Pegasus, losango, brilho e orquestração.
- `src/auth/LoginScreen.tsx`: formulário e versão parada. O CSS define onde o Pegasus e o losango ficam; a cena mede esses elementos.
- O centro do losango é um recorte transparente do canvas: o sistema real aparece por trás dele.
