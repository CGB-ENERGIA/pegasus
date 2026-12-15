# Cadastra o acesso ao SGPO (somente leitura) no projeto do Vercel (produção) e, se você quiser,
# também no .env local.
#
# Rode na pasta do projeto, com a CLI logada no time CGB:
#   .\scripts\vercel-env-sgpo.ps1
#
# O token digitado não aparece na tela, não vai na linha de comando e não é salvo em disco além
# do .env local, que só é alterado se você responder "s". O .env não vai para o git.
$ErrorActionPreference = "Stop"

function Ler-Segredo([string]$rotulo) {
    $seguro = Read-Host $rotulo -AsSecureString
    $ponteiro = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringAuto($ponteiro) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ponteiro) }
}

function Definir([string]$nome, [string]$valor) {
    if ([string]::IsNullOrWhiteSpace($valor)) { throw "Valor vazio para $nome." }
    $tmp = [IO.Path]::GetTempFileName()
    try {
        [IO.File]::WriteAllText($tmp, $valor)   # sem quebra de linha no fim
        cmd /c "vercel env add $nome production --force < `"$tmp`"" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Falha ao cadastrar $nome." }
        Write-Host "ok (Vercel): $nome"
    }
    finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

$padrao = "https://sgpo.com.br/api/integracao/programacoes"
$url = Read-Host "Endereço da integração do SGPO [$padrao]"
if ([string]::IsNullOrWhiteSpace($url)) { $url = $padrao }
$token = Ler-Segredo "Token do SGPO (o que você recebeu do responsável)"

Definir "SGPO_URL" $url
Definir "SGPO_TOKEN" $token

$local = Read-Host "Gravar também no .env local? (s/n)"
if ($local -eq "s") {
    $arquivo = Join-Path (Get-Location) ".env"
    $linhas = @()
    if (Test-Path $arquivo) { $linhas = Get-Content $arquivo | Where-Object { $_ -notmatch "^SGPO_(URL|TOKEN)=" } }
    $linhas += "SGPO_URL=$url"
    $linhas += "SGPO_TOKEN=$token"
    Set-Content -Path $arquivo -Value $linhas -Encoding UTF8
    Write-Host "ok (local): .env atualizado"
}

Write-Host ""
Write-Host "Pronto. Publique de novo para valer no Vercel: vercel deploy --prod (ou git push)."
