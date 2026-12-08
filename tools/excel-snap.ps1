# Mở file .xlsx bằng Excel (ngầm, chỉ đọc), kết xuất vài sheet đầu ra PDF và báo Excel có phải sửa file không.
# Dùng để có bằng chứng nhìn được mà không cần điều khiển màn hình của người dùng.
param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Out,
    [int]$Sheets = 2
)

$ErrorActionPreference = 'Stop'
$full = (Resolve-Path $Path).Path
$before = @(Get-ChildItem -Path $env:TEMP -Filter 'error*.xml' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)

$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false
$xl.DisplayAlerts = $false
try {
    $wb = $xl.Workbooks.Open($full, 0, $true)
    Write-Output "MO DUOC: $($wb.Worksheets.Count) sheet"
    $names = @()
    for ($i = 1; $i -le [Math]::Min($Sheets, $wb.Worksheets.Count); $i++) {
        $ws = $wb.Worksheets.Item($i)
        $names += $ws.Name
        $ws.Select($(if ($i -eq 1) { $true } else { $false }))
    }
    $wb.ActiveSheet.ExportAsFixedFormat(0, $Out) | Out-Null   # xlTypePDF, chi cac sheet dang chon
    $wb.Close($false)
    Write-Output "DA XUAT PDF: $Out  (sheet: $($names -join ', '))"
} catch {
    Write-Output "LOI: $($_.Exception.Message)"
} finally {
    $xl.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}

Start-Sleep -Milliseconds 400
$new = @(Get-ChildItem -Path $env:TEMP -Filter 'error*.xml' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName) | Where-Object { $before -notcontains $_ }
Write-Output $(if ($new) { "EXCEL PHAI SUA FILE: $($new -join ', ')" } else { 'EXCEL KHONG PHAI SUA GI' })
