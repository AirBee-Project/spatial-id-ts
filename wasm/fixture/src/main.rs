//! HttpSpatialIdMap と HttpSpatialIdSet のテストが読む disk 形式のファイルを、引数のディレクトリに書き出す。
//!
//! 中身は `src/collection/http/__tests__/http.test.ts` の `entries` と同じにする。

use spatial_id::collection::disk::{DiskValue, SpatialIdMap, SpatialIdSet};
use spatial_id::{Error, RangeId, SingleId};
use std::io::ErrorKind;
use std::path::Path;

fn entries() -> Result<Vec<(RangeId, i64)>, Error> {
    let mut entries = (0..32)
        .map(|i| Ok((SingleId::new(10, 0, 900 + i, 400 + i % 4)?.into(), i as i64 * 1000)))
        .collect::<Result<Vec<_>, Error>>()?;
    entries.push((RangeId::new(8, [1, 1], [10, 20], [30, 31])?, 5));
    Ok(entries)
}

/// 既存のファイルを開くと追記になるので、先に消してから作る。
fn remove(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        r => r,
    }
}

async fn write_map<V: DiskValue>(
    path: &Path,
    entries: impl IntoIterator<Item = (RangeId, V)>,
) -> Result<(), Box<dyn std::error::Error>> {
    remove(path)?;
    let mut map = SpatialIdMap::<V>::open(path).await?;
    for (id, value) in entries {
        map.insert(id, value).await?;
    }
    map.commit().await?;
    map.compact().await?;
    Ok(map.close().await?)
}

#[compio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::env::args().nth(1).ok_or("出力先のディレクトリを渡す")?;
    let dir = Path::new(&dir);
    std::fs::create_dir_all(dir)?;
    let entries = entries()?;

    write_map(
        &dir.join("u32.sid"),
        entries.iter().map(|&(id, v)| (id, v as u32)),
    )
    .await?;
    write_map(
        &dir.join("string.sid"),
        entries.iter().map(|&(id, v)| (id, format!("v{}", v % 3))),
    )
    .await?;
    // 1件だけ safe integer を超える値を持たせ、JS の number で読めないことを確かめる
    let unsafe_id = SingleId::new(10, 0, 0, 0)?.into();
    write_map(
        &dir.join("i64.sid"),
        entries.iter().copied().chain([(unsafe_id, i64::MAX)]),
    )
    .await?;

    let set_path = dir.join("set.sid");
    remove(&set_path)?;
    let mut set = SpatialIdSet::open(set_path).await?;
    for &(id, _) in &entries {
        set.insert(id).await?;
    }
    set.commit().await?;
    set.compact().await?;
    Ok(set.close().await?)
}
