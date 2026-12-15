# Integração SGPO → Pegasus: localizações das programações em tempo real

Data: 15/12/2026. Status: **proposta, nada testado**. Não tive acesso ao SGPO; tudo abaixo vem de uma
captura de tela da página `sgpo.com.br/programacao` e precisa ser confirmado com quem mantém o sistema.

## 1. Para que serve

O próximo passo do Pegasus são as **rotas das equipes** (e, com elas, a camada **Desvio de rota** da tela
principal, hoje "em breve"). O SGPO já tem o que falta: a programação de cada equipe, com a obra, o dia, o
horário e a localização. A integração faz o Pegasus ler essas programações e mostrar no mapa:

- os pontos de obra do dia, por equipe;
- a rota planejada (obras em ordem de horário);
- depois, a comparação entre o planejado (SGPO) e o executado (GPS da TrackCEO), que é o desvio de rota.

## 2. O que a tela do SGPO mostra (observado na captura)

**Programação** (janela "ID …"):

| Campo | Exemplo (formato) | Serve para |
|---|---|---|
| ID da programação | número de 7 dígitos | chave única |
| Tipo de programação | OBRA | filtrar |
| PEP | `MA-2600412MEL1.3.0001` | identificar a obra |
| Nota | número de 9 dígitos | identificar a obra |
| Alimentador | (pode vir vazio) | contexto |
| **Localização** | botão "LOCALIZAÇÃO" | **ponto da obra** |
| Município | SANTA INES | contexto / plano B de localização |
| Dados da obra | acesso de caminhão, poda, projeto alterado (SIM/NÃO) | contexto |
| **Equipe(s)** | `MA-BCB-O001M` | **chave de ligação com a equipe** |
| Data / Horário | 16/12, `--:--` | ordem da rota |
| Período | INTEGRAL | contexto |
| Status | PROGRAMADA | filtrar (ex.: ignorar canceladas) |
| Coordenadas dos PGs | contador; "Nenhum PG cadastrado ainda" | **pontos adicionais da obra** |

**Clientes da obra** (painel à direita): cada cliente tem Município, Bairro, Complemento, Referência e um
botão **"Abrir no mapa"** (Localização). Os campos de custo, telefone, protocolo e instalação **não são
necessários** para o Pegasus e não devem ser trazidos.

**Grade semanal** (ao fundo): uma coluna por equipe (`MA-BCB-O001M`, `MA-BCB-O002M`…) com a programação do dia
e os totais da semana.

**Ponto-chave:** o nome da equipe no SGPO (`MA-BCB-O001M`) tem o mesmo formato do **Prefixo** da planilha
de equipes do Pegasus. É por ele que a programação se liga ao veículo, à gerência e ao supervisor.

## 3. Dados que o Pegasus precisa receber

Por programação, no mínimo:

```
id              identificador estável da programação
equipe          prefixo da equipe (ex.: MA-BCB-O001M); pode haver mais de uma equipe
data            AAAA-MM-DD
horario         HH:mm ou vazio
periodo         ex.: INTEGRAL
status          ex.: PROGRAMADA
tipo            ex.: OBRA
pep, nota       identificação da obra
municipio       texto
localizacao     { latitude, longitude } da obra, quando existir
pgs             lista de { latitude, longitude } (pontos da obra), quando existirem
atualizadoEm    instante da última alteração (para sincronizar só o que mudou)
```

Opcional (só se for pedido): localização de cada cliente da obra (latitude/longitude, sem nome nem telefone).

## 4. Como obter os dados (do melhor para o pior caminho)

1. **API ou endpoint do próprio SGPO (preferido).** Pedir à equipe que mantém o sistema um endpoint
   somente leitura que liste programações por data (e equipe), com credencial de serviço. É estável, rápido e
   autorizado.
2. **Consulta ou exportação agendada do banco (somente leitura).** Se não houver API: uma visão (view) ou um
   arquivo atualizado a cada poucos minutos num local combinado.
3. **Aviso ativo (webhook).** O SGPO avisa o Pegasus quando uma programação muda. Bom para tempo real, mas
   exige mudança no SGPO.
