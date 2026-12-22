# Ponto real no Pegasus: como ligar

O Pegasus busca o ponto no **Gerenciador de Equipes** com uma chave que só os dois servidores conhecem. Sem a chave, o Pegasus funciona normalmente, só sem a linha do ponto.

## 1. Criar a chave

No PowerShell:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

Copie o resultado. **Não cole em conversa nem em arquivo do projeto.**

## 2. Gerenciador de Equipes (publicar primeiro)

Vercel → projeto **gerenciador-equipes** → Settings → Environment Variables:

| Nome | Valor |
|---|---|
| `INTEGRACAO_TOKEN_PEGASUS` | a chave do passo 1 |

Depois, publique o Gerenciador (o código novo já está pronto) para a variável valer.

## 3. Pegasus

Vercel → projeto **pegasus** → Settings → Environment Variables:

| Nome | Valor |
|---|---|
| `GERENCIADOR_URL` | `https://gerenciador-equipes-snowy.vercel.app` |
| `GERENCIADOR_TOKEN` | a mesma chave do passo 1 |

Depois, publique o Pegasus.

## 4. No seu computador (só para testar localmente)

No arquivo `.env` do Pegasus, acrescente as mesmas duas linhas `GERENCIADOR_URL` e `GERENCIADOR_TOKEN`.

## Como saber se funcionou

Abra o (i) de uma equipe. Nos dias que já têm ponto aparece, embaixo de cada dia, algo como
"Ponto: +1h10 por pessoa · 5 pessoas". Os dias depois da última carga da planilha mostram
"Ponto ainda não carregado".

Em "Hora extra por pessoa", na mesma janela, aparece quanto cada um gerou em cada dia, com entrada e
saída. Os nomes só são buscados quando alguém abre essa visão, e quem tem a senha do Pegasus os vê.
Essa visão usa a rota `ponto-pessoas`: publique o Gerenciador antes do Pegasus.

## Para trocar a chave

Crie outra, troque nos dois projetos e publique os dois. A chave do módulo Horas Extras
(`INTEGRACAO_TOKEN`) é outra e não é afetada.
