# 取扱説明書のつくり方

`カドソバ_取扱説明書.docx`（リポジトリ直下に出力）を組み立てるスクリプト。

```bash
node docs/manual/build.js "カドソバ_取扱説明書.docx"
```

`docx` パッケージが要る。入っていなければ `npm install docx`。

Word 本体で見た目を確かめるなら、PowerShell から:

```powershell
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$doc = $word.Documents.Open("<docxの絶対パス>", $false, $true)
foreach ($toc in $doc.TablesOfContents) { $toc.Update() | Out-Null }
$doc.ExportAsFixedFormat("<pdfの絶対パス>", 17)
$doc.Close(0); $word.Quit()
```

出来上がりの .docx は git に入れない（中身が変わるたびに履歴が膨らむため）。
作り直したいときはこのスクリプトを直して流す。
