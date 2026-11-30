# 開発

```bash
bun install
bun run ci       # 型チェック、lint、ドキュメントの検証、テスト
bun run build
```

主なコマンドは次のとおりです。

- `bun run check`: 型チェックと lint、フォーマットの確認
- `bun run fix`: lint とフォーマットの自動修正
- `bun run test`: テスト
- `bun run docs`: ドキュメントを監視モードで配信

## Wasm の更新

`src/collection/wasm/gen`（単一スレッド版）と `src/collection/wasm/gen-parallel`（並列版）の Wasm は [spatial-id-rs](https://github.com/AirBee-Project/spatial-id-rs) の `main` から作り、使ったコミットを `wasm/spatial-id/Cargo.lock` に記録しています。`bun run build` は、このコミットのまま Wasm を作り直してからビルドします。次のコマンドで `main` の最新に更新します。

```bash
bun run build --update
```

ローカルの spatial-id-rs を使うときは、`--patch <path>` にそのパスを渡します。

必要なもの:

- cargo と `wasm32-unknown-unknown` ターゲット（`rustup target add wasm32-unknown-unknown`）
- 並列版用の nightly ツールチェインと `rust-src` コンポーネント（`rustup toolchain install nightly --component rust-src`）
- `wasm/spatial-id/Cargo.lock` と同じ版の wasm-bindgen-cli（違うとコマンドが版を示して止まります）
- binaryen 133 の wasm-opt（任意。あれば速度を保ったままサイズを縮めます。CI では必須です）

## テスト用の disk 形式のファイル

`src/collection/http/__tests__/fixtures` のファイルは `wasm/fixture` が書き出したものです。中身を変えるときは、`wasm/fixture/src/main.rs` と `src/collection/http/__tests__/http.test.ts` の `entries` をそろえてから、次のコマンドで書き出し直します。

```bash
cargo run --manifest-path wasm/fixture/Cargo.toml -- src/collection/http/__tests__/fixtures
```