4. **Último recurso: ler a própria página com uma conta de serviço.** Frágil (quebra se a tela mudar) e só com
   autorização por escrito de quem administra o SGPO. Não fazer sem essa aprovação.

**Sobre as coordenadas:** os botões "LOCALIZAÇÃO" e "Abrir no mapa" provavelmente abrem um link de mapa. Se o
link carrega latitude e longitude, é dali que as coordenadas saem; confirmar o formato. A captura mostra uma
obra com **"Nenhum PG cadastrado ainda"**, então haverá obras sem coordenada: tratar como "sem localização" e,
no máximo, usar o município como aproximação (sem desenhar ponto exato).

## 5. Perguntas para quem mantém o SGPO

1. Existe API, banco acessível ou exportação? Há documentação?
2. Como é a autenticação (token, usuário de serviço, SSO)? Quem autoriza o acesso do Pegasus?
3. Como listar as programações de um dia (e de uma equipe)? Existe filtro por data e status?
4. Qual a frequência de atualização aceitável (a cada 1, 5 ou 15 minutos)? Há limite de requisições?
5. Onde ficam as coordenadas: na obra, nos PGs ou em cada cliente? Em que formato (latitude/longitude,
   UTM, link de mapa)?
6. Quais são todos os valores de **Status** e de **Tipo de programação**?
7. Uma programação pode ter várias equipes? O horário vem sempre preenchido?
8. É possível consultar dias passados (para comparar planejado com executado)?
9. O identificador da programação é estável quando ela é reprogramada?

## 6. Como o Pegasus vai consumir

- **Servidor:** novo módulo `server/sgpo.ts`. Lê as programações a cada N minutos (sugestão: 5), guarda em
  memória e em `data/cache/sgpo-programacao.json`, e mantém a última leitura boa se o SGPO cair.
- **Segredos:** endereço e credencial em variáveis de ambiente (`SGPO_URL`, `SGPO_TOKEN`), no `.env`, nunca
  no navegador.
- **Endpoint do Pegasus:** `GET /api/programacao?day=AAAA-MM-DD` devolve as programações agrupadas por equipe,
  já ligadas ao cadastro de equipes (mesma função de normalização de prefixo de `server/teams.ts`).
- **Mapa:** pinos das obras do dia por equipe; linha da rota planejada na ordem do horário (obras sem horário
  seguem a ordem de chegada do SGPO e são marcadas como "ordem estimada").
- **Desvio de rota (depois):** distância do percurso executado até a rota planejada, acima de um limite a definir
  com a operação. A regra fica para a etapa de rotas.
- **Privacidade:** trazer só o necessário (identificação da obra, localização, data, horário, status). Sem custo,
  telefone, nome ou endereço completo de cliente.
- **Limite da TrackCEO não muda:** esta integração não chama a TrackCEO.

## 7. Como saber que funcionou

- Para um dia com programação, o Pegasus lista as mesmas obras por equipe que o SGPO.
- Uma obra alterada no SGPO aparece alterada no Pegasus dentro do intervalo combinado.
- Obra sem coordenada aparece como "sem localização", sem derrubar nada.
- SGPO fora do ar: o Pegasus mostra a última leitura e avisa que está desatualizada.
- A equipe do SGPO (`MA-BCB-O001M`) casa com o prefixo da planilha em pelo menos 95% das programações do dia
  (as que não casarem aparecem numa lista de pendências).

## 8. Riscos

- **Acesso não autorizado ou instável** se for por leitura de página: por isso é o último recurso.
- **Mudança de layout ou de campos** no SGPO: um contrato de dados combinado evita quebrar sem aviso.
- **Coordenadas ausentes ou em formatos diferentes** (obra, PG, cliente): confirmar na pergunta 5.
- **Dados pessoais de clientes** na resposta: pedir só os campos da seção 3.

## 9. Próximos passos

1. Responder às perguntas da seção 5 com quem mantém o SGPO (ou me passar a documentação/exemplo de resposta).
2. Com um exemplo real de resposta (JSON ou arquivo), eu ajusto esta proposta e escrevo o plano de
   implementação, com testes sobre esse exemplo.
3. Depois, definir a regra de **Desvio de rota** com a operação.
