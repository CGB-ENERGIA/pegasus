# Cadastra as variáveis de ambiente do Pegasus no projeto do Vercel (produção).
#
# Rode na pasta do projeto, depois de `vercel login` e `vercel link`:
#   ./scripts/vercel-env.ps1
#
# Os valores digitados não aparecem na tela, não vão na linha de comando e não são salvos em disco
# (cada valor passa por um arquivo temporário que é apagado logo em seguida).
$ErrorActionPreference = "Stop"

function Ler-Segredo([string]$rotulo) {
    $seguro = Read-Host $rotulo -AsSecureString
    $ponteiro = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringAuto($ponteiro) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ponteiro) }
}

function Aleatorio([int]$bytes) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return (($b | ForEach-Object { $_.ToString("x2") }) -join "")
}

function Definir([string]$nome, [string]$valor) {
    if ([string]::IsNullOrWhiteSpace($valor)) { throw "Valor vazio para $nome." }
    $tmp = [IO.Path]::GetTempFileName()
    try {
        [IO.File]::WriteAllText($tmp, $valor)   # sem quebra de linha no fim
        cmd /c "vercel env add $nome production --force < `"$tmp`"" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Falha ao cadastrar $nome." }
        Write-Host "ok: $nome"
    }
    finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

$conta = Read-Host "Conta da TrackCEO (ex.: CGBMA)"
$senhaTrack = Ler-Segredo "Senha da TrackCEO"
$senhaApp = Ler-Segredo "Senha de acesso ao Pegasus (a que as pessoas vão digitar para entrar)"

Definir "TRACKCEO_ACCOUNT" $conta
Definir "TRACKCEO_PASSWORD" $senhaTrack
Definir "APP_PASSWORD" $senhaApp
Definir "CRON_SECRET" (Aleatorio 24)       # o Vercel envia este segredo ao chamar a rotina agendada
Definir "SESSION_SECRET" (Aleatorio 32)    # assina o cookie de login

Write-Host ""
Write-Host "Variáveis cadastradas. Publique de novo para valerem: vercel deploy --prod"
