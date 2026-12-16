# Cập nhật mục lục, danh mục hình và mọi trường trong BÁO CÁO.docx, lưu lại và xuất PDF.
$ErrorActionPreference = "Stop"
$docs = Split-Path -Parent $PSScriptRoot
# Tìm file theo mẫu để không phụ thuộc bảng mã của tệp .ps1
$file = Get-ChildItem -LiteralPath $docs -Filter "*.docx" | Where-Object { $_.Name -match '^B.O C.O\.docx$' } | Select-Object -First 1
$path = $file.FullName
$pdf = [System.IO.Path]::ChangeExtension($path, ".pdf")
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
    $doc = $word.Documents.Open($path)
    $doc.Fields.Update() | Out-Null
    foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
    $doc.Repaginate()
    foreach ($toc in $doc.TablesOfContents) { $toc.UpdatePageNumbers() }
    "So muc luc: " + $doc.TablesOfContents.Count
    "So trang: " + $doc.ComputeStatistics(2)
    $doc.Save()
    $doc.ExportAsFixedFormat($pdf, 17)
    $doc.Close()
    "Da xuat: $pdf"
} finally {
    $word.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
