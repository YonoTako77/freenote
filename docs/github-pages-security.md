# GitHub Pages 公開・外部改変防止ガイド（個人利用向け）

このプロジェクトには、個人利用を前提とした安全な GitHub Pages 自動デプロイ設定（`.github/workflows/deploy-pages.yml`）が含まれています。初回公開時に以下の手順を一度だけ設定すると、第三者によるコード改変・不正デプロイ・検索露出を防ぎながら安全に運用できます。

---

## 1. GitHub Pages の有効化

1. GitHub リポジトリの **Settings → Pages** を開きます。
2. **Build and deployment → Source** を **GitHub Actions** に切り替えます。
3. `main` ブランチへプッシュ（または **Actions** タブから手動実行）すると、公開URL（`https://<ユーザー名>.github.io/<リポジトリ名>/` またはルートURL・独自ドメイン）のパスを自動検出してビルド・公開されます。

> **データプライバシー補足**: 描いたボードやレイヤーデータはすべて利用端末のブラウザ内（IndexedDB）に保存され、GitHub や外部サーバーへ送信されません。

---

## 2. 外部からの改変を防ぐリポジトリ保護チェックリスト

無料プラン（GitHub Free）で GitHub Pages を使う場合はリポジトリを Public にする必要がありますが、以下の設定を入れておけば**オーナー以外がコードや公開サイトを変更することはできません**（GitHub Pro 契約中であればリポジトリ自体を Private にできます）。

### A. デプロイ元ブランチを `main` に限定する
1. **Settings → Environments → `github-pages`** を開きます。
2. **Deployment branches and tags** で **Selected branches and tags** を選び、`main` のみを許可ルールへ追加します。

### B. `main` ブランチの保護ルールを有効にする
1. **Settings → Rules → Rulesets → New branch ruleset** を開きます。
2. Target branches にデフォルトブランチ（`main`）を指定し、以下を有効にします。
   - **Restrict deletions**（ブランチ削除を禁止）
   - **Block force pushes**（履歴の強制書き換えを禁止）
3. 個人専用リポジトリの場合、**Settings → Collaborators** に自分以外のメンバーを追加しないでください。

### C. 外部フォークからの Actions 実行を遮断する
1. **Settings → Actions → General** を開きます。
2. **Workflow permissions** を **Read repository contents and packages permissions**（読み取り専用）に設定します。
3. **Fork pull request workflows from outside collaborators** で **Require approval for all outside collaborators** を選択します（ワークフロー自体も `pull_request` トリガーを持たないため外部PRでは起動しません）。

---

## 3. 本リポジトリに組み込み済みの安全対策

- **最小権限とビルド／デプロイ完全分離**: ワークフロー全体の権限はデフォルト無効とし、`build` ジョブには公開権限を与えず、`deploy` ジョブではコード実行を行いません。
- **ロックファイル厳格一致**: `bun.lock` または `package-lock.json` と完全一致しない依存パッケージの混入をビルド前に遮断します。
- **トークン残留防止**: ソース取得時に認証情報をディスクへ残しません（`persist-credentials: false`）。
- **検索エンジン非表示**: `noindex, nofollow, noarchive` メタタグと `robots.txt`（全面 Disallow）を設定済みです。
- **本番専用 Content-Security-Policy（CSP）**: 本番ビルド時のみ厳格な CSP を自動付与し、未承認スクリプトの実行や許可外ドメインへの通信をブラウザ側で遮断します。

---

## 4. ローカルでのサブパスビルド検証方法

プロジェクトURL（例: `/shiroboard/`）向けのビルドをローカルで確認したい場合は、次のように環境変数を指定してビルドできます。

```bash
VITE_BASE_PATH=/shiroboard/ npm run build
npm run preview
```
