"""In-memory stand-in for appwrite TablesDB (just the calls the functions use) + an Appwrite function context."""
import ast, builtins, copy, json, os, re, datetime as dt
from types import SimpleNamespace
from appwrite.exception import AppwriteException

def _enums():
    """{table: {column: allowed values}} read from setup.py, without importing it (it needs the server SDK's admin parts)."""
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "setup.py")).read()
    named = {n: ast.literal_eval(v) for n, v in re.findall(r"^([A-Z_]+(?:STATUSES|PROVIDERS)) = (\[[^\]]*\])", src, re.M)}
    out, table = {}, None
    for line in src[src.index("SCHEMA = {"):].splitlines():
        m = re.match(r'    "(\w+)": \{', line)
        table = m.group(1) if m else table
        for key, vals in re.findall(r'\bE\("(\w+)", (\[[^\]]*\]|[A-Z_]+)', line):
            out.setdefault(table, {})[key] = named[vals] if vals in named else ast.literal_eval(vals)
    return out
ENUMS = _enums()

def _check(table, data):
    for k, allowed in ENUMS.get(table, {}).items():
        if (data or {}).get(k) is not None and data[k] not in allowed:
            raise AppwriteException(f"Invalid document structure: Attribute \"{k}\" must be one of {allowed}", 400)

class FakeDB:
    def __init__(self): self.t = {}
    def _tab(self, table): return self.t.setdefault(table, {})
    def get_row(self, db, table, rid):
        r = self._tab(table).get(rid)
        if r is None: raise AppwriteException("not found", 404)
        return copy.deepcopy(r)
    def create_row(self, db, table, rid, data, permissions=None):
        _check(table, data)
        if rid == "unique()": rid = f"r{len(self._tab(table))+1}"
        if rid in self._tab(table): raise AppwriteException("exists", 409)
        row = {**copy.deepcopy(data), "$id": rid, "$createdAt": dt.datetime.now(dt.timezone.utc).isoformat()}
        self._tab(table)[rid] = row; return copy.deepcopy(row)
    def update_row(self, db, table, rid, data=None, permissions=None):
        _check(table, data)
        r = self._tab(table).get(rid)
        if r is None: raise AppwriteException("not found", 404)
        r.update(copy.deepcopy(data or {})); return copy.deepcopy(r)
    def increment_row_column(self, db, table, rid, col, value=1, max=None):
        r = self._tab(table)[rid]
        if max is not None and (r.get(col) or 0) + value > max: raise AppwriteException("max", 400)
        r[col] = (r.get(col) or 0) + value; return copy.deepcopy(r)
    def decrement_row_column(self, db, table, rid, col, value=1, min=None):
        r = self._tab(table)[rid]; r[col] = r.get(col, 0) - value
        if min is not None: r[col] = builtins.max(min, r[col])
        return copy.deepcopy(r)
    def _query(self, table, queries):
        rows = list(self._tab(table).values()); limit = 25; after = None
        for q in queries or []:
            q = json.loads(q); m = q["method"]
            if m == "equal": rows = [r for r in rows if r.get(q["attribute"]) in q["values"]]
            elif m == "limit": limit = q["values"][0]
            elif m == "cursorAfter": after = q["values"][0]
            elif m == "orderDesc": rows.sort(key=lambda r: r.get(q["attribute"]) or 0, reverse=True)
            elif m == "greaterThan": rows = [r for r in rows if (r.get(q["attribute"]) or "") > q["values"][0]]
            elif m == "lessThan": rows = [r for r in rows if r.get(q["attribute"]) is not None and _cmp(r[q["attribute"]]) < _cmp(q["values"][0])]
        if after is not None:
            ids = [r["$id"] for r in rows]
            rows = rows[ids.index(after) + 1:] if after in ids else []
        return rows, limit
    def list_rows(self, db, table, queries=None, total=None):
        rows, limit = self._query(table, queries)
        self.calls = getattr(self, "calls", 0) + 1
        return SimpleNamespace(rows=copy.deepcopy(rows[:limit]), total=len(rows))
    def update_rows(self, db, table, data=None, queries=None):
        rows, limit = self._query(table, queries)
        for r in rows[:limit]: r.update(copy.deepcopy(data or {}))
        return SimpleNamespace(rows=copy.deepcopy(rows[:limit]), total=len(rows))

def _cmp(v):
    """Datetimes compare as moments (Appwrite stores them in one format; tests write several)."""
    if isinstance(v, str) and len(v) >= 19 and v[4] == "-" and v[10] == "T":
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00"))
    return v

class Res:
    def json(self, data, status=200, headers=None): return ("json", status, data, headers or {})
    def text(self, body, status=200, headers=None): return ("text", status, body, headers or {})
    def redirect(self, url, status=302, headers=None): return ("redirect", status, url, headers or {})

def ctx(method, path, query=None, body="", headers=None):
    req = SimpleNamespace(method=method, path=path, query=query or {}, headers=headers or {}, body_text=body, body=body)
    logs = []
    return SimpleNamespace(req=req, res=Res(), error=logs.append, log=logs.append, logs=logs)
