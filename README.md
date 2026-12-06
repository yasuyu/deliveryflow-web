# DeliveryFlow Web

配達員の「勤務開始 → オファー確認 → 受諾 → 荷物受取 → 配達完了 → 退勤」をブラウザで試せる学習用Webアプリです。京都の仮想店舗・配達先を使い、配達業務の状態管理と実績の可視化を体験できます。

企業ハッカソンで得た学びをもとに、個人学習用として設計・実装したポートフォリオです。実在企業のコード・資料・内部仕様・秘密情報は含みません。

## 画面と操作の流れ

```mermaid
flowchart LR
    start[勤務開始] --> offer[オファー確認]
    offer --> accept[受諾]
    accept --> pickup[荷物受取]
    pickup --> complete[配達完了]
    complete --> summary[退勤サマリー]
```

<img src="docs/images/deliveryflow-demo.png" width="640" alt="左は受取場所・配達先・報酬を確認して受諾する画面。右は退勤後に稼働時間・配達件数・獲得ポイントを確認する画面。">

*左はオファー確認、右は退勤サマリーです。京都のデモデータを使い、地図の通信を停止して撮影しました。*

### 京都の配達マップ

![京都中心部のオファー確認画面。デモの現在地・受取場所・配達先と、各地点を結ぶ点線を表示。](docs/images/deliveryflow-map.webp)

青い点はデモの現在地です。灰色の点線は現在地から店舗、青い点線は店舗から配達先までの直線距離を示します。地図データ © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。

## 主な機能

- **配達操作**：6桁PINでのログイン、勤務開始、オファーの受諾・辞退、荷物受取、配達完了、退勤。
- **オファーの優先順位**：店舗に近い最大N人から、直近14日間のポイント・過去に獲得した月間称号・距離で順位を決定。同条件なら最後の提示から長く待つ人を優先。
- **実績とランキング**：配達・勤務履歴、距離・雨天・深夜ボーナス、月間・14日間・全期間ランキング、月間称号の保存。
- **地図とスマートフォン対応**：Leaflet / OpenStreetMap、京都中心部の標高グラフ、ボトムシート、ホーム画面への追加。
- **勤務の振り返り**：確定実績による定型コメントと、任意のGemini APIによる約200文字のAIコメント。

## 設計で工夫した点

- **再送への対応**：操作キー、一意制約、トランザクションを組み合わせ、二重割当や二重加点を防止。通信切断中の受諾・受取・完了は端末に保存し、同じキーで順に再送します。
- **状態の同期**：WebSocketで変更を通知し、APIから最新状態を取得。切断時は再接続と定期更新に切り替えます。
- **位置情報の扱い**：初期位置は京都のデモ座標。実際の位置は明示操作でのみ取得し、約100m単位に丸めて保存します。自動追跡は行わず、退勤時に削除します。
- **AIと業務処理の分離**：勤務実績を保存してからAIを呼び出し、失敗しても実績・ポイントを保持。同じ勤務の生成は最大1回で、保存結果を再利用します。

## 技術スタック

| 用途 | 技術 |
|---|---|
| 画面 | HTML / CSS / JavaScript、Leaflet、PWA Manifest |
| サーバー・通信 | Node.js標準HTTPサーバー、WebSocket |
| データベース | Prisma、SQLite（ローカル開発）、PostgreSQL |
| 地図・AI | OpenStreetMap、国土地理院の標高データ、Gemini API（任意） |
| 開発・品質管理 | Docker Compose、OpenAPI、Node.js標準テスト、Playwright、GitHub Actions |

## 起動方法

### SQLiteで試す

Node.js 22以上とnpmが必要です。初回はリポジトリのフォルダーで次を実行します。設定ファイルが既にある場合、コピーは不要です。

```powershell
Copy-Item .env.example .env
npm ci
npm run db:migrate
npm run db:generate
npm start
```

アプリは <http://localhost:3000>、API仕様は <http://localhost:3000/docs> で開けます。画面から名前と6桁PINで新規登録し、勤務開始から順に操作してください。

### PostgreSQLで試す

Docker Desktopを起動し、初回のみ設定ファイルをコピーします。

```powershell
Copy-Item .env.postgres.example .env.postgres
docker compose --env-file .env.postgres up --build -d --wait
```

アプリは <http://localhost:3106>。停止は `docker compose --env-file .env.postgres down` です。`down -v` はDBデータも削除するため、通常は使いません。開発中の変更を自動反映する場合は `npm run dev:postgres` を使います。

SQLite・PC版PostgreSQL・公開版のデータは別管理で、自動同期しません。バックアップや移行は下記の運用資料を参照してください。

## AI振り返りの設定（任意）

基本機能と定型コメントはGemini APIなしで利用できます。AIを使う場合は[無料プランの確認・設定手順](docs/gemini-free-setup.md)に従い、課金設定のないFree Tierを確認してから、サーバーの `GEMINI_API_KEY` と `GEMINI_FREE_TIER_CONFIRMED` を設定します。この設定は課金状態を自動検査するものではありません。

「AIで振り返る」を押したときだけ、確定した勤務時間・配達件数・獲得ポイントを送信します。氏名・PIN・現在地は送信せず、APIキーはサーバー側で管理します。データ利用条件や失敗時の動作は[詳細ガイド](docs/usage-guide.md#勤務終了後のai振り返り)を参照してください。

## テスト

```powershell
npm run check
npm test
# ブラウザーE2E（初回はブラウザーの導入が必要）
npx playwright install chromium webkit
npm run test:e2e
```

一時DBで状態遷移・認証・冪等性・スコアなどを検証します。GitHub ActionsではSQLiteのテスト、ブラウザーE2E、PostgreSQLのAPI・バックアップ復元を確認します。AIの応答はモックし、実際のAPIを呼びません。

## 詳しい資料

- 操作・設定：[詳細ガイド](docs/usage-guide.md) / [デモ手順](docs/demo.md)
- 設計：[アーキテクチャ](docs/architecture.md) / [状態遷移](docs/workflow.md) / [データモデル](docs/data-model.md) / [設計判断](docs/decisions.md)
- 仕様：[API仕様（OpenAPI）](docs/openapi.yaml) / [機能一覧](docs/features.md)
- 運用：[PC版・バックアップ](docs/local-operations.md) / [Neon・Renderの設定](docs/cloud-setup.md) / [クラウドのバックアップ](docs/cloud-backup.md)
- 開発：[依存パッケージの保守](docs/dependency-maintenance.md) / [性能確認](docs/performance.md) / [実装状況](docs/PROJECT_STATUS.md)
