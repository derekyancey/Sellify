import { useEffect, useState } from "react";
import { ops } from "../../lib/data";
import { MARKETS, saveMarket } from "../../lib/keywords";
import { ErrorBox, Field, Select } from "../../components/ui";

/** Whether the paid search-data account is connected (null while asking). */
export function useSeoData(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { let live = true; ops("/health").then(h => live && setOn(!!h.integrations?.seoData), () => live && setOn(false)); return () => { live = false; }; }, []);
  return on;
}
export const MissingTable = () => <ErrorBox error="Keywords can't be saved yet." hint={<>They need a new table. Run <code>python appwrite/setup.py</code> once to add it, then reload this page.</>} />;
export const CostNote = ({ cost }: { cost: number | null }) => cost == null ? null : <span>This look-up cost ${cost.toFixed(cost < 0.1 ? 4 : 2)}.</span>;
export function MarketSelect({ value, onChange }: { value: string; onChange(v: string): void }) {
  return <Field label="Google in"><Select className="w-44" value={value} onChange={e => { saveMarket(e.target.value); onChange(e.target.value); }}>{MARKETS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Field>;
}
