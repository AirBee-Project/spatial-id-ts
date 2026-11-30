import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Query } from "../../../query/query.js";
import { RangeId } from "../../../spatial-id/rangeId.js";
import { SingleId } from "../../../spatial-id/singleId.js";
import { SpatialIdMap as MemMap } from "../../mem/spatialIdMap.js";
import { SpatialIdSet as MemSet } from "../../mem/spatialIdSet.js";
import { SpatialIdMap } from "../spatialIdMap.js";
import { SpatialIdSet } from "../spatialIdSet.js";

// fixtures は wasm/fixture が書き出したもので、中身はこの entries と同じ
const entries: [RangeId, number][] = [
  ...Array.from({ length: 32 }, (_, i): [RangeId, number] => [
    SingleId.create(10, 0, 900 + i, 400 + (i % 4)).toRangeId(),
    i * 1000,
  ]),
  [RangeId.create(8, 1, [10, 20], [30, 31]), 5],
];

const targets = [
  RangeId.create(10, 0, [900, 915], [400, 403]),
  SingleId.create(11, 0, 1810, 801),
  RangeId.create(9, 1, [5, 6], [15, 15]),
  SingleId.create(10, 0, 0, 0),
];

/** 分け方によらず比べられるよう、SingleId の文字列と値の組に展開して並べる。 */
function singles<V>(entries: Iterable<[RangeId, V]>): [string, V][] {
  return [...entries]
    .flatMap(([id, value]) =>
      [...id.singleIds()].map((s): [string, V] => [s.toString(), value]),
    )
    .sort(([a], [b]) => a.localeCompare(b));
}

function ids(ids: Iterable<RangeId>): string[] {
  return singles([...ids].map((id): [RangeId, null] => [id, null])).map(
    ([s]) => s,
  );
}

const files = new Map(
  ["u32", "string", "i64", "set"].map((name) => [
    `/${name}.sid`,
    readFileSync(new URL(`./fixtures/${name}.sid`, import.meta.url)),
  ]),
);

/** Range リクエストに 206 で応え、ETag と If-Match を扱うサーバー。 */
const server = createServer((req, res) => {
  const body = files.get(req.url ?? "");
  if (body === undefined) return res.writeHead(404).end();
  const ifMatch = req.headers["if-match"];
  if (ifMatch !== undefined && ifMatch !== etag) {
    return res.writeHead(412).end();
  }
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
  if (range === null) return res.writeHead(416).end();
  const start = Number(range[1]);
  const end = Math.min(Number(range[2]), body.length - 1);
  return res
    .writeHead(206, {
      etag,
      "content-range": `bytes ${start}-${end}/${body.length}`,
    })
    .end(body.subarray(start, end + 1));
});
let etag = '"1"';
let origin = "";
const url = (name: string) => new URL(`/${name}.sid`, origin);

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe("http の SpatialIdMap", () => {
  const mem = new MemMap(entries);

  it("get と getOverlapping はメモリ上のマップと同じ結果を返す", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    for (const target of targets) {
      expect(singles(await map.get(target))).toEqual(singles(mem.get(target)));
      expect(singles(await map.getOverlapping(target))).toEqual(
        singles(mem.getOverlapping(target)),
      );
    }
  });

  it("FlexId で返すメソッドは RangeId で返すメソッドと同じ場所を返す", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const target = targets[0] as RangeId;
    const flex = [...(await map.get(target)).flexIds()];
    expect(singles(flex.map(([id, v]) => [id.toRangeId(), v]))).toEqual(
      singles(await map.get(target)),
    );
  });

  it("全体を読むメソッドはメモリ上のマップと同じ結果を返す", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    expect(singles(await map.reconstructedTimeRanges())).toEqual(
      singles(mem.reconstructedTimeRanges()),
    );
    expect(
      (await map.flatSingleIds()).map(([id, v]) => [id.toString(), v]).sort(),
    ).toEqual(
      mem
        .flatSingleIds()
        .map(([id, v]) => [id.toString(), v])
        .sort(),
    );
    expect(await map.count()).toBe([...mem.iter().flexIds()].length);
    expect(map.isEmpty()).toBe(false);
  });

  it("文字列の値を読める", async () => {
    using map = await SpatialIdMap.open(url("string"), "string");
    const expected = singles(mem.get(targets[0] as RangeId)).map(
      ([id, v]): [string, string] => [id, `v${v % 3}`],
    );
    expect(singles(await map.get(targets[0] as RangeId))).toEqual(expected);
  });

  it("safe integer を超える値を読むと RangeError で失敗する", async () => {
    using map = await SpatialIdMap.open(url("i64"), "i64");
    expect(singles(await map.get(targets[0] as RangeId))).toEqual(
      singles(mem.get(targets[0] as RangeId)),
    );
    await expect(map.get(SingleId.create(10, 0, 0, 0))).rejects.toThrow(
      RangeError,
    );
  });

  it("値の型名が異なると開けない", async () => {
    await expect(SpatialIdMap.open(url("u32"), "i32")).rejects.toThrow();
    await expect(SpatialIdSet.open(url("u32"))).rejects.toThrow();
  });

  it("未知の値の型名は TypeError で失敗する", async () => {
    await expect(SpatialIdMap.open(url("u32"), "f64" as "u32")).rejects.toThrow(
      TypeError,
    );
  });

  it("ファイルがないと開けない", async () => {
    await expect(SpatialIdMap.open(url("none"), "u32")).rejects.toThrow();
  });

  it("開いたあとにファイルが置き換わると、読み出しが失敗する", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    etag = '"2"';
    try {
      await expect(map.get(targets[0] as RangeId)).rejects.toThrow();
    } finally {
      etag = '"1"';
    }
  });

  it("解放したあとに呼ぶと例外を投げる", async () => {
    const map = await SpatialIdMap.open(url("u32"), "u32");
    map[Symbol.dispose]();
    expect(() => map.isEmpty()).toThrow();
  });
});

