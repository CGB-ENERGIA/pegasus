# Cria a chave do tablet das equipes (CGB Operação), guarda no arquivo que o aplicativo lê ao ser montado
# e cadastra como TABLET_TOKEN no projeto do Vercel (produção).
#
# Rode na pasta do projeto, com a CLI logada no time CGB:
#   .\scripts\vercel-env-tablet.ps1
#
# A chave não aparece na tela. Se o arquivo do tablet já tem uma, ela é reaproveitada: trocar a chave
# deixa sem programação os tablets que ainda têm a versão antiga do aplicativo.
param([string]$ArquivoTablet = "C:\cgb-operacao\.env.tablet")
$ErrorActionPreference = "Stop"

# Antes de criar qualquer coisa: esta conta enxerga o projeto?
cmd /c "vercel env ls production >nul 2>&1"
if ($LASTEXITCODE -ne 0) { throw "Sem acesso ao projeto no Vercel. Rode 'vercel login' com a conta do time CGB e tente de novo." }

$texto = ""
if (Test-Path $ArquivoTablet) { $texto = [IO.File]::ReadAllText($ArquivoTablet) }
$chave = [regex]::Match($texto, '(?m)^PEGASUS_TABLET_CHAVE=([^\r\n]+)').Groups[1].Value.Trim()
$url = [regex]::Match($texto, '(?m)^PEGASUS_URL=([^\r\n]+)').Groups[1].Value.Trim()

if ($chave.Length -lt 32) {
    $bytes = New-Object byte[] 36
    $sorteio = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $sorteio.GetBytes($bytes) } finally { $sorteio.Dispose() }
    $chave = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_")
}
while ($url -notmatch '^https://[^/\s]+$') {
    $padrao = "https://pegasus-lake.vercel.app"
    $url = (Read-Host "Endereço do Pegasus em produção [$padrao]").Trim().TrimEnd("/")
    if (-not $url) { $url = $padrao }
}

# O arquivo vem primeiro: se o cadastro falhar, rodar de novo usa a mesma chave.
[IO.File]::WriteAllText($ArquivoTablet, "PEGASUS_URL=$url`r`nPEGASUS_TABLET_CHAVE=$chave`r`n")
Write-Host "ok (tablet): $ArquivoTablet"

$tmp = [IO.Path]::GetTempFileName()
try {
    [IO.File]::WriteAllText($tmp, $chave)   # sem quebra de linha no fim
    cmd /c "vercel env add TABLET_TOKEN production --force < `"$tmp`"" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Falha ao cadastrar TABLET_TOKEN." }
    Write-Host "ok (Vercel): TABLET_TOKEN"
}
finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }

Write-Host ""
Write-Host "Pronto. A chave passa a valer na próxima publicação do Pegasus."
