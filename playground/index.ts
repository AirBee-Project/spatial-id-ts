/// <reference types="node" />

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { enableParallel } from "@airbee-project/spatial-id/collection";
import { SpatialIdMap } from "@airbee-project/spatial-id/collection/mem";
import { Query } from "@airbee-project/spatial-id/query";

const SAMPLE_DIR = new URL("./sample/riskmap/", import.meta.url);
const OUT_DIR = new URL("./out/", import.meta.url);

await enableParallel();

console.time("load");
const tran = loadRiskMap("tran_risk.json");
const bldg = loadRiskMap("bldg_risk.json");
console.timeEnd("load");

console.time("query");
const risk = spreadRisk(bldg)
  .merge(spreadRisk(tran), "max")
  .zoomOut(23, "average")
  .filterValues((v) => v >= 0 && v < 100)
  .toMap();
console.timeEnd("query");

console.log(`${risk.count()} entries`);
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(new URL("riskmap.json", OUT_DIR), JSON.stringify(risk));

function loadRiskMap(fileName: string): SpatialIdMap<number> {
  const json = readFileSync(new URL(fileName, SAMPLE_DIR), "utf8");
  return SpatialIdMap.fromJSON<number>(JSON.parse(json));
}

function spreadRisk(map: SpatialIdMap<number>): Query<number> {
  return Query.from(map)
    .extrudeF(25, 0, 50, "max")
    .falloffX(25, 10, "max", { pattern: "quadraticIn" })
    .falloffY(25, 10, "max", { pattern: "quadraticIn" });
}
