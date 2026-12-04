# ShiroNote（仮称）— 別URL独立ノートアプリ 移植仕様書

ShiroBoard（無限キャンバスアプリ）の描画エンジン・画材・スポイト・レイヤー・選択変形・UI資産を流用し、**別URL・別プロジェクトの独立PWAノートアプリ**として構築するための実装仕様書です。

---

## 1. 確定プロダクト仕様

| 項目 | 確定仕様 |
|---|---|
| 構成方式 | 新規プロジェクトとして別URL・別PWA・別DBで完全独立構築 |
| ページ表示 | **横向き（`vw >= vh`）：見開き2ページ** ／ **縦向き（`vw < vh`）：単ページ**（横向き時に単ページへ一時固定するトグルも併設） |
| めくり体験 | 端末画面いっぱいにページを表示し、最終ページ（最終見開き）から次へめくると自動的に白紙ページを追加して**無限にめくり続けられる** |
| カメラ操作 | ページ／見開き内での**ズーム・回転・パン対応**＋**1タップ全体フィット（Fit Page / Fit Spread）**復帰（ショートカット `0`） |
| 用紙・罫線 | **ページ単位**で背景色・罫線（白紙／方眼／横罫／ドット・間隔・色・濃さ）を変更可能。新規ページ追加時はノートのデフォルト用紙を継承 |
| ノート管理 | 従来のボード管理を**ノート管理（本棚ドロワー）**へ置換。ノートごとに表紙カラー・綴じ方向（左綴じ／右綴じ）・デフォルト用紙・ページ配列を保持 |
| 目次機能 | 各ページへの**付箋（6色＋なし）＋タイトル登録**によるシンプル目次。タイトルまたは付箋のあるページを自動抽出し、付箋色フィルタ＆1タップジャンプ＋全ページサムネイル管理を提供 |
| 流用機能 | ペン（デッサン調鉛筆 2H–6B・紙目・傾きシェーディング／インク）、水彩、油彩、スプレー、消しゴム、塗り、スポイト、動的1〜8レイヤー、範囲選択・変形・画像挿入、連続Undo/Redo（上限30〜300回）、低遅延入力（`pointerrawupdate` / `desynchronized`）をそのまま継承 |

---

## 2. ページ座標系と既存タイルエンジンの流用設計

### 論理ページサイズ
- **1ページあたり `1536 × 2048 px`（比率 3:4）**
  - 既存の `TILE_SIZE = 512` がちょうど **`3 × 4`（最大12タイル／レイヤー）** に収まる。
  - 縦向き単ページは `1536 × 2048`（3:4）、横向き見開き2ページは `3072 × 2048`（3:2）となり、スマホ・タブレット・液タブ・PCいずれの画面でも余白を最小化できる。
  - 空白タイルは生成・保存しないスパース構造を維持するため、100ページ以上のノートでも低メモリ・高速保存が可能。

### 見開き2ページの座標配置
- **単ページモード**：アクティブページを `[0, 0, 1536, 2048]` に配置。
- **見開きモード（左綴じ `ltr` の例）**：
  - 左ページ：`x ∈ [0, 1536], y ∈ [0, 2048]`
  - 右ページ：`x ∈ [1536, 3072], y ∈ [0, 2048]`
  - 中央 `x = 1536` に繊細なノド（綴じ目グラデーション影）を描画。
  - 右綴じ（`rtl`）時は左・右ページの配置と「次ページ」めくり方向を反転。
- **ストローク境界とフォーカスページ**：
  - ペン／ポインタ接地位置が左・右どちらのページ内かで `focusedPageId` を自動決定し、レイヤーパネルおよび付箋編集対象を連動させる。
  - 描画・塗りつぶし・選択変形・罫線描画は対象ページ矩形 `[0, 0, 1536, 2048]` へクリップする（見開きでも左右ページが独立したレイヤー・罫線・Undo対象を維持）。
