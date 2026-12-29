import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { LogOut } from "lucide-react";
import { useAuth } from "../context/Auth";
import { isDemo } from "../lib/appwrite";
import { cx } from "./ui";

/** Frame for pages outside a store: the store list and account settings. */
export default function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const tab = ({ isActive }: { isActive: boolean }) => cx("rounded-lg px-3 py-1.5 text-sm", isActive ? "bg-sage font-medium" : "text-zinc-600 hover:text-zinc-900");
  return (
    <div className="min-h-screen">
      <header className="bg-zinc-100">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:px-6">
          <Link to="/stores" className="mr-3 flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-lg bg-zinc-900 font-display text-base font-normal text-white">Y</span> Yancey
          </Link>
          <NavLink to="/stores" className={tab}>Stores</NavLink>
          <NavLink to="/account" className={tab}>Account</NavLink>
          <div className="ml-auto flex items-center gap-3">
            {isDemo && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Demo data</span>}
            <span className="hidden text-sm text-zinc-600 sm:inline">{user?.name || user?.email}</span>
            {!isDemo && <button onClick={logout} className="rounded p-1 text-zinc-600 hover:text-zinc-900" title="Sign out" aria-label="Sign out"><LogOut className="size-4" /></button>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
