# Mở file .xlsx bằng chính Excel (ngầm, chỉ đọc, không lưu) rồi báo Excel có phải sửa file không.
# Cách biết: Excel ghi nhật ký sửa vào %TEMP%\errorNNNN_NN.xml mỗi lần phải "repair".
# Dùng để kiểm bản xuất trước khi giao cho người dùng — không đụng vào dữ liệu nào của họ.
param([Parameter(Mandatory = $true)][string]$Path)

$ErrorActionPreference = 'Stop'
$full = (Resolve-Path $Path).Path
$before = @(Get-ChildItem -Path $env:TEMP -Filter 'error*.xml' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)

$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false
$xl.DisplayAlerts = $false
$xl.AskToUpdateLinks = $false
$code = 0
try {
    $wb = $xl.Workbooks.Open($full, 0, $true)   # UpdateLinks=0, ReadOnly=$true
    $sheets = $wb.Worksheets.Count
    $wb.Close($false)
    Write-Output "MO DUOC: $sheets sheet"
} catch {
    $code = 2
    Write-Output "KHONG MO DUOC: $($_.Exception.Message)"
} finally {
    $xl.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}

Start-Sleep -Milliseconds 400
$after = @(Get-ChildItem -Path $env:TEMP -Filter 'error*.xml' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)
$new = $after | Where-Object { $before -notcontains $_ }
if ($new) {
    $code = 1
    foreach ($log in $new) {
        Write-Output "EXCEL PHAI SUA FILE -> $log"
        $xml = Get-Content -Raw -Path $log
        [regex]::Matches($xml, '<(removedPart|repairedPart|removedFeature|repairedRecord|removedRecord)>(.*?)</\1>') |
            ForEach-Object { Write-Output ("  - " + $_.Groups[2].Value) }
    }
} else {
    Write-Output 'EXCEL KHONG PHAI SUA GI'
}
exit $code
