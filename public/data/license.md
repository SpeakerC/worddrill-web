# 开放源代码许可

本应用（WordDrill / 单词练习 · Web 版）以 **GNU General Public License v3.0** 发布，
完整协议见仓库根目录的 [LICENSE](https://github.com/SpeakerC/worddrill-web/blob/main/LICENSE) 或
<https://www.gnu.org/licenses/gpl-3.0.txt>。简单说：

- 你可以自由使用、修改、再分发本应用；
- 再分发时必须同样以 GPLv3 开放源代码，并保留原作者署名；
- 本应用不提供任何担保。

源代码仓库（Web 版）：
<https://github.com/SpeakerC/worddrill-web>

旧版 web-3.0 静态文件保留在同一站点的 `/legacy/` 路径下，其代码与内置资源同样来自本仓库的 `legacy/web-3.0` 分支与标签 `web-3.0-legacy`。

## 内置词库

### 高中 3500 词

来自 GitHub 项目 **pluto0x0/word3500**
（<https://github.com/pluto0x0/word3500>，MIT License，Copyright (c) 2019 pluto0x0）。

本项目把它转换成 JSON 并规范化词头、拆分词性与释义，整理出 **3846** 条词条（2.0.0-rc5 起修正了 `accuse`、`statue`、`acute` 等词条并补全部分音标/例句）。
原始数据准确性不做 100% 保证，仅供学习交流使用。

### 大学英语四级（CET-4）

数据来自 GitHub 项目 **KyleBing/english-vocabulary**
（<https://github.com/KyleBing/english-vocabulary>）。

本应用取其中的「四级」词表，按单词去重合并（2.0.0-rc5 起清理 `cigaret` 重复异体，并修正 `gesture`、`honourable` 等词条与部分词性/音标/释义格式）后共 **4542** 条。

### 音标、例句与固定搭配

美式/英式音标、双语例句和固定搭配同样来自 **KyleBing/english-vocabulary** 的
`sentence` 数据集（`full_line_jsonl/sentence/`）。生成脚本见仓库的
`tools/enrich_vocab.py`，按单词匹配后并入内置词库，约 92%–94% 的词能匹配上，
剩余的保持无音标、无例句。

该数据集以 BSD 3-Clause 协议授权，原文如下：

```
BSD 3-Clause License

Copyright (c) 2022-2026, KyleBing

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

词组辨析（`phrase_groups.json`，60 组）与熟词僻义（`rare_meanings.json`，207 条）由本项目整理编写，随本应用以 GPLv3 发布；例句与释义仅供学习参考。

## 第三方前端组件

Web 版构建产物中包含以下开源组件（以打包/压缩形式随应用分发）：

- **React / React DOM**：MIT License，Copyright (c) Meta Platforms, Inc. and affiliates（<https://github.com/facebook/react>）
- **React Router**：MIT License，Copyright (c) Remix Software Inc.（<https://github.com/remix-run/react-router>）
- **Vite**：MIT License，Copyright (c) 2019-present, VoidZero Inc. and Vite contributors（<https://github.com/vitejs/vite>）
- **TypeScript**：Apache License 2.0，Copyright (c) Microsoft Corporation（<https://github.com/microsoft/TypeScript>）

## 字体

- **Manrope**（通过 `@fontsource-variable/manrope` 打包）：Copyright 2018 The Manrope Project Authors（<https://github.com/sharanda/manrope>），以 **SIL Open Font License 1.1** 授权（<https://openfontlicense.org>）。字体文件随应用一起分发，未单独出售。

## 旧版 web-3.0

`/legacy/` 路径下保留了旧版 web-3.0 的静态页面、脚本、图标与样式，用于保留旧版数据入口。旧版文件按其原仓库许可（GNU GPLv3）随本项目一并发布；旧版使用的第三方库与字体许可沿用旧版仓库说明。
