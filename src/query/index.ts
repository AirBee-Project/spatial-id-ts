/**
 * 時空間 ID のコレクションを入力に、演算を組み合わせて変換するクエリ。
 *
 * {@link Query.from} でコレクションから作り、演算のメソッドをつなげて組み立てる。
 *
 * ```ts
 * const risk = Query.from(obstacles)
 *   .falloffX(20, 5, "max")
 *   .merge(weather, "sum")
 *   .toMap();
 * ```
 *
 * @disableGroups
 * @sortStrategy documents-first
 * @module
 */

// biome-ignore assist/source/organizeImports: @sortStrategy documents-first はドキュメント以外を並べ替えないので、docs はこの export の順に並ぶ
export { Query, type MergePolicy, type FalloffPattern } from "./query.js";
