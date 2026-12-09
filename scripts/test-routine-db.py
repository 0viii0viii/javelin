#!/usr/bin/env python3
"""Run the routine regression on disposable Postgres and PostgREST containers."""

import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import hmac
import json
from pathlib import Path
import secrets
import subprocess
from threading import Barrier
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4


def docker(*args, sql=None):
    return subprocess.run(
        ["docker", *args], input=sql, text=True, check=True, stdout=subprocess.PIPE,
    ).stdout.strip()


def wait_until_ready(probe):
    for _ in range(80):
        try:
            return probe()
        except (ConnectionError, URLError, subprocess.CalledProcessError):
            time.sleep(0.25)
    raise RuntimeError("The local test service did not start")


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=")


def token(secret, user):
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    claims = encode(json.dumps({"role": "authenticated", "sub": user}).encode())
    payload = header + b"." + claims
    return (payload + b"." + encode(hmac.digest(secret.encode(), payload, hashlib.sha256))).decode()


def test_routines(api, sql, owner, other, legacy_done, legacy_open):
    def insert(**values):
        return api("todos", "POST", values, expected=201)[0]

    def row(id):
        return api(f"todos?id=eq.{id}")[0]

    def children(id):
        return api(f"todos?routine_previous_id=eq.{id}")

    def complete(id, *, done=True, content="<p>Same name</p>", next_content=None,
                 today="2026-12-09", expected=204, user=owner):
        return api("rpc/set_todo_completion", "POST", {
            "p_id": id, "p_done": done, "p_local_today": today,
            "p_source_content": content, "p_next_content": content if next_content is None else next_content,
        }, expected=expected, user=user)

    assert row(legacy_done)["routine_completed_once"]
    assert not row(legacy_open)["routine_completed_once"]
    assert row(legacy_open)["routine_previous_id"] is None
    complete(legacy_done, done=False)
    complete(legacy_done)
    assert children(legacy_done) == []
    complete(legacy_open, content="<p>Legacy</p>")
    assert len(children(legacy_open)) == 1
    print("PASS: legacy rows preserved, completed history retained, open row advances")

    # The legacy client still uses a PATCH and an unlinked INSERT.
    old = insert(content="<p>Old client</p>", repeat="daily", target_date="2026-12-09")
    api(f"todos?id=eq.{old['id']}", "PATCH", {"done": True, "completed_at": "2026-12-09T03:00:00Z"},
        expected=200)
    assert row(old["id"])["routine_completed_once"]
    insert(content=old["content"], repeat="daily", target_date="2026-12-10")
    complete(old["id"], done=False)
    complete(old["id"])
    assert children(old["id"]) == []
    print("PASS: legacy PATCH/INSERT and subsequent RPC reopen/recomplete")

    ordinary = insert(content="<p>Ordinary</p>", target_date="2026-12-09")["id"]
    complete(ordinary)
    assert datetime.fromisoformat(row(ordinary)["completed_at"])
    assert children(ordinary) == []
    complete(ordinary, done=False)
    assert row(ordinary)["completed_at"] is None

    fixture = dict(content="<p>Same name</p>", repeat="daily", target_date="2023-01-01",
                   category="life", due_date="2026-12-09", sort_order=9,
                   remind_at="2026-12-09T04:00:00Z", remind_rule="daily")
    first, second = (insert(**fixture)["id"] for _ in range(2))
    assert complete(first, content="stale", expected=409)["code"] == "PT409"
    assert not row(first)["done"] and children(first) == []
    assert complete(first, next_content="", expected=400)["code"] == "23514"
    assert not row(first)["done"] and not row(first)["routine_completed_once"] and children(first) == []
    assert row(first)["completed_at"] is None
    print("PASS: stale content and failed successor INSERT both roll back; retry can proceed")

    assert complete(first, user=other, expected=404)["code"] == "PT404"
    assert complete(first, user=None, expected=401)["code"] == "42501"
    assert api(f"todos?id=eq.{first}", user=other) == []
    print("PASS: anonymous and other-owner calls cannot complete the row")

    sql(f"""
        create function public.delay_fixture_completion() returns trigger language plpgsql as $$
        begin
          if new.id = '{first}' and new.done and not old.done then perform pg_sleep(0.4); end if;
          return new;
        end $$;
        create trigger delay_fixture_completion before update on public.todos
          for each row execute function public.delay_fixture_completion();
    """)
    gate = Barrier(2)

    def race():
        gate.wait(timeout=5)
        complete(first)

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(race) for _ in range(2)]
        for future in futures:
            future.result()
    assert len(children(first)) == 1
    child = children(first)[0]
    assert child["target_date"] == child["due_date"] == "2026-12-10"
    assert child["category"] == "life" and child["sort_order"] == 9 and child["repeat"] == "daily"
    assert child["remind_at"] is None and child["remind_rule"] is None
    assert api("todos", "POST", {**fixture, "routine_previous_id": first}, expected=409)["code"] == "23505"
    complete(second)
    assert children(second)[0]["id"] != child["id"]
    assert children(second)[0]["target_date"] == child["target_date"]
    print("PASS: simultaneous completion, unique index and independent same-name routines")

    completed_at = row(first)["completed_at"]
    complete(first, today="2026-12-30")
    assert row(first)["completed_at"] == completed_at
    complete(child["id"], today="2026-12-10")
    complete(first, done=False)
    complete(first, today="2026-12-30")
    assert len(children(first)) == len(children(child["id"])) == 1
    api(f"todos?id=eq.{child['id']}", "DELETE", expected=200)
    complete(first, done=False)
    complete(first, today="2026-12-31")
    assert children(first) == []
    print("PASS: request retry, re-completion, chain advancement and deleted successor")

    for rule, target, today, expected in [
        ("weekdays", "2026-12-04", "2026-12-06", "2026-12-07"),
        ("weekly", "2026-11-29", "2026-12-06", "2026-12-13"),
        ("monthly", "2026-03-31", "2026-04-30", "2026-05-30"),
        ("monthly", "2026-01-31", "2026-02-28", "2026-03-28"),
        ("monthly", "2028-01-31", "2028-01-31", "2028-02-29"),
        ("monthly", "2028-01-31", "2028-02-29", "2028-03-29"),
        ("monthly", "2027-03-31", "2029-02-28", "2029-03-28"),
        ("monthly", "2008-01-31", "2026-12-09", "2026-12-28"),
        ("monthly", "2008-01-31", "2026-12-28", "2027-01-28"),
        ("monthly", "2008-01-15", "2026-12-20", "2027-01-15"),
    ]:
        id = insert(**{**fixture, "repeat": rule, "target_date": target})["id"]
        complete(id, today=today)
        assert children(id)[0]["target_date"] == expected
    print("PASS: weekend, weekly anchor, month-end, leap year and multi-year carryover")