describe("http の SpatialIdSet", () => {
  const mem = new MemSet(entries.map(([id]) => id));

  it("メモリ上の集合と同じ結果を返す", async () => {
    using set = await SpatialIdSet.open(url("set"));
    for (const target of targets) {
      expect(ids(await set.get(target))).toEqual(ids(mem.get(target)));
      expect(ids(await set.getOverlapping(target))).toEqual(
        ids(mem.getOverlapping(target)),
      );
    }
    expect(ids(await set.reconstructedTimeRanges())).toEqual(
      ids(mem.reconstructedTimeRanges()),
    );
    expect(await set.count()).toBe([...mem.iter().flexIds()].length);
  });
});

describe("http のコレクションを入力にした Query", () => {
  const mem = new MemMap(entries);
  const other = new MemMap<number>([
    [SingleId.create(10, 0, 905, 401), 7],
    [SingleId.create(10, 0, 950, 400), 3],
  ]);

  it("評価の結果を Promise で返し、メモリ上のマップと同じ結果になる", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const result = Query.from(map).get(targets[0]);
    expect(result).toBeInstanceOf(Promise);
    expect(singles(await result)).toEqual(
      singles(Query.from(mem).get(targets[0])),
    );
  });

  it("数値の演算とメモリ上のコレクションとの二項演算を組み合わせられる", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const remote = Query.from(map)
      .falloffX(10, 2, "max")
      .merge(other, "sum")
      .filterValues((v) => v >= 1000);
    const local = Query.from(mem)
      .falloffX(10, 2, "max")
      .merge(other, "sum")
      .filterValues((v) => v >= 1000);
    expect(singles(await remote.get())).toEqual(singles(local.get()));
  });

  it("同期の Query に http のマップを重ねると、結果は Promise になる", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const q = Query.from(other).merge(map, "max");
    expect(singles(await q.get())).toEqual(
      singles(Query.from(other).merge(mem, "max").get()),
    );
  });

  it("toMap と toSet はメモリ上のコレクションを返す", async () => {
    using map = await SpatialIdMap.open(url("string"), "string");
    using set = await SpatialIdSet.open(url("set"));
    const strings = await Query.from(map)
      .mapValues((v) => `${v}!`)
      .toMap();
    expect(strings).toBeInstanceOf(MemMap);
    expect(singles(strings.get(targets[0] as RangeId))).toEqual(
      singles(mem.get(targets[0] as RangeId)).map(
        ([id, v]): [string, string] => [id, `v${v % 3}!`],
      ),
    );
    const ids = await Query.from(set).intersection(other).toSet();
    expect(ids).toBeInstanceOf(MemSet);
    expect(ids.count()).toBe(1);
  });

  it("safe integer を超える値を返すと RangeError で失敗する", async () => {
    using map = await SpatialIdMap.open(url("i64"), "i64");
    await expect(Query.from(map).get()).rejects.toThrow(RangeError);
  });

  it("AbortSignal で中断すると signal.reason で失敗する", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const aborted = AbortSignal.abort();
    await expect(
      Query.from(map).get(undefined, { signal: aborted }),
    ).rejects.toBe(aborted.reason);

    const controller = new AbortController();
    const pending = Query.from(map).toMap({ signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBe(controller.signal.reason);

    expect(() => Query.from(mem).get(undefined, { signal: aborted })).toThrow();
  });

  it("ReadAsync の Query でも flexIds と singleIds で取り出せる", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const area = targets[0] as RangeId;
    const remote = await Query.from(map).get(area);
    const local = Query.from(mem).get(area);
    expect(singles(remote)).toEqual(singles(local));
    expect(
      singles([...remote.flexIds()].map(([id, v]) => [id.toRangeId(), v])),
    ).toEqual(singles(local));
    expect(
      [...remote.singleIds()].map(([id, v]) => `${id}=${v}`).sort(),
    ).toEqual([...local.singleIds()].map(([id, v]) => `${id}=${v}`).sort());
  });

  it("ReadAsync の Query は ReadSync の Query の代わりに渡せない", async () => {
    using map = await SpatialIdMap.open(url("u32"), "u32");
    const q = Query.from(map);
    // @ts-expect-error ReadAsync の Query は ReadSync の Query に代入できない
    const sync: Query<number> = q;
    expect(sync).toBe(q);
  });
});
