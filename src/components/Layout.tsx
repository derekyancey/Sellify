import { useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronsUpDown, ExternalLink, LayoutGrid, LogOut, Menu, Settings, Upload, X } from "lucide-react";
import { NAV } from "../lib/nav";
import { useAuth } from "../context/Auth";
import { useSite } from "../context/Site";
import { isDemo } from "../lib/appwrite";
import { cx } from "./ui";
import ErrorBoundary from "./ErrorBoundary";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
// A steady colour per store, like Shopify's store badge.
const badgeColors = ["bg-red-500", "bg-emerald-600", "bg-sky-600", "bg-violet-600", "bg-amber-500", "bg-pink-600", "bg-teal-600"];
const badgeColor = (id = "") => badgeColors[[...id].reduce((t, c) => t + c.charCodeAt(0), 0) % badgeColors.length];

const rowCls = (active: boolean) => cx("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors",
  active ? "bg-[#303030] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]" : "text-zinc-300 hover:bg-white/5 hover:text-white");

export default function Layout() {
  const { user, logout } = useAuth();
  const { sites, site } = useSite();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname: fullPath } = useLocation();
  const base = `/stores/${site?.$id}`;
  const pathname = fullPath.slice(base.length) || "/";
  const close = () => setOpen(false);

  const switcher = (
    <label className="relative flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-1.5 hover:bg-white/[0.08]">
      <span className={cx("grid size-7 shrink-0 place-items-center rounded-lg text-[11px] font-bold text-white", badgeColor(site?.$id))}>{initials(site?.name ?? "")}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-white">{site?.name}</span>
        <span className="block truncate text-[11px] text-zinc-400">{site?.domain || "No URL yet"}</span>
      </span>
      <ChevronsUpDown className="size-4 shrink-0 text-zinc-400" />
      <select value={site?.$id ?? ""} aria-label="Current store" className="absolute inset-0 cursor-pointer opacity-0"
        onChange={e => { close(); e.target.value === "__all" ? navigate("/stores") : e.target.value === "__new" ? navigate("/stores?new=1")
          : navigate(`/stores/${e.target.value}${pathname.split("/").slice(0, 2).join("/").replace(/^\/$/, "")}`); }}>
        {sites.map(s => <option key={s.$id} value={s.$id}>{s.name}{s.domain ? ` · ${s.domain}` : " · no URL yet"}</option>)}
        <option value="__all">← All stores</option>
        <option value="__new">+ Add a store…</option>
      </select>
    </label>
  );

  const sidebar = (
    <nav className="flex h-full flex-col gap-2.5 overflow-y-auto px-2.5 pb-2.5 pt-3 [scrollbar-width:thin]">
      <div className="flex items-center justify-between px-1.5">
        <Link to="/stores" className="flex items-center gap-2 text-[15px] font-bold text-white">
          <span className="grid size-7 place-items-center rounded-lg bg-brand-500 text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">Y</span> Yancey
        </Link>
        <Link to="/stores" onClick={close} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white" title="All stores" aria-label="All stores"><LayoutGrid className="size-4" /></Link>
      </div>
      {switcher}
      {NAV.map((g, gi) => (
        <div key={gi}>
          {g.group && <div className="mb-1 px-2 text-xs font-medium text-zinc-500">{g.group}</div>}
          <div className="space-y-px">
            {g.items.map(({ to, label, icon: Icon, end, children, planned }) => {
              const section = "/" + to.split("/")[1];
              const inSection = to === "/" ? pathname === "/" : pathname === section || pathname.startsWith(section + "/");
              return (
                <div key={to}>
                  <NavLink to={base + (to === "/" ? "" : to)} end={end ?? !!children} onClick={close}
                    className={({ isActive }) => rowCls(isActive || (inSection && !children) || (inSection && !!children && !children.some(c => pathname === c.to)))}>
                    <Icon className="size-4" strokeWidth={2} /><span className="flex-1">{label}</span>
                    {planned && <span className="rounded-md bg-white/10 px-1.5 text-[10px] text-zinc-400">soon</span>}
                  </NavLink>
                  {children && inSection && (
                    <div className="mb-1 mt-px space-y-px pl-[26px]">
                      {children.map(c => (
                        <NavLink key={c.to} to={base + c.to} onClick={close}
                          className={({ isActive }) => cx("flex items-center justify-between rounded-lg px-2 py-1.5 text-[13px] transition-colors",
                            isActive ? "bg-[#303030] font-medium text-white" : "text-zinc-400 hover:bg-white/5 hover:text-white")}>
                          {c.label}{c.planned && <span className="text-[10px] text-zinc-500">soon</span>}
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="mt-auto space-y-px pt-2">
        {site?.domain && (
          <a href={`https://${site.domain}`} target="_blank" rel="noreferrer" className={rowCls(false)}>
            <ExternalLink className="size-4" /><span className="flex-1">View store</span>
          </a>
        )}
        <NavLink to={base + "/import"} onClick={close} className={({ isActive }) => rowCls(isActive)}><Upload className="size-4" />Import data</NavLink>
        <NavLink to={base + "/settings"} onClick={close} className={({ isActive }) => rowCls(isActive)}><Settings className="size-4" />Store settings</NavLink>
        <div className="mt-1.5 flex items-center gap-2 border-t border-white/10 px-1 pt-2">
          <Link to="/account" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 hover:bg-white/5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-zinc-700 text-[11px] font-semibold text-white">{initials(user?.name || user?.email || "")}</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-zinc-200">{user?.name || user?.email}</span>
              {isDemo && <span className="block text-[11px] text-amber-300">Demo data</span>}
            </span>
          </Link>
          {!isDemo && <button onClick={logout} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white" title="Sign out" aria-label="Sign out"><LogOut className="size-4" /></button>}
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:bg-[#1a1a1a] lg:py-2 lg:pl-60 lg:pr-2">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-[#1a1a1a] lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={close}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" />
          <aside className="absolute inset-y-0 left-0 w-64 bg-[#1a1a1a] shadow-2xl" onClick={e => e.stopPropagation()}>
            <button className="absolute right-2 top-3.5 z-10 rounded-lg p-1 text-zinc-400 hover:text-white" onClick={close} aria-label="Close menu"><X className="size-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      {/* Phones and tablets: a slim dark bar with the menu and the current store. */}
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-[#1a1a1a] px-3 py-2.5 text-white lg:hidden">
        <button className="rounded-lg p-1 hover:bg-white/10" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
        <span className={cx("grid size-6 place-items-center rounded-md text-[10px] font-bold", badgeColor(site?.$id))}>{initials(site?.name ?? "")}</span>
        <span className="truncate text-sm font-semibold">{site?.name}</span>
        {isDemo && <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Demo</span>}
      </header>

      <div className="min-h-[calc(100vh-1rem)] bg-zinc-100 lg:rounded-2xl">
        <main className="mx-auto max-w-7xl p-4 sm:p-6"><ErrorBoundary key={fullPath}><Outlet /></ErrorBoundary></main>
      </div>
    </div>
  );
}
