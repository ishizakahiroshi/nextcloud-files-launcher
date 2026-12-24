# Files Launcher

Nextcloudのファイル画面に、コンパクトな作成・アップロード用ランチャーを追加します。

9点アイコンから、そのフォルダーで使える標準機能を選べます。小さなアイコン表示とリスト表示を切り替えられ、作成をキャンセルしてもランチャーが残るため、そのまま選び直せます。

独立版0.2.0の公開候補で、Nextcloud 33〜35への対応を宣言しています。使い捨てのNextcloud 33.0.10・34.0.5・35.0.3を使ったブラウザ自動テストで、ランチャーの表示切替・キャンセル・ファイルアップロード・フォルダー作成を確認しました。対応宣言を含む配布物をそのまま使った再テストも成功しました。App Storeへは未公開です。

標準の作成処理・権限・アップロード入力を利用します。表示形式の好みをブラウザに保存し、公開共有では標準の入口を維持します。

表示設定の保存先をv2へ切り替えました。v1で保存したリスト設定は引き継がず、更新後は一度アイコン表示から始まります。その後に選んだ表示形式は保存されます。

開発環境で `npm ci --ignore-scripts`、`npm test`、`npm run build`、`npm run package` の順に実行します。`cd build && sha256sum --check SHA256SUMS.txt` でtar.gzを確認し、Nextcloudに登録されたcustom_appsへ展開します。フォルダー名は `files_launcher`、所有者はWebサーバーの実行ユーザー、ディレクトリ755・ファイル644に揃えます。

Nextcloud設置ディレクトリで `sudo -u www-data php occ app:enable files_launcher` を実行し、画面を再読込します。無効化は `sudo -u www-data php occ app:disable files_launcher` の後に画面を再読込します。

手動で更新するときは、前の配布物を残したうえで `app:disable` を実行し、`files_launcher` フォルダーを丸ごと置き換えてから `app:enable` を実行して画面を再読込します。有効のままファイルだけを置き換えても、Nextcloudに登録された版は更新されません。署名済み版をApp Storeへ登録するまでは自動更新されません。

構成・開発・更新確認は[英語README](README.md)と[保守手順](docs/maintenance.md)に記載しています。AGPL-3.0-or-laterで配布し、LICENSE・NOTICE・依存ライセンス通知を同梱します。
