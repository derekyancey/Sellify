import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ExternalLink, LogOut, Menu, Settings, Upload, X } from "lucide-react";
import { NAV } from "../lib/nav";
import { useAuth } from "../context/Auth";
import { useSite } from "../context/Site";
import { isDemo } from "../lib/appwrite";
import { cx } from "./ui";
import ErrorBoundary from "./ErrorBoundary";

export default function Layout() {
  const { user, logout } = useAuth();
  const { sites, site } = useSite();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname: fullPath } = useLocation();
  const base = `/stores/${site?.$id}`;
  const pathname = fullPath.slice(base.length) || "/";

  const sidebar = (
    <nav className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-4">
      <div>
        <Link to="/stores" className="flex items-center gap-2.5 px-2 pt-1 text-lg font-semibold tracking-tight">
          <span className="grid size-7 place-items-center rounded-lg bg-zinc-900 font-display text-base font-normal text-white">Y</span> Yancey
        </Link>
        <Link to="/stores" onClick={() => setOpen(false)} className="mt-3 flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-500 hover:text-zinc-900">
          <ChevronLeft className="size-3.5" />All stores
        </Link>
      </div>
      {NAV.map((g, gi) => (
        <div key={gi}>
          {g.group && <div className="mb-1 px-2 text-xs text-zinc-500">{g.group}</div>}
          {g.items.map(({ to, label, icon: Icon, end, children, planned }) => {
            const section = "/" + to.split("/")[1];
            const inSection = to === "/" ? pathname === "/" : pathname === section || pathname.startsWith(section + "/");
            return (
              <div key={to}>
                <NavLink to={base + (to === "/" ? "" : to)} end={end ?? !!children} onClick={() => setOpen(false)}
                  className={({ isActive }) => cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm",
                    isActive || (inSection && !children) ? "bg-sage font-medium text-zinc-900" : inSection ? "font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900")}>
                  <Icon className="size-4" /><span className="flex-1">{label}</span>
                  {planned && <span className="text-[11px] text-zinc-500">soon</span>}
                </NavLink>
                {children && inSection && (
                  <div className="mb-1 ml-[1.1rem] mt-0.5 border-l border-zinc-300 pl-3">
                    {children.map(c => (
                      <NavLink key={c.to} to={base + c.to} onClick={() => setOpen(false)}
                        className={({ isActive }) => cx("flex items-center justify-between rounded-md px-2 py-1 text-[13px]",
                          isActive ? "bg-sage font-medium text-zinc-900" : "text-zinc-600 hover:text-zinc-900")}>
                        {c.label}{c.planned && <span className="text-[11px] text-zinc-500">soon</span>}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div className="mt-auto space-y-0.5">
        <NavLink to={base + "/import"} onClick={() => setOpen(false)}
          className={({ isActive }) => cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm",
            isActive ? "bg-sage font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900")}>
          <Upload className="size-4" />Import data
        </NavLink>
        <NavLink to={base + "/settings"} onClick={() => setOpen(false)}
          className={({ isActive }) => cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm",
            isActive ? "bg-sage font-medium text-zinc-900" : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900")}>
          <Settings className="size-4" />Store settings
        </NavLink>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-zinc-100 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside className="absolute inset-y-0 left-0 w-64 bg-zinc-100" onClick={e => e.stopPropagation()}>
            <button className="absolute right-2 top-3 p-1 text-zinc-600" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 sm:px-8">
        <button className="rounded p-1 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
        <select value={site?.$id ?? ""} aria-label="Current site"
          onChange={e => e.target.value === "__all" ? navigate("/stores") : e.target.value === "__new" ? navigate("/stores?new=1")
            : navigate(`/stores/${e.target.value}${pathname.split("/").slice(0, 2).join("/").replace(/^\/$/, "")}`)}
          className="min-w-0 max-w-[60vw] rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium">
          {sites.map(s => <option key={s.$id} value={s.$id}>{s.name}{s.domain ? ` · ${s.domain}` : " · no URL yet"}</option>)}
          <option value="__all">← All stores</option>
          <option value="__new">+ Add a store…</option>
        </select>
        {site?.domain && (
          <a href={`https://${site.domain}`} target="_blank" rel="noreferrer" className="hidden items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900 sm:flex">
            View site <ExternalLink className="size-3.5" />
          </a>
        )}
        <div className="ml-auto flex items-center gap-3">
          {isDemo && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Demo data</span>}
          <Link to="/account" className="hidden text-sm text-zinc-600 hover:text-zinc-900 sm:inline">{user?.name || user?.email}</Link>
          {!isDemo && <button onClick={logout} className="rounded p-1 text-zinc-500 hover:bg-zinc-100" title="Sign out" aria-label="Sign out"><LogOut className="size-4" /></button>}
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:px-8 sm:py-8"><ErrorBoundary key={fullPath}><Outlet /></ErrorBoundary></main>
    </div>
  );
}