def main():
    schema = (Path(__file__).resolve().parents[1] / "supabase/schema.sql").read_text()
    base, routine_and_rest = schema.split("-- 반복 회차 전환 (", 1)
    routine = routine_and_rest[routine_and_rest.index("begin;"):].split("-- 반복 회차 전환 끝", 1)[0]
    name = "javelin-routine-" + uuid4().hex[:10]
    db, rest = name + "-db", name + "-rest"
    secret = secrets.token_hex(32)
    owner, other, legacy_done, legacy_open = (str(uuid4()) for _ in range(4))

    def sql(statement):
        return docker("exec", "-i", db, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1",
                      "-U", "postgres", "-d", "javelin", sql=statement)

    docker("network", "create", name)
    try:
        docker("run", "-d", "--rm", "--name", db, "--network", name, "--network-alias", "db",
               "-e", "POSTGRES_PASSWORD=local-db", "-e", "POSTGRES_DB=javelin", "postgres:17-alpine")
        wait_until_ready(lambda: docker("exec", db, "pg_isready", "-U", "postgres", "-d", "javelin",
                                        "-h", "127.0.0.1"))
        sql("""
            create role anon nologin;
            create role authenticated nologin;
            create role authenticator login noinherit password 'local-api';
            grant anon, authenticated to authenticator;
            create schema auth;
            create table auth.users (id uuid primary key);
            create function auth.uid() returns uuid stable language sql as $$
              select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
            $$;
            grant usage on schema auth to anon, authenticated;
        """)
        sql(base)
        sql(f"""
            grant select, insert, update, delete on public.todos to anon, authenticated;
            insert into auth.users values ('{owner}'), ('{other}');
            insert into public.todos (id, user_id, content, done, target_date, completed_at, repeat)
            values
              ('{legacy_done}', '{owner}', '<p>Legacy</p>', true, '2026-12-07', '2026-12-07 06:00Z', 'daily'),
              ('{legacy_open}', '{owner}', '<p>Legacy</p>', false, '2026-12-08', null, 'daily');
        """)
        sql(routine)
        sql(routine)
        print("PASS: populated pre-change schema upgraded twice")

        docker("run", "-d", "--rm", "--name", rest, "--network", name, "-p", "127.0.0.1::3000",
               "-e", "PGRST_DB_URI=postgres://authenticator:local-api@db:5432/javelin",
               "-e", "PGRST_DB_SCHEMAS=public", "-e", "PGRST_DB_ANON_ROLE=anon",
               "-e", f"PGRST_JWT_SECRET={secret}", "postgrest/postgrest:v13.0.4")
        address = docker("port", rest, "3000/tcp")

        def api(path, method="GET", body=None, *, expected=200, user=owner):
            headers = {"Content-Type": "application/json"}
            if user:
                headers["Authorization"] = f"Bearer {token(secret, user)}"
            if path.startswith("todos") and method != "GET":
                headers["Prefer"] = "return=representation"
            request = Request(f"http://{address}/{path}", headers=headers, method=method,
                              data=None if body is None else json.dumps(body).encode())
            try:
                response = urlopen(request, timeout=10)
            except HTTPError as error:
                response = error
            with response:
                payload = response.read()
                if response.code == 503 and path == "todos" and method == "GET":
                    raise ConnectionError(payload)
                assert response.code == expected, (method, path, response.code, payload)
                return json.loads(payload) if payload else None

        wait_until_ready(lambda: api("todos"))
        test_routines(api, sql, owner, other, legacy_done, legacy_open)
    finally:
        for args in [("rm", "-f", rest), ("rm", "-f", db), ("network", "rm", name)]:
            subprocess.run(["docker", *args], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