- **全体フィットカメラ計算**：
  - 表示対象幅 `contentW = isSpread ? 3072 : 1536`、`contentH = 2048`。
  - 画面安全領域とドック余白を除いた有効ビューポート `(availW, availH)` に対し、`zoom = Math.min(availW / contentW, availH / contentH)`、`rotation = 0`、中心座標 `(contentW / 2, contentH / 2)` へスナップする。

---

## 3. データモデル（IndexedDB & `.shironote` アーカイブ）

### IndexedDB 設計（完全分離）
- **DB名**：`shironote-offline-db`（ShiroBoard の `shiroboard-offline-db` と分離）
- **Object Stores**：
  1. `notebooks`（keyPath: `id`, index: `updatedAt`）
  2. `pages`（keyPath: `id`, index: `notebookId`）
  3. `tiles`（keyPath: `key`, index: `notebookId`, `pageId`）

### TypeScript コア型定義

```ts
export type BookmarkColor =
  | 'graphite'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet';

export type BindingDirection = 'ltr' | 'rtl';

export interface PaperStyle {
  backgroundColor: string;
  grid: BoardGridSettings; // 既存の方眼・横罫・ドット・間隔・色・不透明度を流用
}

export interface NotebookRecord {
  id: string;
  title: string;
  coverColor: string;
  bindingDirection: BindingDirection;
  defaultPaper: PaperStyle;
  pageIds: string[];
  lastOpenedPageId: string;
  preferSinglePageInLandscape: boolean;
  coverThumbnailDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PageRecord {
  id: string;
  notebookId: string;
  title: string;
  bookmarkColor: BookmarkColor | null;
  backgroundColor: string;
  grid: BoardGridSettings;
  layers: LayerConfig[]; // 既存の動的1〜8レイヤー構造をページ単位で保持
  thumbnailDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PageTileRecord {
  key: string; // `${notebookId}:${pageId}:${layerId}:${tx}:${ty}`
  notebookId: string;
  pageId: string;
  layerId: LayerId;
  tx: number;
  ty: number;
  blob: Blob;
  updatedAt: number;
}
```

### 独自バックアップアーカイブ（`.shironote`）
- **拡張子**：`.shironote`
- **マジックヘッダ**：`SHIRONOT`（8バイト固定、ShiroBoard の `SHIROBRD` と厳密区別）
- **エクスポート範囲**：全ノート一括 (`full`) または現在のノート単体 (`notebook`)
- **同梱設定**：ショートカット、ドック配置、ペン専用モード、筆圧・低遅延設定、ツール別プロファイル、Undo上限

---

## 4. モジュール流用・置換マッピング

| ShiroBoard 既存モジュール | 新規プロジェクト（ShiroNote）での扱い |
|---|---|
| `src/engine/pencilEngine.ts` | **そのまま流用** |
| `src/engine/strokeDynamics.ts` | **そのまま流用** |
| `src/engine/selectionMath.ts` / `imageImport.ts` / `cameraMath.ts` | **そのまま流用**（`cameraMath.ts` に `computeFitPageCamera` を追加） |
| `src/engine/InfiniteCanvasEngine.ts` | **拡張流用 → `NotebookPageEngine.ts`**（有界ページクリップ、見開き2ページ合成、ページ単位タイル読込/保存、デスクマット＋綴じ目影＋外辺付箋描画を追加） |
| `src/components/PressureCurveModal.tsx` / `ShortcutSettingsModal.tsx` / `SelectionOverlay.tsx` / `ClipboardPasteBar.tsx` / `PWAInstallButton.tsx` | **そのまま流用**（ショートカットに「前/次ページ」「全体フィット」「目次開閉」を追加） |
| `src/components/LayerPanel.tsx` | **ほぼそのまま流用**（背景・罫線・レイヤー操作を「フォーカス中ページ」へ適用する見出し表示を追加） |
| `src/components/UnifiedEdgeDock.tsx` | **流用＋導線拡張**（ボード一覧 → ノート管理、目次パネル開閉、全体フィット復帰を追加） |
| `src/components/BoardLibraryDrawer.tsx` | **置換 → `NotebookLibraryDrawer.tsx`**（表紙・ページ数・綴じ方向・デフォルト用紙設定付き本棚UI） |
| `src/components/ExportModal.tsx` | **置換 → `NoteExportModal.tsx`**（現在ページ / 現在見開き / 全ページ連番PNG・PDF書き出し） |
| `src/components/DataTransferModal.tsx` & `src/storage/backupArchive.ts` | **独立再構成**（`.shironote` / `SHIRONOT` 対応） |
| `src/storage/boardDb.ts` | **置換 → `src/storage/noteDb.ts`**（`notebooks / pages / tiles` 3ストア） |
| **新規コンポーネント** | `TocDrawer.tsx`（付箋・タイトル目次＋全ページサムネイル管理・並替・追加・削除）<br>`PageNavBar.tsx`（左右めくり・末尾自動追加・ページ番号＆クイック付箋/タイトル編集・全体フィットボタン） |

