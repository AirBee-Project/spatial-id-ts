# spatial-id-ts
- 時空間IDの基礎的な型
- 時空間IDの集合とマップ（Wasm）

## import

モジュールごとのサブパスから import します。サブパスは API ドキュメントのモジュールと同じです。

| サブパス | 中身 |
| :--- | :--- |
| `@airbee-project/spatial-id/spatial-id` | `SingleId`、`RangeId`、`FlexId`、`ZoomLevel`、`SpatialIdError` |
| `@airbee-project/spatial-id/time` | `Interval`、`AllowedIntervals`、`TZoomLevel` |
| `@airbee-project/spatial-id/geometry` | `Coordinate`、`GeometryError` |
| `@airbee-project/spatial-id/collection` | `enableParallel` |
| `@airbee-project/spatial-id/collection/mem` | `SpatialIdSet`、`SpatialIdMap`（メモリに持つ） |
| `@airbee-project/spatial-id/collection/http` | `SpatialIdSet`、`SpatialIdMap`（HTTP で読む） |
| `@airbee-project/spatial-id/query` | `Query` |

`spatial-id`、`time`、`geometry` は、Wasm を読み込みません。

## 集合とマップ

```ts
import { SpatialIdMap, SpatialIdSet } from "@airbee-project/spatial-id/collection/mem";
import { RangeId, SingleId } from "@airbee-project/spatial-id/spatial-id";

// 重なる ID を挿入しても、同じ場所を二重には持たない。
const set = new SpatialIdSet([RangeId.create(4, 3, [2, 3], 1)]);
set.get(SingleId.create(4, 3, 3, 1)); // 重なる部分を返す。回すと RangeId が出る

// 場所ごとにプリミティブ値を持つ。値は === で比べる。
using map = new SpatialIdMap<number>([[SingleId.create(4, 3, 2, 1), 10]]);
for (const [id, value] of map) {
  console.log(id.toString(), value);
}
```

取得するメソッド（`get`、`remove`、`getOverlapping`、`spatialFaceNeighbors`、`iter`）は、配列ではなく `SpatialIdIter` を返します。回すと `RangeId`（マップでは `RangeId` と値の組）が出ます。`flexIds()` で内部の `FlexId`、`singleIds()` で `SingleId` に切り替えられます。配列にするには `[...iter]` を使います。

```ts
const area = SingleId.create(4, 3, 3, 1);
for (const id of set.get(area)) {} // RangeId
for (const id of set.get(area).flexIds()) {} // FlexId
for (const id of set.get(area).singleIds()) {} // SingleId
```

`toJSON` と `fromJSON` で、[時空間データスキーマ](https://airbee-project.github.io/schemas/json/v1.0.json)の JSON と相互に変換できます。

```ts
const text = JSON.stringify(map);
const restored = SpatialIdMap.fromJSON<number>(JSON.parse(text));
```

`Query.from` で、集合やマップを入力にした `Query` を作れます。演算をつなげて組み立て、`get` や `toMap` を呼んだときに評価します。

```ts
import { Query } from "@airbee-project/spatial-id/query";

// 値を X 方向へ減衰させながら広げ、重なりは大きい方を採る。さらに別のマップと足し合わせる。
const risk = Query.from(map).falloffX(20, 5, "max").merge(other, "sum").toMap();
```

数値の演算（`falloffX` など）と数値の規則（`sum`、`average` など）は、値が安全な整数のマップでだけ使えます。

入力に HTTP のコレクション（下記）を含む `Query` は `Query<V, ReadAsync>` になり、`get` や `toMap` が Promise を返します。評価に要る範囲だけを取得し、取得したあとの演算はメモリ上のコレクションと同じく進みます。`get` などには `{ signal }` で `AbortSignal` を渡せます。

## HTTP で読む

spatial-id-rs の disk 形式で書いたファイルは、`collection/http` の `SpatialIdMap` と `SpatialIdSet` で HTTP の Range リクエストを使って読めます。読み出しは必要なページだけを取得し、Promise で返します。`SpatialIdMap` を開くときは、ファイルに記録した値の型名（`u8`〜`u64`、`i8`〜`i64`、`bool`、`string`）を渡します。

```ts
import { SpatialIdMap } from "@airbee-project/spatial-id/collection/http";
import { SingleId } from "@airbee-project/spatial-id/spatial-id";

using map = await SpatialIdMap.open("https://example.com/risk.sid", "u32");
const found = [...(await map.get(SingleId.create(20, 0, 931000, 412000)))];
```

ファイルを配信するサーバーは、Range リクエストに `206 Partial Content` で応える必要があります。別のオリジンから読むときは CORS の許可も必要です。開いたあとのファイルの置き換えに気づくには、`Access-Control-Expose-Headers: ETag` で ETag を公開し、`If-Match` ヘッダーを付けたプリフライトを許可します。ETag を公開しなくても読めますが、置き換えたファイルを古いページと混ぜて読むことがあります。

[spatial-id-rs](https://github.com/AirBee-Project/spatial-id-rs) を Wasm にしたもので、Node、Bun、Deno、ブラウザで動きます。Cloudflare Workers では動きません。Wasm は最初にコレクションや `Query` を使ったときに同期で読み込むので、初期化を待つ必要はありません。コレクションを使う前に `collection` の `await enableParallel()` を呼ぶと、マルチコア用の Wasm に切り替えられます。

中身は Wasm のメモリに置き、GC で回収されたときに解放するので、後始末は要りません。大きな集合を作っては捨てることを繰り返すときは、`using` で宣言すると、スコープを抜けた時点で解放できます。

開発に参加するときは [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。
