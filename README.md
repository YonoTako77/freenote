# ShiroBoard

製作者自身の個人利用を目的として開発した、オフライン対応の無限キャンバス・スケッチブック（PWA）です。

---

## ご利用にあたって（権利表記・禁止事項）

**All Rights Reserved（無断利用・再配布禁止）**

本リポジトリは**製作者本人の個人利用（および GitHub Pages での個人運用）のみ**を目的として管理されており、オープンソースライセンスは付与していません。

本リポジトリに含まれるソースコード、アセット、アイコン、設定ファイルその他一切のコンテンツに関する著作権および関連する権利は、すべて製作者（本リポジトリオーナー）に帰属します。

製作者の事前の書面または明示的な許可なく、第三者が以下の行為を行うことを固く禁止します。

- ソースコード・ビルド成果物・アイコン等の全部または一部を複製・転載すること
- 第三者へ配布・再配布・販売・譲渡・貸与すること
- 本リポジトリのコードや成果物を改変し、自身のWebサイト・GitHub Pages・アプリ・サービス等で公開または再公開すること
- 商用・非商用を問わず、外部プロジェクトやサービスへ組み込んで利用すること

> **Notice (English — All Rights Reserved):**  
> This repository is created strictly for the author's personal use. No open-source license is granted. Any unauthorized copying, modification, redistribution, republication, mirroring, or commercial/non-commercial use by third parties is strictly prohibited without prior explicit permission from the author.

### 外部からのコントリビューションについて

個人利用専用のため、第三者からの Pull Request や改変提案は原則として受け付けていません。また、GitHub Actions ワークフローは外部フォークからの自動実行・デプロイを受け付けない構成になっています。

---

## 主な特徴

- **無限キャンバス & 固定4レイヤー**: 拡大・縮小・回転・パンに対応し、固定4レイヤーとボードごとの背景カラー切替に対応
- **多彩な画材**: 鉛筆・インクペン、水彩、連続毛束リボン＆混色対応の油彩、スプレー、4モード塗りつぶし、スポイト、消しゴム
- **端末に合わせた快適操作**: 4辺切替・自動フェード・折りたたみ対応のエッジドック、タッチ端末向け「ペン専用描画モード（パームリジェクション）」、カスタマイズ可能なショートカット
- **オフライン完結・プライバシー保護**: 描画ボードや設定はすべて利用端末のブラウザ内（IndexedDB / LocalStorage）に保存され、外部サーバーへ送信されません

---

## オーナー向け開発・公開メモ

```bash
# ローカル開発サーバー起動
npm run dev

# 型チェック
npm run lint

# 本番ビルド（サブパス指定時は VITE_BASE_PATH を設定）
npm run build
```

GitHub Pages での公開手順および外部改変を防ぐためのリポジトリ保護設定については、[docs/github-pages-security.md](./docs/github-pages-security.md) を参照してください。
