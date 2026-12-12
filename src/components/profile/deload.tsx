"use client";

import { createContext, useContext, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { deloadMessage, localDate, monday, readDeload, type Deload } from "@/lib/deload";

const DeloadContext = createContext<Deload | null>(null);
export function DeloadProvider({ value, children }: { value: Deload | null; children: React.ReactNode }) {
  return <DeloadContext.Provider value={value}>{children}</DeloadContext.Provider>;
}

export function DeloadNotice() {
  const settings = useContext(DeloadContext);
  const [day, setDay] = useState<string>();

  useEffect(() => {
    if (!settings?.enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      setDay(localDate(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime());
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [settings?.enabled]);

  const message = day && deloadMessage(settings, day);
  return message ? (
    <p role="status" className="mb-4 flex items-center gap-3 rounded-2xl bg-primary/10 p-4 text-sm font-semibold">
      <CalendarDays aria-hidden size={20} className="text-primary" />
      {message}
    </p>
  ) : null;
}

export function DeloadForm() {
  const saved = useContext(DeloadContext);
  const router = useRouter();
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  const [interval, setIntervalWeeks] = useState(String(saved?.interval ?? 4));
  const [start, setStart] = useState(saved?.start ?? "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    const settings = readDeload({ enabled, interval: Number(interval), start });
    if (!settings || settings.start > monday(localDate())) {
      setStatus("Elige la semana actual o una anterior y un intervalo de al menos dos semanas.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await createClient().auth.updateUser({ data: { deload: settings } });
      if (error) throw error;
      setStart(settings.start);
      setStatus(enabled ? "Avisos guardados." : "Avisos desactivados.");
      router.refresh();
    } catch {
      setStatus("No se pudieron guardar los avisos. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} onChange={() => setStatus("")}
      className="rounded-2xl border border-border bg-surface p-4">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <legend className="mb-3 font-semibold">Semana de descarga</legend>
        <label className="flex items-center justify-between gap-3 text-sm">
          Avisarme en Inicio y Entrenar
          <input type="checkbox" className="size-5 accent-primary" checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              if (!e.target.checked) {
                setStart(saved?.start ?? "");
                setIntervalWeeks(String(saved?.interval ?? 4));
              }
            }} />
        </label>
        {enabled && (
          <>
            <Input label="Cada cuántas semanas" type="number" min={2} step={1}
              required value={interval} onChange={(e) => setIntervalWeeks(e.target.value)} />
            <Input label="Última semana de descarga" type="date" required
              value={start} onChange={(e) => setStart(e.target.value)} />
            <p className="text-sm text-muted-foreground">
              Elige cualquier día de esa semana. Contamos desde el lunes y te avisamos
              la semana anterior y la de descarga.
            </p>
          </>
        )}
        {(enabled || saved?.enabled) && (
          <Button type="submit" fullWidth loading={busy}>
            {enabled ? "Guardar avisos" : "Desactivar avisos"}
          </Button>
        )}
      </fieldset>
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
    </form>
  );
}
