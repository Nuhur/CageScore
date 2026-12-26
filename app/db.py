"""SQLite storage. One file: data/cagescore.db"""
import json
import sqlite3
import threading
from . import config

SCHEMA = """
create table if not exists matches(
  id integer primary key, name text, played text, length real, width real, goal_width real, view text default 'end',
  corners text, bib_lab text, bibs_attack text default 'right', switch_frame integer,
  start_frame integer default 0, end_frame integer, frames integer, w integer, h integer,
  detector text default 'yolo', status text default 'new', progress real default 0, message text default '');
create table if not exists players(
  id integer primary key, match_id integer references matches on delete cascade,
  name text, number integer, bib integer, keeper integer default 0);
create table if not exists names(
  id integer primary key, match_id integer references matches on delete cascade,
  track integer, frame integer, player_id integer);
create table if not exists checked(
  match_id integer references matches on delete cascade, frame integer, a integer, b integer);
create table if not exists stints(
  id integer primary key, match_id integer references matches on delete cascade,
  bib integer, frame integer, player_id integer references players on delete cascade);
create table if not exists events(
  id integer primary key, match_id integer references matches on delete cascade,
  frame integer, type text, outcome text, track integer, track2 integer,
  player_id integer, player2_id integer, edited integer default 0,
  x real, y real, conf real default 1, status text default 'suggested');
create table if not exists regulars(
  id integer primary key, name text collate nocase unique, position text, photo integer default 0, manual integer);
create table if not exists lineup(slot text primary key, player integer unique references regulars on delete cascade);
create table if not exists shapes(side text primary key, shape text);
"""
_lock = threading.RLock()
_con = None


def con():
    global _con
    if _con is None:
        config.DATA.mkdir(parents=True, exist_ok=True)
        _con = sqlite3.connect(config.DATA / "cagescore.db", check_same_thread=False)
        _con.row_factory = sqlite3.Row
        _con.execute("pragma foreign_keys=on")
        _con.executescript(SCHEMA)
        have = {r["name"] for r in _con.execute("pragma table_info(matches)")}
        if "summary" not in have:                      # made by an older version
            _con.execute("alter table matches add column summary text")
            _con.commit()
        for c in ("kickoff", "place", "filmed", "slots", "cast", "final", "youtube"):      # games planned ahead, and naming everyone before tracking
            if c not in have:
                _con.execute(f"alter table matches add column {c} text")
        _con.commit()
        if "manual" not in {r["name"] for r in _con.execute("pragma table_info(regulars)")}:      # made by 1.2.0
            _con.execute("alter table regulars add column manual integer")
            _con.commit()
        from .ratings import VERSION
        if _con.execute("pragma user_version").fetchone()[0] != VERSION:      # ratings are worked out differently now
            _con.execute("update matches set summary=null")
            _con.execute(f"pragma user_version={VERSION}")
            _con.commit()
    return _con


def rows(sql, *a):
    with _lock:
        return [dict(r) for r in con().execute(sql, a).fetchall()]


def one(sql, *a):
    r = rows(sql, *a)
    return r[0] if r else None


def run(sql, *a):
    with _lock:
        c = con().execute(sql, a)
        con().commit()
        return c.lastrowid


def update(table, id_, **kw):
    if kw:
        run(f"update {table} set {', '.join(k + '=?' for k in kw)} where id=?",
            *[json.dumps(v) if isinstance(v, (list, dict)) else v for v in kw.values()], id_)


def insert(table, **kw):
    return run(f"insert into {table}({', '.join(kw)}) values({', '.join('?' * len(kw))})",
               *[json.dumps(v) if isinstance(v, (list, dict)) else v for v in kw.values()])
