# 发版流程的两个坑（2026-11-28 实测）

> 这两个都是 0.15.0 发版时踩到的，都会导致**安装验证失败但报错信息不指向真因**。

---

## 坑 1：PowerShell 的 `Set-Content -Encoding UTF8` 会加 BOM

### 现象

```
dsh: installation rejected: Cannot validate installed package dsh-cognition-engine:
SyntaxError: Unexpected token '﻿', "﻿{\n  "name"... is not valid JSON
```

注意报错里那个 `'﻿'` —— 那就是 BOM（U+FEFF）被打印出来了。

### 根因

PowerShell 5.1 的 `Set-Content -Encoding UTF8` **默认写带 BOM 的 UTF-8**。
用它改 `package.json` / `dsh-package.json` 后，JSON.parse 就会在第一个字符处失败。

**这次是怎么踩上的**：改版本号时用了

```powershell
$c = $c.Replace('"version": "0.14.0"', '"version": "0.15.0"')
Set-Content $f -Value $c -Encoding UTF8 -NoNewline    # ← 这里加 BOM
```

### 正确写法

```powershell
# 方案 A：用 node（最稳，跨平台一致）
node -e "const fs=require('fs');const p='package.json';let s=fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'');fs.writeFileSync(p,s,'utf8')"

# 方案 B：.NET 显式指定无 BOM
[System.IO.File]::WriteAllText($path, $content, (New-Object System.Text.UTF8Encoding($false)))
```

### 检查方法

```powershell
$b = [System.IO.File]::ReadAllBytes("package.json")
"前 3 字节: $($b[0]),$($b[1]),$($b[2])"
# 239,187,191 = BOM（错）
# 123 = '{' （对）
```

---

## 坑 2：pnpm store 会缓存旧内容——同版本号不重新解包

### 现象

tgz 里的 `package.json` 已经改成干净的（无 BOM），也重新 `npm pack` 了，
`plugin_manager install_bundle` 显示 `+ dsh-cognition-engine 0.15.0` **装成功了**……

**但 `node_modules` 里的 `package.json` 还是带 BOM 的。**

### 根因

pnpm 的 store（`D:\pnpm-store\v11`）按「包名 + 版本」缓存解包后的内容。
内容变了但**版本号没变**时，它复用旧缓存，不重新解包。

实测在 store 里看到**两个**同名缓存目录：

```
file+D++dshgz+cognition-eng_04f5ca9d3a8b72e9e3af89284d160130
file+D++dshgz+cognition-eng_aeff20909d7efffd262d64e7faacfeba
```

一个是带 BOM 的旧版，一个是干净的新版。**装进去的是错的那个。**

### 修法

```powershell
# 1. 删掉 store 里的缓存（会自动重建，不影响任何用户数据）
Get-ChildItem "D:\pnpm-store\v11" -Directory | Where-Object { $_.Name -like '*cognition-eng*' } | Remove-Item -Recurse -Force

# 2. 删掉 node_modules 里的旧包
Remove-Item "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-cognition-engine" -Recurse -Force

# 3. 重新 install
Push-Location "$env:USERPROFILE\.dsh\profiles\desktop"
node "D:\dsh-data\dsh\resources\runtime\primary-runtime\dependencies\pnpm\dist\pnpm.mjs" install
Pop-Location
```

### 更省事的做法

**改版本号再装**（0.15.0 → 0.15.1）。版本变了一定会重新解包。
但那样就得为了绕过缓存而多升一个版本，只适合本地验证。

---

## 坑 3（顺带）：`install_bundle` 对 `file:` 目标报 `ambiguous-install`

### 现象

```
{"stage":"install","changed":false,"application":"failed",
 "error":{"code":"ambiguous-install"},
 "nextStep":"The dependency change named no single package; call list_bundles to see what was installed."}
```

**但 pnpm 的 `exitCode: 0`，包其实装上了。**

### 怎么判断真假

看三处：

1. `packageResult.exitCode` 是不是 0
2. `node_modules/<包名>/package.json` 的 `version` 对不对
3. `packageResult.output` 里有没有 `+ dsh-cognition-engine 0.15.0`

**`application: failed` + `exitCode: 0` 不等于安装失败**，只等于「plugin_manager 认不出装的是哪个包」。
因为它拿 `file:` 路径当 target，无法映射回包名。

### 稳妥做法

装完**手工验一遍**：

```powershell
$pkg = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-cognition-engine"
(Get-Content "$pkg\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
```

---

## 坑 4：profile 依赖写死版本号的 tgz

### 现象

```
[ENOENT] no such file or directory, stat '<workspace>\cognition-engine\dsh-cognition-engine-0.14.0.tgz'
```

### 根因

`profile/package.json` 的依赖是：

```json
"dsh-cognition-engine": "file:<workspace>/cognition-engine/dsh-cognition-engine-0.14.0.tgz"
```

**版本号写死在路径里**。所以：

- 升版本后必须**手工改 profile 的 package.json**
- 旧的 tgz 一删，`pnpm install` 就报 ENOENT（它要按旧路径找）
- 而且 `*.tgz` 被 `.gitignore` 忽略后，清理时容易被一起删掉 → DSH 冷启动报 `cannot resolve profile bundle`

### 发版时的正确顺序

```
1. 改仓库 package.json 版本号（用 node，别用 PowerShell Set-Content）
2. 清仓库旧的 *.tgz
3. npm pack 生成新 tgz
4. **验证 tgz 里的 package.json 无 BOM**
5. 改 profile/package.json 的依赖路径（新版本号）
6. 改 profile/pnpm-lock.yaml 里的引用（或者删掉让它重建）
7. 清 pnpm store 缓存（同版本号时必需）
8. 删 node_modules 里的旧包
9. pnpm install
10. 验证 node_modules 里的版本号 + 无 BOM
11. 重启应用验证插件能加载
```

**第 4 步和第 7 步是从这次事故里学到的**，之前的流程没有。
