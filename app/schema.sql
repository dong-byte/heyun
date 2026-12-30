PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display TEXT NOT NULL, password TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','staff','viewer')),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
    version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL, spec TEXT NOT NULL,
    category TEXT NOT NULL, threshold INTEGER NOT NULL CHECK(threshold>=0),
    defaults TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
    UNIQUE(name,origin,spec)
) STRICT;
CREATE TABLE IF NOT EXISTS parties (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN('supplier','customer')),
    contact TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
    UNIQUE(name,kind)
) STRICT;
CREATE TABLE IF NOT EXISTS stock (
    product INTEGER PRIMARY KEY REFERENCES products(id),
    qty INTEGER NOT NULL DEFAULT 0 CHECK(qty>=0),
    amount INTEGER NOT NULL DEFAULT 0 CHECK(amount>=0),
    CHECK(qty>0 OR amount=0)
) STRICT;
-- 金额以分、重量以克保存。期间费用通过独立类型入账，不产生库存事件。
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, day TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('purchase','sale','loss','expense')),
    product INTEGER REFERENCES products(id), party INTEGER REFERENCES parties(id),
    product_label TEXT NOT NULL, party_label TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK(qty>=0), price INTEGER NOT NULL CHECK(price>=0),
    amount INTEGER NOT NULL CHECK(amount>=0), fee INTEGER NOT NULL CHECK(fee>=0),
    cost INTEGER NOT NULL CHECK(cost>=0), note TEXT NOT NULL,
    author INTEGER NOT NULL REFERENCES users(id), posted TEXT NOT NULL,
    reversed_by INTEGER REFERENCES users(id), reversed_at TEXT, reason TEXT,
    simulated INTEGER NOT NULL CHECK(simulated=0),
    CHECK((reversed_at IS NULL)=(reversed_by IS NULL)),
    CHECK((kind='expense' AND product IS NULL AND party IS NULL AND qty=0 AND amount>0 AND fee=0 AND cost=0)
       OR (kind='loss' AND product IS NOT NULL AND party IS NULL AND qty>0 AND amount=0 AND fee=0)
       OR (kind IN ('purchase','sale') AND product IS NOT NULL AND party IS NOT NULL AND qty>0 AND price>0 AND amount>0))
) STRICT;
CREATE INDEX IF NOT EXISTS doc_seq ON documents(product,reversed_at,id);
CREATE INDEX IF NOT EXISTS doc_day ON documents(day,kind);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, product INTEGER NOT NULL REFERENCES products(id),
    document INTEGER NOT NULL REFERENCES documents(id),
    reversal INTEGER NOT NULL CHECK(reversal IN(0,1)), ts TEXT NOT NULL,
    delta_qty INTEGER NOT NULL, delta_amount INTEGER NOT NULL,
    after_qty INTEGER NOT NULL CHECK(after_qty>=0),
    after_amount INTEGER NOT NULL CHECK(after_amount>=0),
    UNIQUE(document,reversal)
) STRICT;
CREATE INDEX IF NOT EXISTS event_seq ON events(product,id);
CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY, product INTEGER NOT NULL REFERENCES products(id),
    day TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL,
    name TEXT NOT NULL, origin TEXT NOT NULL, spec TEXT NOT NULL,
    low INTEGER NOT NULL CHECK(low>0), avg INTEGER NOT NULL, high INTEGER NOT NULL,
    basis TEXT NOT NULL CHECK(basis IN ('毛重','净重')),
    source_id TEXT NOT NULL DEFAULT '', CHECK(low<=avg AND avg<=high),
    UNIQUE(product,day,source,basis)
) STRICT;
CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, product INTEGER NOT NULL REFERENCES products(id),
    snapshot TEXT NOT NULL, author INTEGER NOT NULL REFERENCES users(id),
    ts TEXT NOT NULL, token TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, ts TEXT NOT NULL, author INTEGER REFERENCES users(id),
    action TEXT NOT NULL, detail TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS feed_runs (
    id INTEGER PRIMARY KEY, ts TEXT NOT NULL, author INTEGER REFERENCES users(id),
    channel TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS market_cache (
    channel TEXT PRIMARY KEY, ts TEXT NOT NULL, payload TEXT NOT NULL
) STRICT;
-- 粮油分批核算。重量单位为千分之一市斤，货币为分，单价单独保留四位小数。
CREATE TABLE IF NOT EXISTS nut_people (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, phone TEXT NOT NULL,
 place TEXT NOT NULL, plate TEXT NOT NULL, extra TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS nut_docs (
 id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL,
 person INTEGER REFERENCES nut_people(id), partner TEXT NOT NULL, plate TEXT NOT NULL,
 data TEXT NOT NULL, note TEXT NOT NULL, author INTEGER NOT NULL REFERENCES users(id), ts TEXT NOT NULL,
 simulated INTEGER NOT NULL CHECK(simulated=0), revenue INTEGER NOT NULL DEFAULT 0, cogs INTEGER NOT NULL DEFAULT 0,
 expense INTEGER NOT NULL DEFAULT 0, outlay INTEGER NOT NULL DEFAULT 0,
 reversed TEXT, reason TEXT, reverser INTEGER REFERENCES users(id)
) STRICT;
CREATE TABLE IF NOT EXISTS nut_lots (
 id INTEGER PRIMARY KEY, doc INTEGER NOT NULL REFERENCES nut_docs(id),grade TEXT NOT NULL,
 destination TEXT NOT NULL, raw INTEGER NOT NULL CHECK(raw IN(0,1)),commodity TEXT NOT NULL DEFAULT '花生米',variety TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE TABLE IF NOT EXISTS nut_lines (
 id INTEGER PRIMARY KEY, doc INTEGER NOT NULL REFERENCES nut_docs(id), lot INTEGER NOT NULL REFERENCES nut_lots(id),
 qty INTEGER NOT NULL CHECK(qty<>0), cost INTEGER NOT NULL, price TEXT NOT NULL, amount INTEGER NOT NULL,
 ref INTEGER REFERENCES nut_lines(id), CHECK((qty>0 AND cost>=0) OR (qty<0 AND cost<=0))
) STRICT;
CREATE INDEX IF NOT EXISTS nut_line_lot ON nut_lines(lot);
CREATE INDEX IF NOT EXISTS nut_line_doc ON nut_lines(doc);
CREATE INDEX IF NOT EXISTS nut_line_ref ON nut_lines(ref);
CREATE VIEW IF NOT EXISTS nut_stock AS
 SELECT l.*,d.day,d.partner,d.plate,sum(x.qty) qty,sum(x.cost) cost
 FROM nut_lots l JOIN nut_docs d ON l.doc=d.id JOIN nut_lines x ON x.lot=l.id
 JOIN nut_docs m ON m.id=x.doc WHERE m.reversed IS NULL AND d.reversed IS NULL GROUP BY l.id;
-- 按单据与经营品类保存分摊结果。库存来源仍是原始批次流水。
CREATE TABLE IF NOT EXISTS grain_custom(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,template TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS grain_slices(
 doc INTEGER NOT NULL REFERENCES nut_docs(id) ON DELETE CASCADE, commodity TEXT NOT NULL,
 qty INTEGER NOT NULL, cost INTEGER NOT NULL, revenue INTEGER NOT NULL, cogs INTEGER NOT NULL,
 expense INTEGER NOT NULL,outlay INTEGER NOT NULL,fees TEXT NOT NULL, PRIMARY KEY(doc,commodity)
) STRICT;
CREATE INDEX IF NOT EXISTS slice_commodity ON grain_slices(commodity,doc);
CREATE TABLE IF NOT EXISTS futures_prices(
 id INTEGER PRIMARY KEY, day TEXT NOT NULL, symbol TEXT NOT NULL, contract TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL,
 settle INTEGER NOT NULL CHECK(settle>0),close INTEGER,prev INTEGER,volume INTEGER,interest INTEGER,
 ts TEXT NOT NULL, author INTEGER NOT NULL REFERENCES users(id), UNIQUE(day,contract,source)
) STRICT;
CREATE INDEX IF NOT EXISTS futures_day ON futures_prices(symbol,day,contract);
CREATE TABLE IF NOT EXISTS spot_prices(
 id INTEGER PRIMARY KEY, day TEXT NOT NULL, commodity TEXT NOT NULL, grade TEXT NOT NULL, source TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price>0), ts TEXT NOT NULL, author INTEGER NOT NULL REFERENCES users(id),
 UNIQUE(commodity,grade,source,day)
) STRICT;

-- 产业链档案及试算快照只供经营分析，不生成实际库存、收支或行情。
CREATE TABLE IF NOT EXISTS chain_records(
 id INTEGER PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('field','plan')),commodity TEXT NOT NULL,
 variety TEXT NOT NULL,title TEXT NOT NULL,payload TEXT NOT NULL,ts TEXT NOT NULL,
 author INTEGER NOT NULL REFERENCES users(id),token TEXT NOT NULL UNIQUE
) STRICT;
CREATE INDEX IF NOT EXISTS chain_by_item ON chain_records(commodity,kind,id);
