# 拉取内置 Python 运行时（python-build-standalone）到 src-tauri/bin/windows-x64/python。
#
# macOS 用 tools/fetch_python_runtime.sh；本脚本是 Windows 本地打包用的等价实现。
# Windows 的 beforeBuildCommand 由 cmd /C 执行，机器上不一定有 bash，
# 因此这里不调用 sh 脚本，改用 PowerShell 原生下载 + tar 解压。
#
# 运行时体积较大且版本固定，不进入 git；本地打包前执行本脚本即可。
$ErrorActionPreference = "Stop"

$PbTag = if ($env:VOXRIL_PYTHON_TAG) { $env:VOXRIL_PYTHON_TAG } else { "20261124" }
$PyVersion = if ($env:VOXRIL_PYTHON_VERSION) { $env:VOXRIL_PYTHON_VERSION } else { "3.12.16" }

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Dest = Join-Path $Root "src-tauri/bin/windows-x64/python"
$Marker = Join-Path $Dest "python.exe"

if (Test-Path $Marker) {
  Write-Host "[python] already present: $Marker"
  & $Marker --version
  exit 0
}

$Asset = "cpython-$PyVersion+$PbTag-x86_64-pc-windows-msvc-install_only.tar.gz"
$Url = "https://github.com/astral-sh/python-build-standalone/releases/download/$PbTag/$($Asset.Replace('+', '%2B'))"

$Tmp = Join-Path $env:TEMP ("voxril-python-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
try {
  $Archive = Join-Path $Tmp "python.tar.gz"
  Write-Host "[python] downloading $Asset"
  Invoke-WebRequest -Uri $Url -OutFile $Archive

  $Out = Join-Path $Tmp "out"
  New-Item -ItemType Directory -Force -Path $Out | Out-Null
  # Windows 10/11 自带 bsdtar，支持 -xzf
  tar -xzf $Archive -C $Out
  if ($LASTEXITCODE -ne 0) { throw "解压失败（tar exit $LASTEXITCODE）" }

  $Src = Join-Path $Out "python"
  if (-not (Test-Path $Src)) { throw "archive does not contain python/ directory" }

  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dest) | Out-Null
  if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
  Move-Item $Src $Dest

  Write-Host "[python] installed to $Dest"
  & $Marker --version
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
