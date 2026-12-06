param(
    [string]$ToolsPath = (Join-Path $env:LOCALAPPDATA 'ShimmerOS\android-toolchain')
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$toolsRoot = [System.IO.Path]::GetFullPath($ToolsPath)
$downloads = Join-Path $toolsRoot 'downloads'
$sdkRoot = Join-Path $toolsRoot 'sdk'
$jdkRoot = Join-Path $toolsRoot 'jdk-21.0.13+9'
New-Item -ItemType Directory -Force -Path $downloads, $sdkRoot | Out-Null

function Get-VerifiedArchive {
    param([string]$Url, [string]$Name, [string]$Hash, [string]$Algorithm = 'SHA256')
    $archive = Join-Path $downloads $Name
    if (!(Test-Path $archive) -or (Get-FileHash $archive -Algorithm $Algorithm).Hash -ne $Hash) {
        Write-Host "Downloading $Name..."
        & curl.exe --fail --location --silent --show-error --retry 3 --connect-timeout 30 --output $archive $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $Name" }
    }
    if ((Get-FileHash $archive -Algorithm $Algorithm).Hash -ne $Hash) {
        throw "Checksum mismatch: $Name"
    }
    return $archive
}

if (!(Test-Path (Join-Path $jdkRoot 'bin\java.exe'))) {
    $jdkZip = Get-VerifiedArchive `
        -Url 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13_9.zip' `
        -Name 'temurin-21.0.13-windows-x64.zip' `
        -Hash 'a4dbaa05fca4bd89d84584e58c459bd732efebb1722af80ab13c6516832004f9'
    Write-Host 'Extracting JDK 21...'
    & tar.exe -xf $jdkZip -C $toolsRoot
    if ($LASTEXITCODE -ne 0) { throw 'JDK extraction failed.' }
}

$sdkManager = Join-Path $sdkRoot 'cmdline-tools\latest\bin\sdkmanager.bat'
if (!(Test-Path $sdkManager)) {
    $sdkZip = Get-VerifiedArchive `
        -Url 'https://dl.google.com/android/repository/commandlinetools-win-16111833_latest.zip' `
        -Name 'android-commandlinetools-23-windows.zip' `
        -Hash '57d04f2d75eb8e8fffc5000a987e5de4b5a63e9d' -Algorithm 'SHA1'
    $staging = Join-Path $toolsRoot 'commandlinetools-staging'
    New-Item -ItemType Directory -Force -Path $staging, (Join-Path $sdkRoot 'cmdline-tools') | Out-Null
    & tar.exe -xf $sdkZip -C $staging
    if ($LASTEXITCODE -ne 0) { throw 'Android tools extraction failed.' }
    Move-Item (Join-Path $staging 'cmdline-tools') (Join-Path $sdkRoot 'cmdline-tools\latest')
}

# These environment settings apply only to this process.
$env:JAVA_HOME = $jdkRoot
$env:ANDROID_HOME = $sdkRoot
$env:Path = (Join-Path $jdkRoot 'bin') + ';' + $env:Path
Write-Host 'Installing Android API 36 and build tools...'
# Tools 23's sdkmanager.bat wrapper splits semicolon-separated package IDs.
# Invoke Android CLI directly so it receives each complete ID as one argument.
$androidCli = Join-Path $sdkRoot 'cmdline-tools\latest\bin\android.exe'
& $androidCli --no-metrics "--sdk=$sdkRoot" sdk install 'platform-tools' 'platforms;android-36' 'build-tools;36.0.0'
if ($LASTEXITCODE -ne 0) { throw 'Android SDK installation failed.' }
foreach ($required in @('platforms\android-36\android.jar', 'build-tools\36.0.0\aapt2.exe', 'build-tools\36.0.0\apksigner.bat', 'platform-tools\adb.exe')) {
    if (!(Test-Path (Join-Path $sdkRoot $required))) { throw "Missing Android SDK component: $required" }
}
Write-Host "Android toolchain ready: $toolsRoot"
