---
name: fem-handoff
description: 核對消防器材需求管理系統的工作分支並整理 Codex 與 Claude Code 交接。
disable-model-invocation: true
---

閱讀根目錄 AGENTS.md、docs/test-results.md 及使用者提供的功能 PR。用 `git status --short --branch`、`git log -1 --oneline` 確認目前工作目錄及提交。私有 PR 無法讀取時，保留可從 Git 核對的事實，註明缺少的 PR 資訊。

依 .github/pull_request_template.md 整理交接。列出本次變更、已驗證的環境、仍待實測的功能，最後寫出接手者可以做的第一個動作。若工作目錄還有異動，列出相關檔名並說明它們留在哪個工作環境。將交接摘要回覆在目前對話，依使用者要求才發布到 GitHub 或執行部署。