---

## 5. 別URL・独立PWA分離チェックリスト

新規プロジェクトを別URL（別オリジンまたは `VITE_BASE_PATH` サブパス）で運用する際、ShiroBoard と干渉しないよう以下を必ず変更する。

- [ ] `metadata.json`：`name` / `description` を ShiroNote 用に設定
- [ ] `index.html`：`<title>`、`meta[name="description"]`、`og:title`、`og:description`、`apple-mobile-web-app-title` を更新
- [ ] `vite.config.ts`：`VitePWA` の `manifest`（`id`, `name`, `short_name` ≤ 12文字, `start_url`, `scope`, `display: 'standalone'`）とアイコン一式（`icon.svg`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`）をノート専用へ更新
- [ ] `localStorage` キー接頭辞をすべて `shironote-*` に統一（`shironote-dock-pos-v1`, `shironote-shortcuts-v1`, `shironote-global-pressure-v1`, `shironote-tool-profiles-v1`, `shironote-history-limit-v1`, `shironote-stylus-only-v1`）
- [ ] IndexedDB 名を `shironote-offline-db` に設定
- [ ] バックアップ形式のマジックヘッダを `SHIRONOT`、拡張子を `.shironote` に設定

---

## 6. 新規プロジェクト立ち上げ用プロンプト（コピーして使用可）

このリポジトリを複製して新規プロジェクトを作成した直後、または新規 AI Studio Build プロジェクトへ ShiroBoard のコードを持ち込んだうえで、以下のプロンプトを貼り付けるとそのまま実装を開始できます。

```text
既存の ShiroBoard コードベースをベースに、別URL・独立PWAとして動作する手書きノートアプリ「ShiroNote」へ移行・構築してください。
仕様の詳細は docs/shironote-porting-spec.md に準拠します。

必須要件：
1. 無限キャンバスを「1ページ 1536×2048（3:4、既存512pxスパースタイル 3×4構成）」の有界ノートページへ置き換え、横向きは見開き2ページ・縦向きは単ページで自動表示する（横向き単ページ固定トグル付き）。
2. 最終ページ／最終見開きから次へめくると、ノートのデフォルト用紙設定を引き継いだ新規ページを自動追加して無限にめくれるようにする。
3. ページ／見開き内でのズーム・回転・移動と、1タップ全体フィット復帰ボタン（ショートカット 0）を実装する。背景色・罫線（白紙／方眼／横罫／ドット）と 1〜8 動的レイヤーはページ単位で独立保存する。
4. ボード管理をノート管理（表紙色・綴じ方向・デフォルト用紙・複製・削除）へ置換し、各ページへの「タイトル＋6色付箋」登録から自動生成される目次パネル（付箋色フィルタ＋1タップジャンプ＋全ページサムネイル管理・並替）を追加する。
5. ブラシ（デッサン調鉛筆2H〜6B・紙目・傾き含む）・スポイト・選択変形・画像挿入・連続Undo/Redo・低遅延描画パイプライン・4辺統合ドックは既存の品質と操作感をそのまま流用する。
6. IndexedDB名（shironote-offline-db）、localStorageキー（shironote-*）、バックアップ形式（.shironote / SHIRONOT）、PWA Manifest・アイコンは ShiroBoard と完全分離する。
```
